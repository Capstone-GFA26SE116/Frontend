import type { ToastItem, ToastKind } from "./useCenterToast";
import "./toast.css";

const ICONS: Record<ToastKind, string> = {
  success: "check_circle",
  error: "error",
  info: "info",
};

/* ===========================================================
 * <CenterToasts toasts={toasts} onDismiss={...} />
 * Đặt 1 lần ở gốc layout để toast hiện giữa màn hình.
 * =========================================================== */
export function CenterToasts({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="mtoast-layer" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`mtoast mtoast--${t.kind}`} onClick={() => onDismiss(t.id)}>
          <span className="material-symbols-outlined mtoast__icon">{ICONS[t.kind]}</span>
          <div className="mtoast__body">
            <span className="mtoast__title">{t.title}</span>
            {t.detail && <span className="mtoast__detail">{t.detail}</span>}
          </div>
          <button
            type="button"
            className="mtoast__close"
            aria-label="Close"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss(t.id);
            }}
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
      ))}
    </div>
  );
}