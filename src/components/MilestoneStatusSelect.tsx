import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  MILESTONE_STATUS_META,
  getMilestoneStatusMeta,
} from "../lib/milestone-status";
import "./milestone-status.css";

/**
 * ===========================================================
 * <MilestoneStatusSelect> — ô chọn trạng thái milestone CÓ GIẢI THÍCH
 * ===========================================================
 *
 * Vấn đề: tên trạng thái ("InProgress", "InRevision"…) không tự giải thích
 * cho người dùng mới → họ không biết nên chọn cái nào.
 *
 * Giải pháp (3 lớp, tăng dần theo nhu cầu):
 *   1. Dòng chú thích nhỏ NGAY DƯỚI ô chọn → luôn mô tả trạng thái
 *      đang chọn (cập nhật theo thay đổi của user).
 *   2. Icon "?" cạnh nhãn → khi rê chuột vào hiện bảng chú giải đầy đủ
 *      cả 5 trạng thái (giải thích từng cái một lần).
 *   3. `title` thuần cho screen-reader / trình duyệt cũ.
 *
 * Component dùng chung cho mọi màn (Milestones, Planning, Project Detail,
 * Group Detail) → nhãn + mô tả luôn GIỐNG NHAU, không lệch.
 */

/** Vị trí bảng chú giải (fixed, tính từ trigger). */
interface PanelPos {
  top: number;
  left: number;
}

/**
 * Bảng chú giải 5 trạng thái.
 *
 * ⚠️ Render qua `createPortal` + `position: fixed` vì nhiều modal trong app
 * có `overflow-y: auto` → nếu đặt panel tuyệt đối trong modal thì nó bị
 * cắt mất khi rê chuột.
 */
function Legend() {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PanelPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Ưu tiên hiện bên phải; nếu tràn viewport thì canh phải.
    const width = Math.min(336, Math.round(window.innerWidth * 0.78));
    let left = r.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }
    setPos({ top: r.bottom + 8, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, updatePos]);

  // Đóng khi bấm ra ngoài hoặc bấm Esc.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span className="mst-legend">
      <button
        ref={triggerRef}
        type="button"
        className="mst-legend__trigger"
        aria-label="Ý nghĩa của từng trạng thái là gì?"
        aria-expanded={open}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          help
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            className="mst-legend__panel"
            style={{ top: pos.top, left: pos.left }}
            role="tooltip"
          >
            <span className="mst-legend__title">
              Ý nghĩa của từng trạng thái
            </span>
            <ul className="mst-legend__list">
              {MILESTONE_STATUS_META.map((s) => (
                <li className="mst-legend__item" key={s.value}>
                  <span className="mst-legend__label">{s.label}</span>
                  <span className="mst-legend__desc">{s.description}</span>
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </span>
  );
}

export interface MilestoneStatusSelectProps {
  /** `id` của `<select>` (để `<label htmlFor>` trỏ tới). */
  id: string;
  /** Giá trị đang chọn. */
  value: string;
  /** Đổi trạng thái. */
  onChange: (value: string) => void;
  /** Khoá (đang submit). */
  disabled?: boolean;
  /** Class cho `<select>` (theo design system của từng trang). */
  selectClassName?: string;
  /** Class cho `<label>`. */
  labelClassName?: string;
  /** Nhãn hiển thị. */
  label?: string;
  /** Class cho wrapper. */
  className?: string;
  /**
   * Hiện dòng chú thích dưới ô chọn (mô tả trạng thái đang chọn).
   * Mặc định `true`.
   */
  showHint?: boolean;
}

export function MilestoneStatusSelect({
  id,
  value,
  onChange,
  disabled,
  selectClassName,
  labelClassName,
  label = "Status",
  className,
  showHint = true,
}: MilestoneStatusSelectProps) {
  const meta = getMilestoneStatusMeta(value);

  return (
    <div className={className}>
      <label className={labelClassName} htmlFor={id}>
        <span className="mst-label-text">{label}</span>
        <Legend />
      </label>

      <select
        id={id}
        className={selectClassName}
        value={value}
        disabled={disabled}
        title={meta ? `${meta.label} — ${meta.description}` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {MILESTONE_STATUS_META.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>

      {showHint && (
        <p className="mst-hint">
          <span
            className="material-symbols-outlined mst-hint__icon"
            aria-hidden="true"
          >
            info
          </span>
          <span>
            {meta?.description ??
              "Chọn giai đoạn này đang ở trạng thái nào."}
          </span>
        </p>
      )}
    </div>
  );
}
