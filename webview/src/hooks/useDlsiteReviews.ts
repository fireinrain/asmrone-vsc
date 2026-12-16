import { useCallback, useState } from "react";
import type { DlsiteReviewPage, WorkSummary } from "../../../shared/protocol";
import { rpc } from "../vscode";

/** DLsite review dialog state plus its RPC handlers. */
export function useDlsiteReviews(): {
  reviewTarget: WorkSummary | null;
  setReviewTarget: (work: WorkSummary | null) => void;
  loadPage: (page: number) => Promise<DlsiteReviewPage>;
  translate: (texts: string[]) => Promise<string[]>;
} {
  const [reviewTarget, setReviewTarget] = useState<WorkSummary | null>(null);

  const loadPage = useCallback(
    async (page: number) => {
      if (!reviewTarget) throw new Error("没有选中的作品。");
      return rpc<DlsiteReviewPage>("dlsite/reviews", {
        sourceId: reviewTarget.sourceId,
        page,
        pageSize: 10,
        total: reviewTarget.reviewCount,
      });
    },
    [reviewTarget],
  );

  const translate = useCallback(
    async (texts: string[]) => rpc<string[]>("dlsite/translate", { texts }),
    [],
  );

  return { reviewTarget, setReviewTarget, loadPage, translate };
}
