import type { AsmrApi } from "./api";

/** In-memory index of the account's favourite work IDs. */
export class FavoriteIndex {
  private ids = new Set<number>();

  isFavorite(workId: number): boolean {
    return this.ids.has(workId);
  }

  snapshot(): number[] {
    return [...this.ids];
  }

  get size(): number {
    return this.ids.size;
  }

  set(ids: number[]): void {
    this.ids = new Set(ids);
  }

  add(workId: number): void {
    this.ids.add(workId);
  }

  remove(workId: number): void {
    this.ids.delete(workId);
  }

  /**
   * Reloads the index from the server. The guest account is shared, so its
   * reviews are ignored; failures keep the previous set.
   */
  async refresh(api: AsmrApi, isGuest: boolean): Promise<number[]> {
    if (isGuest) {
      this.ids = new Set();
      return [];
    }
    try {
      this.ids = new Set(await api.getAllReviewIds());
    } catch {
      // Offline or expired session: keep the previous index.
    }
    return this.snapshot();
  }
}
