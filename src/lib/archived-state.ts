/**
 * ============================================================
 * Trạng thái Archived — dùng chung cho Project & Group
 * ----------------------------------------------------------
 * Backend lưu trữ (archive) theo hướng "giữ dữ liệu": slot chưa hoàn
 * tất bị huỷ, đối tượng chuyển sang **chỉ đọc** và trả về
 * `Status: Archived`.
 *
 * Spec: `archive_project_group_fe.md`.
 *
 * Module này gom 2 thứ:
 *   1. `isArchivedStatus` — chuẩn hoá status của BE về boolean.
 *   2. `ARCHIVED_*` — hằng số message/tiêu đề dùng chung để UI
 *      hiển thị giống nhau ở mọi màn.
 * ============================================================ */

/**
 * Backend trả `Status: "Archived"` (PascalCase) — nhưng để chắc, ta
 * chuẩn hoá case + bỏ khoảng trắng.
 */
export function isArchivedStatus(status: string | null | undefined): boolean {
  return (status ?? "").trim().toLowerCase() === "archived";
}

/** Chuẩn hoá status của BE về dạng đầy đủ để so sánh. */
export function normalizeArchiveStatus(
  status: string | null | undefined,
): "Active" | "Archived" | string {
  const raw = (status ?? "").trim().toLowerCase();
  if (raw === "archived" || raw === "archive") return "Archived";
  if (raw === "active") return "Active";
  return (status ?? "").trim();
}

/* ============================================================
 * Message dùng chung
 * ============================================================ */

/** Tiêu đề badge "Archived". */
export const ARCHIVED_BADGE_LABEL = "Archived";

/** Thông báo read-only cho Project. */
export const ARCHIVED_PROJECT_NOTICE =
  "This project is archived and read-only.";

/** Thông báo read-only cho Group. */
export const ARCHIVED_GROUP_NOTICE =
  "This group is archived and read-only.";

/** Nội dung hộp thoại xác nhận archive Project. */
export const ARCHIVE_PROJECT_CONFIRM =
  "Archiving this project will cancel unfinished schedules and release your scheduled time. " +
  "Existing tasks, documents and work history will be preserved. " +
  "The project will become read-only. Do you want to continue?";

/** Nội dung hộp thoại xác nhận archive Group. */
export const ARCHIVE_GROUP_CONFIRM =
  "Archiving this group will cancel unfinished group schedules, pending invitations and reschedule requests. " +
  "All group data and work history will be preserved. " +
  "The group will become read-only. Do you want to continue?";

/**
 * Backend từ chối lệnh ghi với message chứa các cụm này.
 *
 * Khi gặp → FE phải tải lại trạng thái đối tượng và chuyển UI sang
 * read-only (không dựa vào cache cũ để cho phép ghi).
 */
export const ARCHIVED_ERROR_HINTS = [
  "archived projects are read-only",
  "archived project is read-only",
  "nhóm đã được lưu trữ",
  "nhom da duoc luu tru",
] as const;

/**
 * Lỗi API này có phải do đối tượng đã archive không?
 *
 * @param message Nội dung lỗi từ BE (`error` hoặc `message`).
 */
export function isArchivedErrorMessage(
  message: string | null | undefined,
): boolean {
  if (!message) return false;
  const text = message.toLowerCase();
  return ARCHIVED_ERROR_HINTS.some((hint) => text.includes(hint));
}
