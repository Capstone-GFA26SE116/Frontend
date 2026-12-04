import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { AdminToastState } from "./admin-constants";

/**
 * Shared components for the admin area.
 *
 * Class prefix: `.adm-*` — follows `DESIGN.md`:
 *   - canvas background #101010, card #101010 + 1px hairline border #3d3a39
 *   - single accent: electric green #00d992 (CTA / live status only)
 *   - numbers use SF Mono, narrative text uses Inter
 *   - corner radius: button/input 6px, card 8px, pill 9999px
 */

/* ================================================================
 * Toast — reports the result of an action
 * ================================================================ */

export function AdminToast({
  toast,
  onClose,
}: {
  toast: AdminToastState;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!toast.visible) return;
    const t = window.setTimeout(onClose, 4200);
    return () => window.clearTimeout(t);
  }, [toast.visible, onClose]);

  if (!toast.visible) return null;

  const icon =
    toast.tone === "success"
      ? "check_circle"
      : toast.tone === "error"
        ? "error"
        : "info";

  return (
    <div
      className={`adm-toast adm-toast--${toast.tone}`}
      role="status"
      aria-live="polite"
    >
      <span className="material-symbols-outlined adm-toast__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="adm-toast__msg">{toast.message}</span>
      <button
        type="button"
        className="adm-toast__close"
        onClick={onClose}
        aria-label="Close notification"
      >
        <span className="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </div>
  );
}

/* ================================================================
 * Modal — Level 3 elevation theo DESIGN.md
 * ================================================================ */

export function AdminModal({
  open,
  title,
  eyebrow,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="adm-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`adm-modal${wide ? " adm-modal--wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="adm-modal__head">
          <div>
            {eyebrow && <span className="adm-eyebrow">{eyebrow}</span>}
            <h2 className="adm-modal__title">{title}</h2>
          </div>
          <button
            type="button"
            className="adm-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div className="adm-modal__body">{children}</div>
        {footer && <div className="adm-modal__foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ================================================================
 * Reason required — mandatory reason input for write operations
 * ================================================================ */

export function AdminReasonField({
  value,
  onChange,
  required = true,
  placeholder = "Example: Adjust plan pricing per the Q4 price sheet",
  error,
  id = "adm-reason",
}: {
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  placeholder?: string;
  error?: string;
  id?: string;
}) {
  const trimmed = value.trim();
  return (
      <div className="adm-field adm-field--reason">
        <label className="adm-label" htmlFor={id}>
          Reason for this change
          {required && <span className="adm-req"> *required*</span>}
        </label>
      <textarea
        id={id}
        className={`adm-textarea${error ? " adm-input--error" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={3}
        maxLength={1000}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
      />
      <div className="adm-field__meta" id={`${id}-hint`}>
        <span className={error ? "adm-field__error" : "adm-field__hint"}>
          {error ??
            "Explain why you are making this change. It is saved in the Admin audit log (max 1000 characters)."}
        </span>
        <span className="adm-field__count">{trimmed.length}/1000</span>
      </div>
    </div>
  );
}

/* ================================================================
 * Confirm dialog — shared by destructive / lock actions
 * ================================================================ */

export function AdminConfirmDialog({
  open,
  title,
  eyebrow,
  message,
  confirmLabel = "Confirm",
  danger = false,
  busy = false,
  reasonRequired = false,
  reason = "",
  onReasonChange,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  eyebrow?: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  reasonRequired?: boolean;
  reason?: string;
  onReasonChange?: (v: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const reasonInvalid = reasonRequired && !reason.trim();
  /** Chỉ hiện lỗi sau khi user đã bấm confirm 1 lần (tránh lỗi ngay khi mở). */
  const [reasonTouched, setReasonTouched] = useState(false);

  // Mỗi lần mở/đóng dialog → xoá cờ "đã thao tác" (reset state trong render,
  // không dùng effect để tránh cascading render).
  const [lastOpen, setLastOpen] = useState(open);
  if (lastOpen !== open) {
    setLastOpen(open);
    if (open) setReasonTouched(false);
  }

  return (
    <AdminModal
      open={open}
      title={title}
      eyebrow={eyebrow}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button
            type="button"
            className="adm-btn adm-btn--outline"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`adm-btn ${danger ? "adm-btn--danger" : "adm-btn--primary"}`}
            onClick={() => {
              if (reasonInvalid) {
                // Chưa có lý do → hiện lỗi ngay dưới ô nhập, không gọi API.
                setReasonTouched(true);
                return;
              }
              onConfirm();
            }}
            disabled={busy}
          >
            {busy && (
              <span
                className="material-symbols-outlined adm-spin"
                aria-hidden="true"
              >
                progress_activity
              </span>
            )}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="adm-confirm__msg">{message}</div>
      {reasonRequired && onReasonChange && (
        <AdminReasonField
          value={reason}
          onChange={(v) => {
            onReasonChange(v);
            setReasonTouched(true);
          }}
          id="adm-confirm-reason"
          error={
            reasonTouched && reasonInvalid
              ? "Please explain why you are making this change."
              : undefined
          }
        />
      )}
    </AdminModal>
  );
}

/* ================================================================
 * Empty / loading / error states
 * ================================================================ */

export function AdminEmptyState({
  icon = "inbox",
  title,
  hint,
  action,
}: {
  icon?: string;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="adm-empty">
      <span className="material-symbols-outlined adm-empty__icon" aria-hidden="true">
        {icon}
      </span>
      <p className="adm-empty__title">{title}</p>
      {hint && <p className="adm-empty__hint">{hint}</p>}
      {action}
    </div>
  );
}

export function AdminLoading({ label = "Loading data…" }: { label?: string }) {
  return (
    <div className="adm-loading" role="status">
      <span className="material-symbols-outlined adm-spin" aria-hidden="true">
        progress_activity
      </span>
      <span>{label}</span>
    </div>
  );
}

export function AdminErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="adm-error-state" role="alert">
      <span className="material-symbols-outlined" aria-hidden="true">error</span>
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="adm-btn adm-btn--outline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/* ================================================================
 * Pagination
 * ================================================================ */

export function AdminPagination({
  page,
  pageSize,
  totalCount,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  totalCount: number;
  onPageChange: (p: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalCount / Math.max(1, pageSize)));
  if (totalCount === 0) return null;

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalCount);

  return (
    <div className="adm-pagination">
      <span className="adm-pagination__info">
        <span className="adm-mono">{from}</span>–<span className="adm-mono">{to}</span>{" "}
        / <span className="adm-mono">{totalCount}</span>
      </span>
      <div className="adm-pagination__controls">
        <button
          type="button"
          className="adm-btn adm-btn--outline adm-btn--sm"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            chevron_left
          </span>
          Previous
        </button>
        <span className="adm-pagination__page adm-mono">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="adm-btn adm-btn--outline adm-btn--sm"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
        >
          Sau
          <span className="material-symbols-outlined" aria-hidden="true">
            chevron_right
          </span>
        </button>
      </div>
    </div>
  );
}

/* ================================================================
 * Status pill
 * ================================================================ */

export function AdminPill({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warn" | "danger" | "accent";
  children: ReactNode;
}) {
  return <span className={`adm-pill adm-pill--${tone}`}>{children}</span>;
}
