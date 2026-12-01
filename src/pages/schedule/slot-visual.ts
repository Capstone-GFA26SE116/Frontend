/**
 * ===========================================================
 * Lớp hiển thị của SLOT trên lịch (/schedule)
 * ===========================================================
 *
 * ⚠️ FILE NÀY CHỈ PHỤC VỤ HIỂN THỊ — KHÔNG ĐỔNG BẤT KỲ LOGIC NÀO.
 *
 * Mục đích: gom "màu / badge / kiểu viền" của từng trạng thái slot về
 * MỘT chỗ để:
 *   1. Card timeline, chip tuần/tháng, popover ô lịch, Gantt dùng chung
 *      một bảng màu → không bị lệch nhau.
 *   2. Dễ bảo trì: đổi màu ở 1 file, không phải rà 4 file CSS.
 *
 * NGUYÊN TẮC GIỮ NGUYÊN:
 *   • `toSlotPhase()` và `slotStatusDisplayLabel()` được TÁI SỬ DỤNG, không
 *     viết lại → không thay đổi hành vi Start/Stop/đổi trạng thái.
 *   • Không có mảng nào trong file này được dùng để quyết định hành động.
 *   • Trạng thái "sắp tới" KHÔNG phải status của BE — nó chỉ là lớp overlay
 *     theo thời gian (slot còn hơn 24h nữa mới bắt đầu).
 */

import { toSlotPhase, type FocusSlotPhase } from "../../components/focus/focus-logic";
import { slotStatusDisplayLabel } from "../../components/schedule/slot-status-rules";

/**
 * Khoá hiển thị của 1 slot.
 *
 * - `approved`  : đã duyệt, chưa tới giờ, chưa làm.
 * - `due`       : đã tới giờ, chưa làm.
 * - `running`   : đang có phiên làm việc chạy (InProgress / Overrun).
 * - `done`      : đã xong.
 * - `missed`    : trễ (hết giờ chưa làm).
 * - `cancelled` : bị hủy.
 * - `skipped`   : bỏ qua.
 * - `proposed`  : chờ duyệt (AI đề xuất).
 * - `postponed` : đã dời.
 * - `unknown`   : status lạ / không rõ.
 */
export type SlotVisualKey =
  | "approved"
  | "due"
  | "running"
  | "done"
  | "missed"
  | "cancelled"
  | "skipped"
  | "proposed"
  | "postponed"
  | "unknown";

/**
 * Lớp overlay theo THỜI GIAN (không phải status).
 *
 * - `soon`   : sắp tới — còn ≤ 24h nữa bắt đầu, chưa làm.
 * - `live`   : đang diễn ra.
 * - `overdue`: đã qua giờ nhưng chưa đánh dấu xong/trễ (BE chưa kịp set).
 */
export type SlotTimeFlag = "soon" | "live" | "overdue" | null;

export interface SlotVisual {
  /** Khoá để gắn vào `data-slot` của DOM. */
  key: SlotVisualKey;
  /** Nhãn tiếng Anh đẹp để hiện trên badge. */
  label: string;
  /** Lớp overlay thời gian → gắn vào `data-flag`. */
  flag: SlotTimeFlag;
  /** Icon Material Symbols (rỗng = không dùng icon). */
  icon: string;
}

const PHASE_TO_KEY: Record<FocusSlotPhase, SlotVisualKey> = {
  Proposed: "proposed",
  Approved: "approved",
  Due: "due",
  InProgress: "running",
  Overrun: "running",
  Done: "done",
  Missed: "missed",
  Skipped: "skipped",
  Cancelled: "cancelled",
  Postponed: "postponed",
  Unknown: "unknown",
};

const KEY_ICON: Record<SlotVisualKey, string> = {
  approved: "check_circle",
  due: "play_circle",
  running: "bolt",
  done: "task_alt",
  missed: "error",
  cancelled: "block",
  skipped: "skip_next",
  proposed: "help",
  postponed: "update",
  unknown: "circle",
};

/** Số giờ tới khi slot bắt đầu (dương = tương lai). */
const SOON_WINDOW_HOURS = 24;

/**
 * Tính lớp hiển thị của 1 slot.
 *
 * @param status Status của SLOT (ưu tiên `slotStatus`, fallback `status`).
 * @param start  Giờ bắt đầu của slot (dùng cho lớp "sắp tới" / "quá hạn").
 * @param now    Thời điểm hiện tại (mặc định `new Date()`).
 */
export function slotVisual(
  status: string | null | undefined,
  start?: Date | null,
  now: Date = new Date(),
): SlotVisual {
  const phase = toSlotPhase(status);
  const key = PHASE_TO_KEY[phase];
  /*
   * ⚠️ `slotStatusDisplayLabel("Proposed")` trả về "Waiting for approval" —
   * nhãn đó đúng cho luồng duyệt đề xuất AI, nhưng rất lúng túng khi hiện
   * trên lịch (user tự tạo slot, không có "đề xuất" nào để duyệt).
   * Ta dùng nhãn rõ ràng hơn cho lớp hiển thị trên lịch.
   */
  const label =
    phase === "Proposed" ? "Pending approval" : slotStatusDisplayLabel(status);

  let flag: SlotTimeFlag = null;

  if (key === "running") {
    flag = "live";
  } else if (start && !Number.isNaN(start.getTime())) {
    const hours = (start.getTime() - now.getTime()) / 3_600_000;
    if (hours > 0 && hours <= SOON_WINDOW_HOURS) {
      // Sắp tới: chỉ áp cho slot CHƯA làm (đã duyệt / đã tới giờ).
      if (key === "approved" || key === "due") flag = "soon";
    } else if (hours <= 0 && (key === "approved" || key === "due")) {
      // Đã qua giờ mà chưa xong → coi như trễ (hiển thị).
      flag = "overdue";
    }
  }

  return { key, label, flag, icon: KEY_ICON[key] };
}

/**
 * Lấy status của SLOT từ event.
 *
 * ⚠️ Với event GỘP nhiều slot của 1 task, `status` là status của TASK →
 * không dùng để tô màu. `slotStatus` mới là status của slot gốc.
 *
 * ⚠️ Event KHÔNG phải slot (task deadline, task fixed time, subtask, Google
 * event, milestone) → `status` là status của TASK/SUBTASK (`ToDo`, `Done`,
 * `InProgress`...) — KHÔNG phải status của slot. Ta chỉ giữ lại vài trạng
 * thái có nghĩa tương đương, còn lại bỏ trống để không hiện nhầm badge
 * (ví dụ task `ToDo` không được hiện "Waiting for approval").
 *
 * ⚠️ Với event GỘP, `slotStatus` chỉ là status của slot ĐẦU TIÊN — nên
 * hàm này KHÔNG phản ánh đủ các slot con. Dùng `slotStatusOfChild()` khi
 * cần status của từng slot con.
 */
export function slotStatusOf(ev: {
  source?: string | null;
  status?: string | null;
  slotStatus?: string | null;
}): string {
  // Có `slotStatus` → chắc chắn là event gộp slot → dùng luôn.
  if (ev.slotStatus) return ev.slotStatus;

  // Event nguồn "slot" mà không có `slotStatus` → `status` là của slot.
  if ((ev.source ?? "").toLowerCase() === "slot") return ev.status ?? "";

  // Còn lại: `status` là của task/subtask → chỉ map các trạng thái tương
  // đương, bỏ qua `ToDo` / `Scheduled` / `Pending` (không phải slot status).
  const s = (ev.status ?? "").trim().toLowerCase();
  if (s === "done" || s === "completed") return "Done";
  if (s === "skipped") return "Skipped";
  if (s === "cancelled") return "Cancelled";
  if (s === "inprogress" || s === "in_progress" || s === "in progress") {
    return "InProgress";
  }
  return "";
}

/**
 * Status của 1 SLOT CON bên trong event gộp.
 *
 * ⚠️ `slotStatusOf()` ưu tiên `ev.slotStatus` — với event gộp, đó là slot
 * ĐẦU TIÊN. Khi cần status của từng slot con (lọc theo trạng thái, tô màu
 * badge) thì phải dùng hàm này: nó BỎ QUA `slotStatus` của event gộp và
 * lấy `status` của chính slot con đó.
 *
 * @param child Event con trong `aggregatedEvents`.
 */
export function slotStatusOfChild(child: {
  source?: string | null;
  status?: string | null;
  slotStatus?: string | null;
}): string {
  // Slot con có `slotStatus` riêng → dùng luôn.
  if (child.slotStatus) return child.slotStatus;
  // Event con nguồn "slot" → `status` là của slot.
  if ((child.source ?? "").toLowerCase() === "slot") return child.status ?? "";
  // Còn lại → map như task/subtask (giống `slotStatusOf`).
  const s = (child.status ?? "").trim().toLowerCase();
  if (s === "done" || s === "completed") return "Done";
  if (s === "skipped") return "Skipped";
  if (s === "cancelled") return "Cancelled";
  if (s === "inprogress" || s === "in_progress" || s === "in progress") {
    return "InProgress";
  }
  return "";
}

/**
 * Nhãn tiếng Anh ngắn cho legend (trang `/schedule` dùng tiếng Anh).
 */
export const SLOT_VISUAL_LABELS: Record<SlotVisualKey, string> = {
  approved: "Approved",
  due: "Ready",
  running: "In progress",
  done: "Completed",
  missed: "Missed",
  cancelled: "Cancelled",
  skipped: "Skipped",
  proposed: "Pending approval",
  postponed: "Moved",
  unknown: "Unknown",
};

/** Thứ tự hiển thị trong legend. */
export const SLOT_VISUAL_ORDER: SlotVisualKey[] = [
  "approved",
  "due",
  "running",
  "done",
  "missed",
  "cancelled",
  "skipped",
];

/**
 * Thứ tự hiển thị trong thanh lọc trạng thái (compact, cuộn ngang).
 *
 * Gồm cả `proposed` + `postponed` vì 2 trạng thái này có thật trong DB và
 * user cần lọc được chúng (khác với legend chỉ giải thích màu chính).
 */
export const SLOT_FILTER_ORDER: SlotVisualKey[] = [
  ...SLOT_VISUAL_ORDER,
  "proposed",
  "postponed",
];
