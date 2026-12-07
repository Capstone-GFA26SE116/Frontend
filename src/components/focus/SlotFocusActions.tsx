import { useEffect, useState } from "react";
import { getTask, listSubtasks } from "../../lib/api-client";
import { useFocusActions } from "./focus-context";
import {
  buildFocusStartBody,
  canStartSlot,
  isClosedStatus,
  isSlotDimmed,
  isSlotFaded,
  isSlotRunning,
  slotPhaseLabel,
  startTiming,
  startTimingLabel,
  toSlotPhase,
} from "./focus-logic";
import { OverrunDialog } from "./OverrunDialog";
import "./focus.css";

/**
 * ===========================================================
 * <SlotFocusActions> — nút Start / Stop cho 1 schedule slot.
 * ===========================================================
 *
 * Quy tắc hiển thị theo spec FOCUS_START_STOP_REWORK_FE.md mục 3 + 6:
 *
 *   • `Proposed`  → KHÔNG có nút Start (chỉ xem, chưa duyệt → BE trả 400).
 *   • `Approved`  → có nút Start (cho phép bắt đầu sớm).
 *   • `Due`       → nút Start nổi bật.
 *   • `InProgress`→ nút Stop.
 *   • `Overrun`   → nút Stop (màu cảnh báo).
 *   • `Missed`    → có nút Start (làm bù).
 *   • `Postponed` → làm mờ nhưng VẪN Start được (BE cho phép).
 *   • `Done`      → không nút.
 *   • `Skipped` / `Cancelled` → ẩn hoặc làm mờ, không Start.
 *
 * ⚠️ MỚI (spec mục 2 + mục 3): Start trên task/subtask đã `Done`/`Skipped`
 * → BE trả 400 ("Hãy mở lại task trước khi làm việc"). Ta tra trạng thái
 * task (và subtask của slot) để **ẩn nút Start** — nhưng vẫn xử lý 400
 * từ server nếu trạng thái đổi giữa lúc render và lúc bấm.
 *
 * Slot đang chạy ở tab khác vẫn hiện "Stop" — vì `GET /api/focus/current`
 * là nguồn sự thật toàn cục, không phụ thuộc slot nào được bấm.
 *
 * ⚠️ ĐANG CÓ PHIÊN KHÁC CHẠY → mọi nút Start bị **disable** (icon ổ khoá),
 * chỉ slot đang chạy hiện nút Stop. Nguồn sự thật: `useFocusActions()`
 * (`GET /api/focus/current`). BE sẽ trả 409 nếu vẫn gọi Start.
 *
 * ⚠️ KHÔNG có luật thứ tự "làm trước - làm sau" nữa: việc xếp lịch SAU
 * vẫn Start được (BE cũng không chặn). Cảnh báo lệch giờ (sớm/muộn) chỉ
 * là thông tin, không chặn hành động.
 */

export interface SlotFocusActionsProps {
  /** Id của slot (null = không gắn slot → không Start được). */
  slotId: string | null;
  /** Id của task — bắt buộc cho `POST /api/focus/start`. */
  taskId: string | null;
  /**
   * Id của subtask mà slot này gắn với.
   *
   * ⚠️ Phải là `subTaskId` **của slot**, không phải của event. Spec mục 6.1:
   * "Slot gắn subtask nhưng không gửi `subTaskId` khi Start → Phiên **không**
   * có subtask. Backend **không tự lấy** `subTaskId` từ slot."
   *
   * Với event gộp nhiều slot của 1 task, `event.subTaskId` là `null` → nếu ta
   * dùng nó thì phiên sẽ mất nhãn subtask. Luôn truyền subtask của slot.
   */
  subTaskId?: string | null;
  /** Status của slot (BE trả string tự do). */
  status: string | null | undefined;
  /** Phút dự kiến của slot — dùng cho mốc đồng hồ. */
  plannedMinutes?: number;
  /** Kích thước nhỏ (dùng trong chip lịch). */
  compact?: boolean;
  /** Callback sau khi slot đổi trạng thái → refetch lịch. */
  onChanged?: () => void;
  /** Tên task — hiện trong dialog "Cần thêm phút". */
  taskTitle?: string | null;
  /**
   * Giờ bắt đầu của slot (ISO 8601 hoặc `Date`).
   *
   * ⚠️ Optional — dùng để tính cảnh báo lệch giờ (sớm/muộn) hiển thị
   * trên nút Start. Thiếu thì không hiện cảnh báo, Start vẫn bình thường.
   */
  startTime?: string | Date | null;
}

export function SlotFocusActions({
  slotId,
  taskId,
  subTaskId,
  status,
  plannedMinutes,
  compact,
  onChanged,
  taskTitle,
  startTime,
}: SlotFocusActionsProps) {
  const { start, openStopDialog, busy, hasActiveSession, currentSlotId } =
    useFocusActions();
  const phase = toSlotPhase(status);

  /** Mở dialog "Cần thêm X phút" (spec BE bước 8). */
  const [overrunOpen, setOverrunOpen] = useState(false);

  /*
   * Trạng thái task (và subtask của slot) — dùng để ẩn nút Start khi
   * task/subtask đã `Done`/`Skipped` (spec mục 3: BE trả 400).
   *
   * `null` = chưa biết (đang tải) → vẫn cho Start (BE sẽ báo lỗi nếu sai).
   */
  const [taskClosed, setTaskClosed] = useState<boolean | null>(null);
  const [subTaskClosed, setSubTaskClosed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!taskId) {
      // Không có task → không cần tra cứu gì. State đã là `null` mặc định
      // nên không cần setState đồng bộ (tránh lint set-state-in-effect).
      return;
    }
    let cancelled = false;
    void (async () => {
      const res = await getTask(taskId);
      if (cancelled) return;
      setTaskClosed(res.ok ? isClosedStatus(res.data.status) : null);

      // Chỉ cần tra subtask khi slot thực sự gắn 1 subtask.
      if (!subTaskId) {
        setSubTaskClosed(null);
        return;
      }
      const subs = await listSubtasks(taskId);
      if (cancelled) return;
      if (!subs.ok) {
        setSubTaskClosed(null);
        return;
      }
      const sub = subs.data.find((s) => s.id === subTaskId);
      setSubTaskClosed(sub ? isClosedStatus(sub.status) : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [taskId, subTaskId]);

  // Không có slot → không Start được (BE yêu cầu taskId, slotId là optional
  // nhưng start ngoài lịch không có ý nghĩa trong UI này).
  if (!slotId || !taskId) return null;

  /*
   * Narrow vào biến cục bộ: `slotId` / `taskId` là `string | null` ở props,
   * nhưng đã được guard ở trên → trong closure TS không tự narrow.
   */
  const slot: { id: string; subTaskId: string | null } = {
    id: slotId,
    subTaskId: subTaskId ?? null,
  };
  const task = taskId;

  // Slot đã ẩn mờ → không hiện gì.
  if (isSlotDimmed(phase)) return null;

  /*
   * Slot này có đang chạy không?
   *
   * ⚠️ Dựa trên `currentSlotId` (nguồn sự thật toàn cục từ
   * `GET /api/focus/current`) CHỨ KHÔNG chỉ status của slot → nếu data
   * lịch bị stale (slot vẫn `Approved` trong khi phiên đã chạy) thì nút
   * vẫn đúng phải là Stop.
   */
  const running =
    isSlotRunning(phase) || (hasActiveSession && currentSlotId === slotId);
  const startable = canStartSlot(phase);

  /*
   * Task/subtask đã đóng → ẩn nút Start.
   *
   * Spec mục 2 + mục 3: "Task hoặc subtask `Done`/`Skipped`: ẩn hoặc vô hiệu
   * nút Start (server trả `400` nếu vẫn gửi)."
   */
  const closed = taskClosed === true || subTaskClosed === true;

  // Không có hành động nào phù hợp (VD: Done, Proposed).
  if (!running && (!startable || closed)) return null;

  async function handleStart() {
    // Body theo spec mục 7: subtask lấy TỪ SLOT (backend không tự lấy).
    await start(buildFocusStartBody(task, slot));
    onChanged?.();
  }

  function handleStop() {
    openStopDialog();
  }

  if (running) {
    return (
      <>
        <button
          type="button"
          className={`fc-slot-btn fc-slot-btn--stop${compact ? " fc-slot-btn--compact" : ""}`}
          onClick={handleStop}
          disabled={busy}
          title={phase === "Overrun" ? "You're over time — click to stop" : "Stop the focus session"}
        >
          <span className="material-symbols-outlined">stop_circle</span>
          <span>{phase === "Overrun" ? "Overrun — Stop" : "Stop"}</span>
        </button>

        {/* Spec BE bước 8: "Đang làm mà trễ giờ → Cần thêm X phút". */}
        <button
          type="button"
          className={`fc-slot-btn fc-slot-btn--overrun${compact ? " fc-slot-btn--compact" : ""}`}
          onClick={() => setOverrunOpen(true)}
          disabled={busy}
          title="Not finished — need more time"
        >
          <span className="material-symbols-outlined">more_time</span>
          <span>Add minutes</span>
        </button>

        <OverrunDialog
          /* `key` gồm cả cờ mở → mỗi lần mở lại là 1 instance mới,
             state (phút đã chọn, kết quả AI) không bị giữ lại từ lần trước. */
          key={`${slotId}-${overrunOpen ? "open" : "closed"}`}
          slotId={overrunOpen ? slotId : null}
          taskTitle={taskTitle}
          plannedMinutes={plannedMinutes}
          onClose={() => setOverrunOpen(false)}
          onApplied={onChanged}
        />
      </>
    );
  }

  const label =
    phase === "Missed"
      ? "Make up"
      : phase === "Approved"
        ? "Start early"
        : phase === "Postponed"
          ? "Redo"
          : "Start";

  const faded = isSlotFaded(phase);

  /*
   * Đang có phiên KHÁC chạy → disable Start (BE sẽ trả 409 nếu gọi).
   *
   * ⚠️ Không chặn nhóm: nhóm có session riêng (`/api/group-focus/current`)
   * và endpoint riêng → nhánh cá nhân không bị ảnh hưởng.
   *
   * → VẪN hiện nút Start nhưng disable + icon ổ khoá. Người dùng thấy rõ
   *   là có việc, chỉ là chưa được phép làm chưa.
   */
  if (hasActiveSession && !running) {
    return (
      <button
        type="button"
        className={`fc-slot-btn fc-slot-btn--start fc-slot-btn--blocked${compact ? " fc-slot-btn--compact" : ""}`}
        disabled
        title="Another focus session is already running — stop it first"
      >
        <span className="material-symbols-outlined">lock</span>
        <span>{label}</span>
        <span className="fc-slot-btn__status">{slotPhaseLabel(phase)}</span>
      </button>
    );
  }

  /*
   * Cảnh báo lệch giờ so với lịch (sớm / muộn) — CHỈ để thông tin, KHÔNG
   * chặn Start. Việc xếp lịch sau vẫn làm được bình thường.
   */
  const timingText = startTimingLabel(startTiming(startTime));

  return (
    <button
      type="button"
      className={`fc-slot-btn fc-slot-btn--start${faded ? " fc-slot-btn--faded" : ""}${compact ? " fc-slot-btn--compact" : ""}`}
      onClick={() => void handleStart()}
      disabled={busy}
      title={
        timingText
          ? `${timingText}. Start the focus session${
              plannedMinutes ? ` (${plannedMinutes} min)` : ""
            }`
          : plannedMinutes
            ? `Start the focus session (${plannedMinutes} min)`
            : "Start the focus session"
      }
    >
      <span className="material-symbols-outlined">play_circle</span>
      <span>{label}</span>
      {timingText ? (
        <span className="fc-slot-btn__timing">{timingText}</span>
      ) : null}
      <span className="fc-slot-btn__status">{slotPhaseLabel(phase)}</span>
    </button>
  );
}
