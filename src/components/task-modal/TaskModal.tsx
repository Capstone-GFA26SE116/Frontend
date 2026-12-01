import { useEffect, useMemo, useRef, useState } from "react";
import {
  firstError,
  nowDateTimeInputValue,
  validateNotPast,
  validateOrder,
} from "../../lib/date-validation";
import {
  MIN_ESTIMATED_MINUTES,
  validateEstimatedMinutes,
} from "../../lib/minutes-validation";
import type {
  DomainDto,
  MilestoneDto,
  TaskDto,
} from "../../lib/api-client";
import "./task-modal.css";

/* ============================================================
 * TaskModal — modal sửa/tạo task, dùng chung cho /planning và
 * /projects/:projectId. Giao diện 2 cột ngang: Details | Scheduling.
 *
 * ⚠️ Fixed start/end CHỈ hiện khi Task type = "Fixed". Task "Flexible"
 * không được phép chỉnh fixed window → payload gửi `fixedStart/fixedEnd = null`.
 * ============================================================ */

export interface TaskModalValue {
  title: string;
  description: string;
  taskType: string;
  status: string;
  domainId: string | null;
  milestoneId: string | null;
  deadline: string | null;
  estimatedMinutes: number;
  aiEstimatedMinutes?: number;
  fixedStart: string | null;
  fixedEnd: string | null;
}

/** Options dùng chung với BE (BE trả về "Flexible"/"Fixed"). */
const TASK_TYPE_OPTIONS = ["Flexible", "Fixed"] as const;
const TASK_STATUS_OPTIONS = [
  "ToDo",
  "Scheduled",
  "InProgress",
  "Done",
  "Skipped",
] as const;

/**
 * Chuyển 1 chuỗi ISO (từ BE) về định dạng `YYYY-MM-DDTHH:mm` theo giờ địa
 * phương — giá trị mà `<input type="datetime-local">` nhận.
 */
export function toDatetimeLocal(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

export interface TaskModalProps {
  /** Task đang sửa. Bỏ trống (null) → chế độ "Create task". */
  task?: TaskDto | null;
  milestones: MilestoneDto[];
  domains: DomainDto[];
  submitting: boolean;
  /** Lỗi từ API (hiển thị dưới form). */
  error?: string | null;
  onClose: () => void;
  onSubmit: (value: TaskModalValue) => void;
  /** Callback khi bấm "New milestone" (chỉ hiện ở chế độ create, chưa có milestone). */
  onCreateMilestone?: () => void;
}

export function TaskModal({
  task,
  milestones,
  domains,
  submitting,
  error,
  onClose,
  onSubmit,
  onCreateMilestone,
}: TaskModalProps) {
  const isEdit = !!task;
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [taskType, setTaskType] = useState(task?.taskType ?? "Flexible");
  const [status, setStatus] = useState(task?.status ?? "ToDo");
  const [milestoneId, setMilestoneId] = useState<string>(
    task?.milestoneId ?? milestones[0]?.id ?? "",
  );
  const [domainId, setDomainId] = useState<string>(task?.domainId ?? "");
  const [deadline, setDeadline] = useState(toDatetimeLocal(task?.deadline));
  const [estimatedMinutes, setEstimatedMinutes] = useState(
    task?.estimatedMinutes ? String(task.estimatedMinutes) : "",
  );
  const [fixedStart, setFixedStart] = useState(toDatetimeLocal(task?.fixedStart));
  const [fixedEnd, setFixedEnd] = useState(toDatetimeLocal(task?.fixedEnd));

  // Custom dropdown Domain
  const [domainOpen, setDomainOpen] = useState(false);
  const [domainQuery, setDomainQuery] = useState("");
  const domainComboRef = useRef<HTMLDivElement | null>(null);

  /** Lỗi validate nội bộ (chưa gửi BE). */
  const [localError, setLocalError] = useState<string | null>(null);
  /** User đã đụng vào ô phút → mới bắt đầu tô viền đỏ. */
  const [minutesTouched, setMinutesTouched] = useState(false);

  const hasMilestone = milestones.length > 0;
  const isFixed = taskType.toLowerCase() === "fixed";

  const selectedDomainName = domains.find((d) => d.id === domainId)?.name ?? "";
  const filteredDomains = useMemo(() => {
    const q = domainQuery.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter((d) => d.name.toLowerCase().includes(q));
  }, [domains, domainQuery]);

  /** Lỗi validate số phút (tối thiểu 10 phút). */
  const minutesError = useMemo(
    () => validateEstimatedMinutes("Est. minutes", estimatedMinutes),
    [estimatedMinutes],
  );

  // Click-outside để đóng dropdown Domain
  useEffect(() => {
    if (!domainOpen) return;
    function onDown(e: MouseEvent) {
      const el = domainComboRef.current;
      if (el && !el.contains(e.target as Node)) {
        setDomainOpen(false);
        setDomainQuery("");
      }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [domainOpen]);

  // Escape để đóng modal
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [submitting, onClose]);

  function toUtcIso(local: string): string | null {
    if (!local) return null;
    const d = new Date(local);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError("Title is required.");
      return;
    }
    // Guard: chặn submit khi chưa có milestone (chỉ áp dụng lúc tạo mới).
    if (!isEdit && !hasMilestone) return;

    /*
     * Validate thời gian: deadline / fixedStart / fixedEnd phải ở tương lai,
     * và fixedEnd phải sau fixedStart.
     *
     * ⚠️ Khi EDIT: task cũ có thể đã có deadline/fixed trong quá khứ → không
     * chặn user lưu lại các giá trị **không đổi**. Chỉ validate những mốc
     * user vừa sửa (khác với giá trị ban đầu).
     */
    const changed = (local: string, original: string | null | undefined) =>
      !isEdit || local !== toDatetimeLocal(original);
    const dateError = firstError(
      changed(deadline, task?.deadline)
        ? validateNotPast("Deadline", deadline)
        : null,
      changed(fixedStart, task?.fixedStart)
        ? validateNotPast("Fixed start", fixedStart)
        : null,
      changed(fixedEnd, task?.fixedEnd)
        ? validateNotPast("Fixed end", fixedEnd)
        : null,
      validateOrder("Fixed end", fixedEnd, "fixed start", fixedStart),
      minutesError,
    );
    if (dateError) {
      setLocalError(dateError);
      return;
    }
    setLocalError(null);

    onSubmit({
      title: trimmed,
      description: description.trim(),
      taskType,
      status,
      domainId: domainId || null,
      milestoneId: milestoneId || null,
      deadline: toUtcIso(deadline),
      estimatedMinutes: estimatedMinutes ? parseInt(estimatedMinutes, 10) : 0,
      aiEstimatedMinutes: task?.aiEstimatedMinutes ?? 0,
      // Flexible → không có fixed window.
      fixedStart: isFixed ? toUtcIso(fixedStart) : null,
      fixedEnd: isFixed ? toUtcIso(fixedEnd) : null,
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
        aria-label={isEdit ? "Edit task" : "Create task"}
      >
        <div className="tm-modal-head">
          <div>
            <span className="tm-modal-eyebrow">{isEdit ? "Edit task" : "New task"}</span>
            <h2 className="tm-modal-title">
              {isEdit ? "Update task" : "Create task"}
            </h2>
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
          {/* ============ Hàng 1 — hai cột song song ============ */}
          <div className="tm-form__row">
            {/* ---------- Cột trái — thông tin chính ---------- */}
            <div className="tm-form__col">
              <div className="tm-form__legend">Details</div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="tm-title">Title *</label>
                <input
                  id="tm-title"
                  type="text"
                  className="tm-input"
                  placeholder="e.g. Design login screen"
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
                <label className="tm-label" htmlFor="tm-desc">Description</label>
                <textarea
                  id="tm-desc"
                  className="tm-input tm-input--textarea"
                  placeholder="Optional details…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  disabled={submitting}
                />
              </div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="tm-milestone">Milestone *</label>
                <select
                  id="tm-milestone"
                  className="tm-input"
                  value={milestoneId}
                  onChange={(e) => setMilestoneId(e.target.value)}
                  disabled={!hasMilestone || submitting}
                  required
                >
                  {isEdit && milestoneId && !milestones.some((m) => m.id === milestoneId) && (
                    <option value={milestoneId}>— Current milestone —</option>
                  )}
                  {hasMilestone ? (
                    milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        #{m.orderIndex} — {m.name}
                      </option>
                    ))
                  ) : (
                    <option value="">— No milestones yet —</option>
                  )}
                </select>
              </div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="tm-domain">
                  Domain <span className="tm-label-optional">(optional)</span>
                </label>

                {/* Custom searchable dropdown */}
                <div
                  className={`tm-domain-combo ${domainOpen ? "is-open" : ""}`}
                  ref={domainComboRef}
                >
                  <button
                    type="button"
                    id="tm-domain"
                    className="tm-input tm-domain-trigger"
                    onClick={() => {
                      setDomainOpen(!domainOpen);
                      setDomainQuery("");
                    }}
                    disabled={domains.length === 0 || submitting}
                  >
                    <span
                      className={
                        selectedDomainName
                          ? "tm-domain-trigger__value"
                          : "tm-domain-trigger__placeholder"
                      }
                    >
                      {selectedDomainName || "— No domain —"}
                    </span>
                    <span className="tm-domain-trigger__icons">
                      {selectedDomainName && (
                        <span
                          className="tm-domain-trigger__icon"
                          role="button"
                          aria-label="Clear domain"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDomainId("");
                            setDomainQuery("");
                          }}
                        >
                          <span className="material-symbols-outlined">close</span>
                        </span>
                      )}
                      <span className="tm-domain-trigger__icon">
                        <span className="material-symbols-outlined">
                          {domainOpen ? "expand_less" : "expand_more"}
                        </span>
                      </span>
                    </span>
                  </button>

                  {domainOpen && (
                    <div className="tm-domain-popover" role="listbox">
                      <div className="tm-domain-search">
                        <span className="material-symbols-outlined">search</span>
                        <input
                          type="text"
                          autoFocus
                          placeholder="Search domains…"
                          value={domainQuery}
                          onChange={(e) => setDomainQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              setDomainOpen(false);
                              setDomainQuery("");
                            }
                          }}
                        />
                      </div>
                      <div className="tm-domain-list">
                        {filteredDomains.length === 0 ? (
                          <div className="tm-domain-empty">
                            {domains.length === 0
                              ? "No domains available"
                              : `No match for “${domainQuery}”`}
                          </div>
                        ) : (
                          filteredDomains.map((d) => (
                            <button
                              type="button"
                              key={d.id}
                              className={`tm-domain-option ${
                                d.id === domainId ? "is-selected" : ""
                              }`}
                              onClick={() => {
                                setDomainId(d.id);
                                setDomainQuery("");
                                setDomainOpen(false);
                              }}
                              role="option"
                              aria-selected={d.id === domainId}
                            >
                              <span className="tm-domain-option__check">
                                {d.id === domainId ? (
                                  <span className="material-symbols-outlined">
                                    check
                                  </span>
                                ) : null}
                              </span>
                              <span className="tm-domain-option__name">
                                {d.name}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                      <div className="tm-domain-foot">
                        {filteredDomains.length}/{domains.length} domains
                      </div>
                    </div>
                  )}
                </div>

                {domains.length === 0 && (
                  <span className="tm-field-hint">No domains available — leave empty.</span>
                )}
              </div>
            </div>

            {/* ---------- Cột phải — thuộc tính & lịch ---------- */}
            <div className="tm-form__col">
              <div className="tm-form__legend">Scheduling</div>

              <div className="tm-field-row">
                <div className="tm-field">
                  <label className="tm-label" htmlFor="tm-type">Task type</label>
                  <select
                    id="tm-type"
                    className="tm-input"
                    value={taskType}
                    onChange={(e) => {
                      const v = e.target.value;
                      setTaskType(v);
                      // Đổi sang flexible: xoá luôn start/end trong state
                      // (payload khi submit vốn đã trả null, nhưng reset để UX sạch)
                      if (v.toLowerCase() !== "fixed") {
                        setFixedStart("");
                        setFixedEnd("");
                      }
                    }}
                    disabled={submitting}
                  >
                    {TASK_TYPE_OPTIONS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div className="tm-field">
                  <label className="tm-label" htmlFor="tm-status">Status</label>
                  <select
                    id="tm-status"
                    className="tm-input"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    disabled={submitting}
                  >
                    {TASK_STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="tm-deadline">Deadline</label>
                <input
                  id="tm-deadline"
                  type="datetime-local"
                  className="tm-input"
                  min={nowDateTimeInputValue()}
                  value={deadline}
                  onChange={(e) => {
                    setDeadline(e.target.value);
                    setLocalError(null);
                  }}
                  disabled={submitting}
                />
              </div>

              <div className="tm-field">
                <label className="tm-label" htmlFor="tm-mins">
                  Est. minutes <span className="tm-label-optional">(min 10)</span>
                </label>
                <input
                  id="tm-mins"
                  type="number"
                  className={
                    "tm-input" +
                    (minutesTouched && minutesError ? " tm-input--error" : "")
                  }
                  placeholder="e.g. 120"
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

              {/*
                ⚠️ Fixed start/end CHỈ hiện khi Task type = "Fixed".
                Task "Flexible" không được phép chỉnh fixed window.
              */}
              {isFixed && (
                <div className="tm-field-row">
                  <div className="tm-field">
                    <label className="tm-label" htmlFor="tm-fixed-start">
                      Fixed start *
                    </label>
                    <input
                      id="tm-fixed-start"
                      type="datetime-local"
                      className="tm-input"
                      min={nowDateTimeInputValue()}
                      value={fixedStart}
                      onChange={(e) => {
                        setFixedStart(e.target.value);
                        setLocalError(null);
                      }}
                      disabled={submitting}
                    />
                  </div>
                  <div className="tm-field">
                    <label className="tm-label" htmlFor="tm-fixed-end">
                      Fixed end *
                    </label>
                    <input
                      id="tm-fixed-end"
                      type="datetime-local"
                      className="tm-input"
                      min={fixedStart || nowDateTimeInputValue()}
                      value={fixedEnd}
                      onChange={(e) => {
                        setFixedEnd(e.target.value);
                        setLocalError(null);
                      }}
                      disabled={submitting}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ============ Hàng 2 — cảnh báo + hành động ============ */}
          {!hasMilestone && !isEdit && onCreateMilestone && (
            <div className="tm-milestone-required tm-form__full">
              <span className="material-symbols-outlined">flag</span>
              <div>
                <strong>Create a milestone first.</strong>
                <p>Tasks need to belong to a milestone (phase) of the project.</p>
              </div>
              <button
                type="button"
                className="tm-btn tm-btn--primary tm-btn--sm"
                onClick={onCreateMilestone}
              >
                <span className="material-symbols-outlined tm-btn-icon">add</span>
                New milestone
              </button>
            </div>
          )}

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
              disabled={
                submitting ||
                !title.trim() ||
                (!isEdit && !hasMilestone) ||
                (isFixed && (!fixedStart || !fixedEnd))
              }
            >
              {submitting ? (
                <>
                  <span className="material-symbols-outlined tm-btn-icon tm-spin">
                    progress_activity
                  </span>
                  {isEdit ? "Saving…" : "Creating…"}
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined tm-btn-icon">
                    {isEdit ? "check" : "add"}
                  </span>
                  {isEdit ? "Save changes" : "Create task"}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
