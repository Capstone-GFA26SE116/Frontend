/**
 * Helper validate số phút ước lượng (`estimatedMinutes`) cho các form
 * tạo / sửa Task & Subtask (cá nhân và nhóm).
 *
 * Quy ước: 1 việc tối thiểu **10 phút**. Task 1 phút là việc gì không có
 * thật trong thực tế — và khối lịch 1 phút cũng vỡ layout lịch.
 *
 * ⚠️ Không đặt trần (max) — việc dài vẫn hợp lệ, BE cũng cho phép tới
 * `PROJECT_MANUAL_MAX_MINUTES` (960).
 *
 * Vì sao cần validate ở FE:
 * - Backend có thể chấp nhận giá trị quá nhỏ → user nhập nhầm 1 → lịch hiển thị
 *   khối 1 phút không bấm được.
 * - Số phút là đầu vào cho thuật toán chia khung giờ → giá trị sai làm AI
 *   xếp lịch sai.
 */

/** Số phút tối thiểu cho 1 task / subtask. */
export const MIN_ESTIMATED_MINUTES = 10;

/**
 * Kiểm tra số phút ước lượng.
 *
 * - Rỗng / `0` → `null` (chưa ước lượng → hợp lệ, để trống vẫn dùng được).
 * - Không phải số → message lỗi.
 * - < 10 phút → message lỗi.
 * - >= 10 phút → `null` (hợp lệ).
 *
 * @param label Tên hiển thị của field, dùng trong message (vd "Est. minutes").
 */
export function validateEstimatedMinutes(
  label: string,
  value: string | number | null | undefined,
): string | null {
  if (value === null || value === undefined || value === "") return null;

  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) {
    return `${label} must be a number.`;
  }
  if (!Number.isInteger(n)) {
    return `${label} must be a whole number of minutes.`;
  }
  // 0 = chưa ước lượng → vẫn hợp lệ (giữ nguyên hành vi cũ khi để trống).
  if (n === 0) return null;
  if (n < MIN_ESTIMATED_MINUTES) {
    return `${label} must be at least ${MIN_ESTIMATED_MINUTES} minutes.`;
  }
  return null;
}
