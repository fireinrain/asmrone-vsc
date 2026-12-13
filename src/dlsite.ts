import crypto from "node:crypto";
import { translate as googleTranslate } from "google-translate-api-x";
import type * as vscode from "vscode";
import type {
  AppSettings,
  DlsiteReview,
  DlsiteReviewPage,
  Language,
} from "../shared/protocol";
import { createAxios, requestJson } from "./http";
import { logError } from "./logger";

const TRANSLATION_KEY = "asmrOne.dlsite.translations.v1";
const MAX_TRANSLATIONS = 2000;
const TRANSLATE_BATCH = 20;

interface RawDlsiteReview {
  member_review_id?: string;
  review_title?: string;
  review_text?: string;
  nick_name?: string;
  regist_date?: string;
  entry_date?: string;
  rate?: string;
  spoiler?: string;
  recommend?: string;
}

interface RawDlsiteResponse {
  is_success?: boolean;
  error_msg?: string;
  product_name?: string;
  page?: number;
  limit?: number;
  review_list?: RawDlsiteReview[];
}

/** RJ / VJ / BJ codes, normalised to upper case. */
export function normalizeSourceId(value: string): string {
  const id = (value || "").trim().toUpperCase();
  if (!/^[A-Z]{2}\d{4,}$/.test(id)) throw new Error("无效的作品编号。");
  return id;
}

/** Google Translate language code for the UI language. */
export function translationLanguage(language: Language): string {
  if (language === "zh-tw") return "zh-TW";
  if (language === "en") return "en";
  if (language === "ja") return "ja";
  return "zh-CN";
}

function toReview(raw: RawDlsiteReview, index: number): DlsiteReview {
  const rating = Number(raw.rate);
  return {
    id: raw.member_review_id || `review-${index}`,
    author: raw.nick_name || "匿名",
    title: raw.review_title || "",
    text: raw.review_text || "",
    rating: Number.isFinite(rating) && rating > 0 ? Math.min(5, Math.round(rating)) : null,
    date: raw.regist_date || raw.entry_date || "",
    spoiler: raw.spoiler === "1",
    recommend: raw.recommend === "1",
  };
}

/**
 * DLsite reviews, review counts and cached translations.
 *
 * The public review API has no total-count field, so the count is obtained by
 * paging with a large limit until a short page is returned.
 */
export class DlsiteService {
  private translations: Record<string, string>;

  constructor(
    private readonly globalState: vscode.Memento,
    private readonly getSettings: () => AppSettings,
    private readonly getProxy: () => string,
  ) {
    this.translations = {
      ...(globalState.get<Record<string, string>>(TRANSLATION_KEY) || {}),
    };
  }

  private requireReviews(): void {
    if (!this.getSettings().dlsiteReviews) {
      throw new Error("请先在设置中开启 DLsite 评论获取。");
    }
  }

  private client() {
    const settings = this.getSettings();
    return createAxios(this.getProxy(), Math.max(15000, settings.requestTimeout));
  }

  private async fetchPage(
    sourceId: string,
    page: number,
    limit: number,
  ): Promise<RawDlsiteResponse> {
    const client = this.client();
    const result = await requestJson<RawDlsiteResponse>(
      client,
      "GET",
      "https://www.dlsite.com/maniax/api/review",
      {
        params: {
          product_id: sourceId,
          limit,
          mix_pickup: "false",
          page,
          order: "regist_d",
          locale: "zh_CN",
        },
      },
    );
    if (!result || result.is_success === false) {
      throw new Error(result?.error_msg || "DLsite 评论请求失败。");
    }
    return result;
  }

  async getReviews(
    sourceId: string,
    page: number,
    pageSize: number,
    knownTotal = 0,
  ): Promise<DlsiteReviewPage> {
    this.requireReviews();
    const id = normalizeSourceId(sourceId);
    const raw = await this.fetchPage(id, page, pageSize);
    const list = raw.review_list || [];
    const total = Math.max(knownTotal, (page - 1) * pageSize + list.length);
    return {
      sourceId: id,
      productName: raw.product_name || "",
      reviews: list.map((raw, index) => toReview(raw, (page - 1) * pageSize + index)),
      page,
      pageSize,
      total,
      // Page while the API returns a full page: the list field count can
    // lag behind the real number of reviews.
    hasMore: list.length >= pageSize,
    };
  }

  /**
   * Translates texts, reusing cached results. Only uncached strings are sent
   * to Google Translate, in batches.
   */
  async translate(texts: string[], target: string): Promise<string[]> {
    if (!this.getSettings().dlsiteTranslate) {
      throw new Error("请先在设置中开启评论翻译。");
    }
    const cleaned = texts.map((text) => (text || "").trim());
    const result: string[] = new Array(cleaned.length).fill("");
    const missing: Array<{ index: number; text: string; key: string }> = [];
    cleaned.forEach((text, index) => {
      if (!text) return;
      const key = this.translationKey(target, text);
      const cached = this.translations[key];
      if (cached !== undefined) result[index] = cached;
      else missing.push({ index, text, key });
    });
    if (!missing.length) return result;

    const translated = await this.googleTranslate(
      missing.map((entry) => entry.text),
      target,
    );
    missing.forEach((entry, index) => {
      const value = translated[index] || entry.text;
      result[entry.index] = value;
      this.translations[entry.key] = value;
    });
    this.pruneTranslations();
    void this.persistTranslations();
    return result;
  }

  private translationKey(target: string, text: string): string {
    return `${target}:${crypto.createHash("sha1").update(text).digest("hex")}`;
  }

  private async googleTranslate(texts: string[], target: string): Promise<string[]> {
    const output: string[] = [];
    for (let index = 0; index < texts.length; index += TRANSLATE_BATCH) {
      const batch = texts.slice(index, index + TRANSLATE_BATCH);
      const requestFunction = async (
        url: string,
        init: { method?: string; headers?: Record<string, string>; body?: string },
      ) => {
        const client = this.client();
        const response = await client.request<string>({
          method: (init.method || "GET") as "GET" | "POST",
          url,
          data: init.body,
          headers: init.headers,
          responseType: "text",
          validateStatus: () => true,
        });
        const body =
          typeof response.data === "string" ? response.data : JSON.stringify(response.data);
        return {
          ok: response.status >= 200 && response.status < 300,
          status: response.status,
          statusText: `HTTP ${response.status}`,
          text: async () => body,
          json: async () => JSON.parse(body),
        };
      };
      const result = await googleTranslate(batch, {
        to: target,
        requestFunction: requestFunction as never,
      });
      const list = Array.isArray(result) ? result : [result];
      for (const item of list as Array<{ text?: string }>) output.push(item.text || "");
    }
    return output;
  }

  private pruneTranslations(): void {
    const keys = Object.keys(this.translations);
    if (keys.length <= MAX_TRANSLATIONS) return;
    for (const key of keys.slice(0, keys.length - MAX_TRANSLATIONS)) {
      delete this.translations[key];
    }
  }

  private async persistTranslations(): Promise<void> {
    try {
      await this.globalState.update(TRANSLATION_KEY, this.translations);
    } catch (error) {
      logError("保存翻译缓存失败", error);
    }
  }
}
