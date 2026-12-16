import { Heart, Loader2, Star } from "lucide-react";
import { useState } from "react";
import type { ReviewProgress } from "../../../shared/protocol";
import { REVIEW_PROGRESS_LABELS, REVIEW_PROGRESS_VALUES } from "../../../shared/protocol";
import type { FavoriteTarget } from "../types";
import { Modal } from "./Toasts";

export interface FavoritePayload {
  rating: number | null;
  reviewText: string;
  progress: ReviewProgress | null;
}

interface FavoriteDialogProps {
  target: FavoriteTarget;
  onClose: () => void;
  onSubmit: (payload: FavoritePayload) => Promise<void>;
  onRemove: () => Promise<void>;
}

/**
 * asmr.one's 「收藏」: a star rating, an optional review comment and a
 * listening-progress mark. Saving all three empty clears the favourite.
 */
export function FavoriteDialog({ target, onClose, onSubmit, onRemove }: FavoriteDialogProps) {
  const [rating, setRating] = useState<number | null>(target.review.rating);
  const [reviewText, setReviewText] = useState(target.review.reviewText);
  const [progress, setProgress] = useState<ReviewProgress | null>(target.review.progress);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const hasReview = Boolean(rating || reviewText.trim() || progress);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  const submit = () => run(() => onSubmit({ rating, reviewText: reviewText.trim(), progress }));
  const remove = () => run(() => onRemove());

  return (
    <Modal
      title="收藏"
      onClose={onClose}
      footer={
        <div className="modal-footer-row">
          {target.review.hasReview && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void remove()}
              disabled={busy}
            >
              取消收藏
            </button>
          )}
          <span className="footer-spacer" />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={busy}
          >
            关闭
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void submit()}
            disabled={busy || !hasReview}
            title={hasReview ? "保存收藏" : "至少填写星级、评论或进度之一"}
            aria-label={hasReview ? "保存收藏" : "至少填写星级、评论或进度之一"}
          >
            {busy ? <Loader2 size={13} className="spin" /> : <Heart size={13} />}
            保存
          </button>
        </div>
      }
    >
      <div className="mark-work">
        {target.coverUrl ? <img src={target.coverUrl} alt="" /> : null}
        <div className="mark-work-text">
          <div className="mark-work-title">{target.title}</div>
          <div className="mark-work-sub">#{target.workId}</div>
        </div>
      </div>

      <div className="favorite-field">
        <span className="favorite-label">评分</span>
        <div className="favorite-stars">
          {Array.from({ length: 5 }).map((_, index) => {
            const value = index + 1;
            return (
              <button
                key={value}
                type="button"
                className={`star-btn${rating && value <= rating ? " active" : ""}`}
                title={`${value} 星`}
                onClick={() => setRating(rating === value ? null : value)}
                aria-label={`${value} 星`}
              >
                <Star size={18} fill={rating && value <= rating ? "currentColor" : "none"} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="favorite-field">
        <span className="favorite-label">听感进度</span>
        <div className="progress-chips">
          {REVIEW_PROGRESS_VALUES.map((value) => (
            <button
              key={value}
              type="button"
              className={`chip chip-toggle${progress === value ? " active" : ""}`}
              onClick={() => setProgress(progress === value ? null : value)}
            >
              {REVIEW_PROGRESS_LABELS[value]}
            </button>
          ))}
        </div>
      </div>

      <div className="favorite-field">
        <span className="favorite-label">评论</span>
        <textarea
          className="text-input favorite-textarea"
          value={reviewText}
          maxLength={4000}
          placeholder="写下你的评论…"
          onChange={(event) => setReviewText(event.target.value)}
        />
      </div>

      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
