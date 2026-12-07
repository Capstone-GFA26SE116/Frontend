/**
 * ============================================================
 * Logic dùng chung cho UI Focus Session.
 * ============================================================
 *
 * Tách riêng khỏi component để:
 *  - Giữ react-refresh hoạt động (file .ts chỉ chứa logic).
 *  - Test/đọc dễ hơn — không phải lần theo JSX.
 */

import type { FocusStopReason } from "../../lib/api-client";

/* ---------- Định dạng thời gian ---------- */

/**
 * Định dạng giây → "MM:SS" hoặc "H:MM:SS".
 *
 * Dùng font mono ở UI nên ta chỉ cần số + dấu phẩy, không đơn vị.
 */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Định dạng phút → "45 phút" / "1h 30" cho phần mô tả.
 */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} giờ` : `${h}h ${rem}`;
}

/* ---------- Nhãn trạng thái slot ---------- */

/**
 * Trạng thái slot mà BE trả về (qua `GET /api/calendar`).
 *
 * Bảng ánh xạ theo spec FOCUS_SESSION_FE.md mục 1.
 */
export type FocusSlotPhase =
  | "Proposed"
  | "Approved"
  | "Due"
  | "InProgress"
  | "Overrun"
  | "Done"
  | "Missed"
  | "Skipped"
  | "Cancelled"
  | "Postponed"
  | "Unknown";

/** Chuẩn hoá status bất kỳ về `FocusSlotPhase`. */
export function toSlotPhase(status: string | null | undefined): FocusSlotPhase {
  if (!status) return "Unknown";
  const s = status.trim().toLowerCase();
  switch (s) {
    case "proposed":
      return "Proposed";
    case "approved":
      return "Approved";
    case "due":
      return "Due";
    case "inprogress":
    case "in_progress":
    case "in progress":
      return "InProgress";
    case "overrun":
      return "Overrun";
    case "done":
    case "completed":
      return "Done";
    case "missed":
    case "notstarted":
    case "not_started":
      return "Missed";
    case "skipped":
      return "Skipped";
    case "cancelled":
    case "canceled":
      return "Cancelled";
    case "postponed":
      return "Postponed";
    default:
      return "Unknown";
  }
}

/**
 * Slot này có cho phép bấm Start không?
 *
 * Theo spec FOCUS_SESSION_FE (1).md mục 4:
 *   "Start được khi slot ở: `Approved`, `Due`, `InProgress`, `Overrun`,
 *    `Missed`, `Postponed`. Slot `Proposed`, `Done`, `Skipped`, `Cancelled`
 *    thì 400."
 *
 * Lưu ý `InProgress` / `Overrun` nằm trong danh sách Start-được của BE, nhưng
 * ở UI ta hiện nút **Stop** thay vì Start (xem `isSlotRunning`) — vì đang
 * có phiên chạy thì Start sẽ trả 409.
 */
export function canStartSlot(phase: FocusSlotPhase): boolean {
  return (
    phase === "Approved" ||
    phase === "Due" ||
    phase === "InProgress" ||
    phase === "Overrun" ||
    phase === "Missed" ||
    phase === "Postponed"
  );
}

/**
 * Slot này đang có phiên chạy (nên hiện nút Stop thay vì Start)?
 */
export function isSlotRunning(phase: FocusSlotPhase): boolean {
  return phase === "InProgress" || phase === "Overrun";
}

/**
 * Slot này bị "ẩn mờ" (không quan tâm)?
 *
 * ⚠️ Theo spec mục 4, `Postponed` cũng nằm trong nhóm "Bỏ qua, hủy, dời
 * → Ẩn hoặc làm mờ", **NHƯNG** BE vẫn cho Start được với `Postponed`
 * ("Start được khi slot ở: Approved, Due, InProgress, Overrun, Missed,
 * Postponed"). Vì vậy:
 *   • `Skipped` / `Cancelled` → dim + KHÔNG Start (BE trả 400).
 *   • `Postponed` → dim nhưng VẪN Start được → không nằm trong hàm này.
 */
export function isSlotDimmed(phase: FocusSlotPhase): boolean {
  return phase === "Skipped" || phase === "Cancelled";
}

/**
 * Slot này bị "làm mờ" nhưng vẫn hành động được (Postponed).
 *
 * Hiển thị dạng mờ để user biết nó đã bị dời, nhưng vẫn cho bấm Start
 * (BE cho phép).
 */
export function isSlotFaded(phase: FocusSlotPhase): boolean {
  return phase === "Postponed";
}

/** Nhãn tiếng Anh của trạng thái slot — dùng cho badge. */
export function slotPhaseLabel(phase: FocusSlotPhase): string {
  switch (phase) {
    case "Proposed":
      return "Pending approval";
    case "Approved":
      return "Approved";
    case "Due":
      return "Due";
    case "InProgress":
      return "In progress";
    case "Overrun":
      return "Overrun";
    case "Done":
      return "Completed";
    case "Missed":
      return "Missed";
    case "Skipped":
      return "Skipped";
    case "Cancelled":
      return "Cancelled";
    case "Postponed":
      return "Moved";
    default:
      return "Unknown";
  }
}

/* ---------- Trạng thái task / subtask ---------- */

/**
 * Độ lệch giờ khi bấm Start so với lịch.
 *
 * - `early` : bắt đầu SỚM hơn giờ slot (BE tự cảnh báo nếu sớm > 2h).
 * - `late`  : bắt đầu MUỘN hơn giờ slot (slot đã qua giờ mà chưa làm).
 * - `null`  : đúng giờ, hoặc không biết giờ bắt đầu.
 */
export type StartTiming = { kind: "early" | "late"; minutes: number } | null;

/**
 * Tính độ lệch (phút) giữa `now` và giờ bắt đầu của slot.
 *
 * ⚠️ CHỈ để hiển thị cảnh báo — KHÔNG chặn Start. Việc lịch sau vẫn
 * Start được bình thường.
 *
 * @param startTime Giờ bắt đầu slot (ISO 8601 hoặc `Date`).
 * @param now       Thời điểm hiện tại (mặc định `new Date()`).
 */
export function startTiming(
  startTime: string | Date | null | undefined,
  now: Date = new Date(),
): StartTiming {
  if (!startTime) return null;
  const d = startTime instanceof Date ? startTime : new Date(startTime);
  if (Number.isNaN(d.getTime())) return null;
  const diffMin = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (diffMin > 0) return { kind: "late", minutes: diffMin };
  if (diffMin < 0) return { kind: "early", minutes: Math.abs(diffMin) };
  return null;
}

/**
 * Nhãn tiếng Anh cho cảnh báo lệch giờ (hiển thị trên nút Start).
 *
 * - `late`  → "Late by 45m"
 * - `early` → "Early by 30m"
 */
export function startTimingLabel(timing: StartTiming): string {
  if (!timing) return "";
  if (timing.kind === "late") return `Late by ${timing.minutes}m`;
  return `Early by ${timing.minutes}m`;
}

/**
 * Trạng thái task mà BE chấp nhận.
 *
 * ⚠️ BE trả `status` là **string tự do** (không có enum trong swagger), nên
 * ta dùng union lỏng (`| (string & {})`) để không ép chặt.
 *
 * Theo spec `FOCUS_SESSION_FE (1).md` mục 2: task/subtask có trạng thái
 * `ToDo`, `Done`, `Skipped`. BE còn có thể trả `Scheduled` / `InProgress`
 * (do hệ thống đặt khi đã duyệt slot / bắt đầu làm) → ta liệt kê để
 * autocomplete, nhưng **không** dựa vào chúng để quyết định hành động.
 */
export type FocusTaskStatus =
  | "ToDo"
  | "Scheduled"
  | "InProgress"
  | "Done"
  | "Skipped"
  | (string & {});

/** Trạng thái subtask: `ToDo`, `Done`, `Skipped`. */
export type FocusSubtaskStatus = "ToDo" | "Done" | "Skipped" | (string & {});

/** Chuẩn hoá status task về dạng đã biết (fallback = chính chuỗi gốc). */
export function toTaskStatus(status: string | null | undefined): string {
  if (!status) return "ToDo";
  const s = status.trim().toLowerCase();
  switch (s) {
    case "todo":
    case "pending":
      return "ToDo";
    case "scheduled":
      return "Scheduled";
    case "inprogress":
    case "in_progress":
    case "in progress":
      return "InProgress";
    case "done":
    case "completed":
      return "Done";
    case "skipped":
      return "Skipped";
    default:
      return status;
  }
}

/**
 * Task/subtask này đã đóng chưa (`Done` / `Skipped`)?
 *
 * Spec mục 2 + mục 3: Start trên task `Done`/`Skipped` → BE trả 400
 * ("Hãy mở lại task trước khi làm việc"). FE nên ẨN nút Start.
 */
export function isClosedStatus(status: string | null | undefined): boolean {
  const s = toTaskStatus(status);
  return s === "Done" || s === "Skipped";
}

/**
 * Bảng chuyển trạng thái hợp lệ.
 *
 * Server là nơi quyết định — bảng này chỉ để FE ẩn nút sai.
 *
 * ⚠️ Spec MỚI (`FOCUS_SESSION_FE (1).md` mục 6.3): Start/Stop **không**
 * đổi trạng thái task/subtask. Mọi thay đổi trạng thái đều do FE gọi
 * `PUT` (thay thế toàn bộ → phải gửi đủ trường).
 *
 * | Đối tượng | Từ              | Sang được bằng tay                          |
 * |-----------|-----------------|---------------------------------------------|
 * | Subtask   | `ToDo`          | `Done`, `Skipped`                           |
 * | Subtask   | `Done`/`Skipped`| `ToDo`                                       |
 * | Task      | `ToDo`/`Scheduled`/`InProgress` | `Done`, `Skipped`             |
 * | Task      | `Done`/`Skipped`| `ToDo` ("Mở lại")                            |
 * | Slot      | `Proposed`      | `Approved`, `Cancelled`                      |
 * | Slot      | `Approved`/`Due`/`Missed` | `Postponed`, `Skipped`, `Cancelled`, `Done` |
 * | Slot      | `Postponed`     | `Approved`, `Skipped`, `Cancelled`, `Done`   |
 * | Slot      | `Done`/`Skipped`/`Cancelled` | (không có — chốt)               |
 */
const TASK_MANUAL_TRANSITIONS: Record<string, string[]> = {
  ToDo: ["Done", "Skipped"],
  Scheduled: ["Done", "Skipped"],
  InProgress: ["Done", "Skipped"],
  Done: ["ToDo"],
  Skipped: ["ToDo"],
};

const SUBTASK_MANUAL_TRANSITIONS: Record<string, string[]> = {
  ToDo: ["Done", "Skipped"],
  Done: ["ToDo"],
  Skipped: ["ToDo"],
};

/** Task này có thể chuyển sang trạng thái `next` không (bằng tay)? */
export function canTransitionTask(
  from: string | null | undefined,
  next: string,
): boolean {
  const allowed = TASK_MANUAL_TRANSITIONS[toTaskStatus(from)] ?? [];
  return allowed.includes(next);
}

/** Subtask này có thể chuyển sang trạng thái `next` không (bằng tay)? */
export function canTransitionSubtask(
  from: string | null | undefined,
  next: string,
): boolean {
  const allowed = SUBTASK_MANUAL_TRANSITIONS[toTaskStatus(from)] ?? [];
  return allowed.includes(next);
}

/* ---------- Trạng thái phiên (sessions) ---------- */

/**
 * Nhãn tiếng Anh cho `state` của phiên (spec mục 6).
 */
export function sessionStateLabel(state: string | null | undefined): string {
  switch (state) {
    case "Running":
      return "Running";
    case "Stopped":
      return "Stopped";
    case "PendingConfirmation":
      return "Awaiting confirmation";
    case "Confirmed":
      return "Confirmed";
    case "Discarded":
      return "Discarded";
    default:
      return "Unknown";
  }
}

/** Tone màu cho badge của trạng thái phiên. */
export function sessionStateTone(
  state: string | null | undefined,
): "running" | "stopped" | "pending" | "confirmed" | "muted" {
  switch (state) {
    case "Running":
      return "running";
    case "Stopped":
      return "stopped";
    case "PendingConfirmation":
      return "pending";
    case "Confirmed":
      return "confirmed";
    default:
      return "muted";
  }
}

/**
 * Phiên này có được tính vào thời gian thực tế không?
 *
 * Spec mục 6: phiên `AutoTimeout` **chưa xác nhận** (`PendingConfirmation`)
 * và `Discarded` **không tính** — và không làm task `InProgress`.
 */
export function isCountedSession(state: string | null | undefined): boolean {
  return state !== "PendingConfirmation" && state !== "Discarded";
}

/* ---------- Lý do dừng ---------- */

/** Nhãn tiếng Anh cho `stopReason`. */
export const STOP_REASON_LABELS: Record<FocusStopReason, string> = {
  Completed: "Completed",
  Interrupted: "Paused / interrupted",
  Blocked: "Blocked",
  Other: "Other reason",
};

/**
 * Lý do dừng **bắt buộc** phải có `note`.
 *
 * ⚠️ Theo spec MỚI (`FOCUS_SESSION_FE (1).md` mục 5.2):
 *   `"note": "Đã gửi file cho khách"` — **`note` tùy chọn**, KHÔNG lý do nào
 *   bắt buộc.
 *
 *   (Bản spec CŨ `FOCUS_START_STOP_REWORK_FE.md` mục 4 bắt buộc `note` cho
 *   `Blocked`/`Other` — BE đã bỏ quy tắc đó. Ta giữ hàm này nhưng danh sách
 *   rỗng để không phá vỡ chỗ gọi, và để sẵn sàng nếu BE đổi lại.)
 */
export const STOP_REASONS_REQUIRING_NOTE: FocusStopReason[] = [];

/** Lý do dừng này có bắt buộc ghi chú không? */
export function stopReasonNeedsNote(reason: FocusStopReason): boolean {
  return STOP_REASONS_REQUIRING_NOTE.includes(reason);
}

/**
 * Mô tả ngắn gợi ý cho từng lý do dừng.
 *
 * ⚠️ Mô tả phải khớp với hành vi MỚI của BE (`FOCUS_SESSION_FE (1).md`
 * mục 5.2):
 *   - `Completed` → slot `Done`. **KHÔNG** đánh dấu task/subtask xong.
 *   - `Interrupted` → slot quay về `Due`.
 *   - `Blocked` → slot quay về `Due` (không phải `Postponed` như bản cũ).
 *   - `Other` → slot quay về `Due`.
 */
export const STOP_REASON_HINTS: Record<FocusStopReason, string> = {
  Completed:
    "Slot moves to Done. You'll be asked whether to mark the task/subtask done.",
  Interrupted: "Slot returns to Due so you can continue.",
  Blocked: "Slot returns to Due so you can continue.",
  Other: "Slot returns to Due so you can continue.",
};

/**
 * Trạng thái slot sau khi Stop với lý do tương ứng — dùng để hiển thị
 * "ảnh hưởng" cho người dùng trong hộp thoại Stop.
 *
 * ⚠️ Spec mục 5.2: "Slot (nếu phiên có gắn slot): `Completed` thì `Done`;
 * các lý do còn lại thì quay về `Due` (để hiện lại nút Start)."
 */
export const STOP_REASON_SLOT_RESULT: Record<FocusStopReason, FocusSlotPhase> = {
  Completed: "Done",
  Interrupted: "Due",
  Blocked: "Due",
  Other: "Due",
};

/** Nhãn tiếng Anh cho trạng thái slot (dùng trong hộp thoại Stop). */
export function slotPhaseShortLabel(phase: FocusSlotPhase): string {
  switch (phase) {
    case "Done":
      return "Completed";
    case "Due":
      return "Due";
    case "Postponed":
      return "Pending";
    default:
      return slotPhaseLabel(phase);
  }
}

/**
 * `checkInRequired = true` (BE trả về khi stop) nghĩa là nên hỏi
 * "bạn thấy thế nào / xong chưa?".
 *
 * Lưu ý từ spec: BE **chưa** có API lưu câu trả lời check-in, nên FE chỉ
 * hiển thị hộp thoại rồi bỏ qua (không gửi đi đâu).
 */
export const CHECK_IN_QUESTIONS = [
  "Is the work done?",
  "How did you feel about the session?",
];

/** Gợi ý câu trả lời nhanh cho hộp thoại check-in. */
export const CHECK_IN_OPTIONS = [
  "Done well",
  "Just okay",
  "Interrupted",
  "Not finished",
];

/* ---------- Body cho POST /api/focus/start ---------- */

/**
 * Body của `POST /api/focus/start`.
 *
 * Theo spec FOCUS_SESSION_FE (1).md mục 7 — mẫu TypeScript gốc:
 *
 * ```ts
 * type FocusStartBody = { taskId: string; scheduleSlotId?: string;
 *                         subTaskId?: string };
 *
 * function buildStartBody(task, opts) {
 *   const body = { taskId: task.id };
 *   if (opts?.slot) body.scheduleSlotId = opts.slot.id;
 *   // slot gắn subtask thì gửi đúng subtask đó; backend không tự lấy
 *   const sub = opts?.slot?.subTaskId ?? opts?.subTaskId;
 *   if (sub) body.subTaskId = sub;
 *   return body;
 * }
 * ```
 *
 * ⚠️ `focusTrackId` đã bị BE **xoá** (bỏ nhạc tập trung) — body chỉ còn
 * `{ taskId, subTaskId?, scheduleSlotId? }`. Spec: `FE_CHANGES.md` mục 5.
 *
 * ⚠️ Điểm dễ sai nhất (spec mục 6.1 + bảng "kết quả đã kiểm tra" #9):
 *   *"Slot gắn subtask nhưng **không gửi** `subTaskId` khi Start → Phiên
 *   **không** có subtask. Backend **không tự lấy** `subTaskId` từ slot."*
 *
 * ⇒ `subTaskId` phải lấy TỪ SLOT, không phải từ task. Với event gộp
 *   nhiều slot của 1 task, `event.subTaskId` là `null` (task aggregate) →
 *   nếu ta gửi theo event thì phiên sẽ mất nhãn subtask. Ta luôn gửi
 *   theo slot.
 */
export interface FocusStartBody {
  taskId: string;
  scheduleSlotId?: string;
  subTaskId?: string;
}

/**
 * Dựng body Start đúng theo spec.
 *
 * @param taskId Task đang làm (bắt buộc).
 * @param slot   Slot gắn vào phiên (nếu có) — nguồn của `subTaskId`.
 * @param subTaskId Subtask được chọn khi làm việc **ngoài lịch**.
 */
export function buildFocusStartBody(
  taskId: string,
  slot?: { id: string; subTaskId?: string | null } | null,
  subTaskId?: string | null,
): FocusStartBody {
  const body: FocusStartBody = { taskId };
  if (slot?.id) body.scheduleSlotId = slot.id;
  // Ưu tiên subtask của slot; backend không tự suy ra.
  const sub = slot?.subTaskId ?? subTaskId;
  if (sub) body.subTaskId = sub;
  return body;
}

/* ---------- Action type của thông báo ---------- */

/**
 * `actionType` chi tiết — chỉ có ở SignalR và Web Push (không có trong hộp
 * thư). Dùng để quyết định toast + hành động kèm theo.
 */
export type FocusActionType =
  | "PRE_START_REMINDER"
  | "START_PROMPT"
  | "NOT_STARTED"
  | "NEAR_END"
  | "OVERRUN"
  | "AUTO_TIMEOUT"
  | "CHECK_IN"
  | "MISSED_SLOT"
  | "Unknown";

/** Chuẩn hoá actionType về dạng đã biết. */
export function toActionType(raw: string | null | undefined): FocusActionType {
  if (!raw) return "Unknown";
  const s = raw.trim();
  const known: FocusActionType[] = [
    "PRE_START_REMINDER",
    "START_PROMPT",
    "NOT_STARTED",
    "NEAR_END",
    "OVERRUN",
    "AUTO_TIMEOUT",
    "CHECK_IN",
    "MISSED_SLOT",
  ];
  return (known as string[]).includes(s) ? (s as FocusActionType) : "Unknown";
}

/** Thông điệp mặc định cho từng actionType — fallback khi BE không kèm text. */
export const ACTION_TYPE_MESSAGES: Record<FocusActionType, string> = {
  PRE_START_REMINDER: "Your slot starts soon.",
  START_PROMPT: "It's time — ready to start?",
  NOT_STARTED: "You haven't started this slot yet.",
  NEAR_END: "You're running out of time.",
  OVERRUN: "You're over the planned time — remember to press Stop.",
  AUTO_TIMEOUT: "The focus session was ended automatically.",
  CHECK_IN: "Is the work done yet?",
  MISSED_SLOT: "You missed this slot.",
  Unknown: "You have a new notification.",
};
