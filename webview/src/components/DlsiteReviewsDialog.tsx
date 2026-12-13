import {
  ChevronLeft,
  ChevronRight,
  Languages,
  Loader2,
  MessageSquare,
  Star,
} from "lucide-react";
import { useEffect, useState } from "react";
import type {
  DlsiteReview,
  DlsiteReviewPage,
  WorkSummary,
} from "../../../shared/protocol";
import { formatCount, truncate } from "../types";
import { getErrorMessage } from "../vscode";
import { Modal } from "./Toasts";

const PAGE_SIZE = 10;

interface DlsiteReviewsDialogProps {
  work: WorkSummary;
  initialCount?: number;
  translateEnabled: boolean;
  autoTranslate: boolean;
  onLoadPage: (page: number) => Promise<DlsiteReviewPage>;
  onTranslate: (texts: string[]) => Promise<string[]>;
  onClose: () => void;
}

interface Translation {
  title: string;
  text: string;
}

export function DlsiteReviewsDialog({
  work,
  initialCount,
  translateEnabled,
  autoTranslate,
  onLoadPage,
  onTranslate,
  onClose,
}: DlsiteReviewsDialogProps) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DlsiteReviewPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [translations, setTranslations] = useState<Record<string, Translation>>({});
  /** Explicit view mode per review; defaults to the original text. */
  const [views, setViews] = useState<Record<string, "original" | "translated">>({});
  const [translating, setTranslating] = useState(false);

  const total = data?.total || initialCount || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const reviews = data?.reviews || [];
  const allTranslated =
    reviews.length > 0 &&
    reviews.every(
      (review) =>
        translations[review.id] && (views[review.id] || "original") === "translated",
    );

  const onPageAction = () => {
    if (!reviews.length) return;
    if (allTranslated) {
      setViews((previous) => {
        const next = { ...previous };
        for (const review of reviews) next[review.id] = "original";
        return next;
      });
      return;
    }
    if (reviews.every((review) => translations[review.id])) {
      setViews((previous) => {
        const next = { ...previous };
        for (const review of reviews) next[review.id] = "translated";
        return next;
      });
      return;
    }
    void translateReviews(reviews);
  };

  const translateReviews = async (reviews: DlsiteReview[]) => {
    if (!translateEnabled || !reviews.length) return;
    setTranslating(true);
    setError("");
    try {
      const payload: string[] = [];
      for (const review of reviews) {
        payload.push(review.title, review.text);
      }
      const result = await onTranslate(payload);
      setTranslations((previous) => {
        const next = { ...previous };
        reviews.forEach((review, index) => {
          next[review.id] = {
            title: result[index * 2] || "",
            text: result[index * 2 + 1] || "",
          };
        });
        return next;
      });
      setViews((previous) => {
        const next = { ...previous };
        for (const review of reviews) next[review.id] = "translated";
        return next;
      });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setTranslating(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    onLoadPage(page)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        if (autoTranslate && translateEnabled) void translateReviews(result.reviews);
      })
      .catch((caught) => {
        if (!cancelled) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Translation helpers are intentionally not dependencies: the effect
    // should only run when the page (or work) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, onLoadPage]);

  const toggleView = (id: string) => {
    setViews((previous) => ({
      ...previous,
      [id]: (previous[id] || "original") === "original" ? "translated" : "original",
    }));
  };

  return (
    <Modal
      title={`DLsite 评论 · ${truncate(work.title, 24)} · ${formatCount(total)}`}
      wide
      className="dlsite-modal"
      onClose={onClose}
      headerActions={
        translateEnabled ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onPageAction}
            disabled={translating || loading || !reviews.length}
            title={allTranslated ? "显示本页原文" : "翻译当前页的所有评论"}
          >
            {translating ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Languages size={13} />
            )}
            {allTranslated ? "显示原文" : "翻译本页"}
          </button>
        ) : undefined
      }
      footer={
        <div className="modal-footer-row dlsite-footer">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={page <= 1 || loading}
          >
            <ChevronLeft size={13} /> 上一页
          </button>
          <span className="dlsite-page">
            {page} / {pages}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setPage((value) => value + 1)}
            disabled={!data?.hasMore || loading}
          >
            下一页 <ChevronRight size={13} />
          </button>
        </div>
      }
    >
      {error && <div className="form-error">{error}</div>}

      {loading ? (
        <div className="state-block">
          <Loader2 size={20} className="spin" />
          <p>加载中…</p>
        </div>
      ) : data && data.reviews.length ? (
        <div className="dlsite-list">
          {data.reviews.map((review) => {
            const translation = translations[review.id];
            const mode = views[review.id] || "original";
            const showOriginal = mode === "original" || !translation;
            return (
              <div key={review.id} className="dlsite-review">
                <div className="dlsite-review-head">
                  <span className="dlsite-author">{review.author}</span>
                  {review.rating !== null && (
                    <span className="dlsite-stars" title={`${review.rating} 星`}>
                      {Array.from({ length: 5 }).map((_, index) => (
                        <Star
                          key={index}
                          size={10}
                          fill={index < (review.rating || 0) ? "currentColor" : "none"}
                        />
                      ))}
                    </span>
                  )}
                  {review.spoiler && <span className="chip">剧透</span>}
                  <span className="dlsite-head-spacer" />
                  {translateEnabled && (
                    <button
                      type="button"
                      className="review-toggle"
                      onClick={() => {
                        if (translation) toggleView(review.id);
                        else void translateReviews([review]);
                      }}
                      disabled={translating}
                    >
                      {showOriginal ? "翻译" : "原文"}
                    </button>
                  )}
                  <span className="dlsite-date">{review.date.slice(0, 10)}</span>
                </div>
                <div className="dlsite-review-title">
                  {showOriginal ? review.title : translation.title}
                </div>
                <div className="dlsite-review-text">
                  {showOriginal ? review.text : translation.text}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="state-block">
          <MessageSquare size={24} />
          <p>暂无评论。</p>
        </div>
      )}
    </Modal>
  );
}
