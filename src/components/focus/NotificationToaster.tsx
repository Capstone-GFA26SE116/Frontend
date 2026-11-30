import { useEffect, useRef } from "react";
import { CenterToasts } from "../Toast";
import { useCenterToast } from "../useCenterToast";
import { ACTION_TYPE_MESSAGES } from "./focus-logic";
import { useNotificationsContext } from "./notifications-context-state";
import "./focus.css";

/**
 * ===========================================================
 * <NotificationToaster> — bắn toast khi nhận thông báo realtime (SignalR).
 * ===========================================================
 *
 * Theo spec, mỗi `actionType` có hành vi khác nhau:
 *
 *   • `START_PROMPT` / `PRE_START_REMINDER` → toast thông thường.
 *   • `NOT_STARTED` / `MISSED_SLOT`         → toast cảnh báo.
 *   • `NEAR_END` / `OVERRUN`                → toast cảnh báo nghiêm trọng.
 *   • `AUTO_TIMEOUT`                       → toast cảnh báo + user cần
 *                                             xác nhận phiên (đã có dialog).
 *   • `CHECK_IN`                           → toast thông thường.
 *
 * Vì `Toast.tsx` chỉ có 3 loại (success/error/info), ta dùng `error` cho
 * các case cảnh báo nghiêm trọng và `info` cho phần còn lại.
 *
 * ⚠️ Component này đọc state từ `NotificationsProvider` (thay vì tự gọi hook)
 * để chỉ có MỘT SignalR connection cho cả app — gọi `useNotifications` ở 2
 * nơi sẽ mở 2 hub connection và nhận trùng thông báo.
 */

/** Loại toast nên dùng cho 1 actionType. */
function toastKindFor(actionType: string): "success" | "error" | "info" {
  switch (actionType) {
    case "NOT_STARTED":
    case "MISSED_SLOT":
    case "NEAR_END":
    case "OVERRUN":
    case "AUTO_TIMEOUT":
      return "error";
    default:
      return "info";
  }
}

/**
 * Thông báo của NHÓM (mục 10 của cập nhật BE) — `type` gốc từ server.
 *
 * `GroupStatusChanged` = việc được giao lại / người làm rời nhóm →
 * slot chưa bắt đầu bị huỷ → người dùng CẦN BIẾT để kiểm tra lại lịch.
 */
const GROUP_TITLES: Record<string, string> = {
  GroupInvited: "You were invited to a group",
  GroupAssigned: "A group task was assigned to you",
  GroupStatusChanged: "Your group schedule changed",
  GroupMention: "You were mentioned in a group",
  GroupChangeRequested: "A schedule change was requested",
  GroupChangeDecided: "A schedule change was decided",
};

/** Tiêu đề toast theo actionType. */
function titleFor(actionType: string): string {
  switch (actionType) {
    case "PRE_START_REMINDER":
      return "Starting soon";
    case "START_PROMPT":
      return "Time to work";
    case "NOT_STARTED":
      return "You haven't started";
    case "NEAR_END":
      return "Almost out of time";
    case "OVERRUN":
      return "You're over time";
    case "AUTO_TIMEOUT":
      return "The session was ended automatically";
    case "CHECK_IN":
      return "Quick check-in";
    case "MISSED_SLOT":
      return "You missed this slot";
    default:
      return "New notification";
  }
}

export function NotificationToaster() {
  const [toasts, toast] = useCenterToast();
  const notif = useNotificationsContext();
  /** Id tín hiệu đã xử lý — tránh bắn toast trùng khi re-render. */
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    const signal = notif.lastSignal;
    if (!signal) return;
    // Mỗi tín hiệu chỉ bắn 1 lần.
    const key =
      signal.notificationId || `${signal.actionType}-${signal.message}`;
    if (handledRef.current === key) return;
    handledRef.current = key;

    /*
     * Thông báo nhóm: `type` gốc không nằm trong nhóm actionType của nhánh
     * cá nhân → dùng tiêu đề riêng cho từng loại (mục 10 của cập nhật BE).
     */
    const groupTitle = GROUP_TITLES[signal.rawType?.trim() ?? ""];

    toast.show(
      toastKindFor(signal.actionType),
      groupTitle ?? titleFor(signal.actionType),
      signal.message || ACTION_TYPE_MESSAGES[signal.actionType],
    );
  }, [notif.lastSignal, toast]);

  return <CenterToasts toasts={toasts} onDismiss={toast.dismiss} />;
}
