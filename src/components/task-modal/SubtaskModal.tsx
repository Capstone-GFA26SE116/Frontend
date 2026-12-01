import { useEffect, useMemo, useState } from "react";
import {
  MIN_ESTIMATED_MINUTES,
  validateEstimatedMinutes,
} from "../../lib/minutes-validation";
import type { SubtaskDto } from "../../lib/api-client";
import "./task-modal.css";

/* ============================================================
 * SubtaskModal — modal sửa subtask, dùng chung cho /planning và
 * /projects/:projectId. Cùng style 2 cột với TaskModal.
 * ============================================================ */

export interface SubtaskModalValue {
  title: string;
  description: string;
  estimatedMinutes: number;
  orderIndex: number;
  status: string;
}

const SUBTASK_STATUS_OPTIONS = [
  "ToDo",
  "Scheduled",
  "InProgress",
  "Done",
  "Skipped",
] as const;

export interface SubtaskModalProps {
  subtask: SubtaskDto;
  submitting: boolean;
  /** Lỗi từ API (hiển thị dưới form). */
  error?: string | null;
  onClose: () => void;
  onSubmit: (value: SubtaskModalValue) => void;
}

export function SubtaskModal({
  subtask,
  submitting,
  error,
  onClose,
  onSubmit,
}: SubtaskModalProps) {
  const [title, setTitle] = useState(subtask.title ?? "");
  const [description, setDescription] = useState(subtask.description ?? "");
  const [estimatedMinutes, setEstimatedMinutes] = useState(
    subtask.estimatedMinutes ? String(subtask.estimatedMinutes) : "",
  );
  const [orderIndex, setOrderIndex] = useState(String(subtask.orderIndex ?? 1));
  const [status, setStatus] = useState(subtask.status ?? "ToDo");

  /** Lỗi validate nội bộ. */
  const [localError, setLocalError] = useState<string | null>(null);
  /** User đã đụng vào ô phút → mới bắt đầu tô viền đỏ. */
  const [minutesTouched, setMinutesTouched] = useState(false);

  /** Lỗi validate số phút (tối thiểu 10 phút). */
  const minutesError = useMemo(
    () => validateEstimatedMinutes("Est. minutes", estimatedMinutes),
    [estimatedMinutes],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [submitting, onClose]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError("Title is required.");
      return;
    }

    // Số phút tối thiểu 10 (xem `minutes-validation.ts`).
    if (minutesError) {
      setLocalError(minutesError);
      return;
    }

    const order = parseInt(orderIndex, 10);
    if (!Number.isFinite(order) || order < 1) {
      setLocalError("Order index must be a number greater than or equal to 1.");
      return;
    }
    setLocalError(null);

    onSubmit({
      title: trimmed,
      description: description.trim(),
      estimatedMinutes: estimatedMinutes ? parseInt(estimatedMinutes, 10) : 0,
      orderIndex: order,
      status,
    });
  }

  return (
    <div
      className="tm-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="tm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Edit subtask"
      >
        <div className="tm-modal-head">
          <div>
            <span className="tm-modal-eyebrow">Edit subtask</span>
            <h2 className="tm-modal-title">Update subtask</h2>
          </div>
          <button
            type="button"
            className="tm-modal-close"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <form className="tm-form" onSubmit={handleSubmit} noValidate>
          <div className="tm-form__row">
            {/* ---------- Cột trái ---------- */}
            <div className="tm-form__col">
              <div className="tm-form__legend">Details</div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="sm-title">Title *</label>
                <input
                  id="sm-title"
                  type="text"
                  className="tm-input"
                  placeholder="e.g. Wireframe the login screen"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setLocalError(null);
                  }}
                  required
                  autoFocus
                  disabled={submitting}
                />
              </div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="sm-desc">Description</label>
                <textarea
                  id="sm-desc"
                  className="tm-input tm-input--textarea"
                  placeholder="Optional details…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  disabled={submitting}
                />
              </div>
            </div>

            {/* ---------- Cột phải ---------- */}
            <div className="tm-form__col">
              <div className="tm-form__legend">Scheduling</div>

              <div className="tm-field-row">
                <div className="tm-field">
                  <label className="tm-label" htmlFor="sm-mins">
                    Est. minutes <span className="tm-label-optional">(min 10)</span>
                  </label>
                  <input
                    id="sm-mins"
                    type="number"
                    className={
                      "tm-input" +
                      (minutesTouched && minutesError ? " tm-input--error" : "")
                    }
                    placeholder="e.g. 60"
                    min={MIN_ESTIMATED_MINUTES}
                    step={5}
                    value={estimatedMinutes}
                    onChange={(e) => {
                      setEstimatedMinutes(e.target.value);
                      setMinutesTouched(true);
                      setLocalError(null);
                    }}
                    disabled={submitting}
                  />
                </div>

                <div className="tm-field">
                  <label className="tm-label" htmlFor="sm-order">Order</label>
                  <input
                    id="sm-order"
                    type="number"
                    className="tm-input"
                    min={1}
                    step={1}
                    value={orderIndex}
                    onChange={(e) => {
                      setOrderIndex(e.target.value);
                      setLocalError(null);
                    }}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="sm-status">Status</label>
                <select
                  id="sm-status"
                  className="tm-input"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  disabled={submitting}
                >
                  {SUBTASK_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {(localError || error) && (
            <div className="tm-form-error tm-form__full">
              <span className="material-symbols-outlined">error</span>
              {localError || error}
            </div>
          )}

          <div className="tm-form-actions tm-form__full">
            <button
              type="button"
              className="tm-btn tm-btn--ghost"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="tm-btn tm-btn--primary"
              disabled={submitting || !title.trim()}
            >
              {submitting ? (
                <>
                  <span className="material-symbols-outlined tm-btn-icon tm-spin">
                    progress_activity
                  </span>
                  Saving…
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined tm-btn-icon">check</span>
                  Save changes
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
