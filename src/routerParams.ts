import type { SearchParams, SortOrder } from "../shared/protocol";

export type Params = Record<string, unknown>;

export const SORT_ORDERS: SortOrder[] = [
  "release",
  "create_date",
  "rating",
  "rate_average_2dp",
  "dl_count",
  "price",
  "review_count",
  "id",
  "random",
];

export function record(value: unknown): Params {
  return value && typeof value === "object" ? (value as Params) : {};
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function num(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function bool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function paginate<T>(items: T[], page: number, pageSize: number): T[] {
  const start = Math.max(0, (page - 1) * pageSize);
  return items.slice(start, start + pageSize);
}

export function clampPage(value: unknown, total: number, pageSize: number): number {
  const page = Math.max(1, Math.floor(num(value, 1)));
  const max = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  return Math.min(page, max);
}

export function toSortOrder(value: unknown): SortOrder {
  const order = str(value) as SortOrder;
  return SORT_ORDERS.includes(order) ? order : "release";
}

export function toSearchParams(value: unknown): SearchParams {
  const raw = record(value);
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((tag): tag is string => typeof tag === "string")
    : [];
  const greyTags = Array.isArray(raw.greyTags)
    ? raw.greyTags.filter((tag): tag is string => typeof tag === "string")
    : [];
  const age = str(raw.age);
  return {
    keyword: str(raw.keyword),
    tags,
    greyTags,
    circle: str(raw.circle),
    va: str(raw.va),
    age: age === "general" || age === "adult" ? age : "",
    order: toSortOrder(raw.order),
    asc: bool(raw.asc),
    subtitle: bool(raw.subtitle),
  };
}
