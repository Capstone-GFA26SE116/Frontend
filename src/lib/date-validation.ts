/**
 * Helper validate ngày/giờ cho các form tạo & sửa (Project, Milestone, Task).
 *
 * Mục tiêu: mọi mốc thời gian user nhập phải nằm ở **tương lai** (>= hiện tại),
 * và các cặp mốc phải có thứ tự hợp lý (deadline >= start, end >= start...).
 *
 * Vì sao cần:
 * - BE có thể chấp nhận ngày quá khứ → user nhập nhầm → lịch hiển thị sai.
 * - Lỗi "quá khứ" chỉ lộ ra sau khi bấm Submit → trải nghiệm tệ.
 *
 * Cách dùng:
 *   const err = validateNotPast("Deadline", deadline);
 *   if (err) { setError(err); return; }
 */

/** Ngày hôm nay theo giờ địa phương, dạng `YYYY-MM-DD` (dùng cho `<input type="date">`). */
export function todayDateInputValue(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Mốc thời gian tối thiểu cho `<input type="datetime-local">` —
 * làm tròn xuống phút hiện tại (`YYYY-MM-DDTHH:mm`).
 */
export function nowDateTimeInputValue(now: Date = new Date()): string {
  const d = new Date(now);
  d.setSeconds(0, 0);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

/**
 * Kiểm tra 1 chuỗi ngày (`YYYY-MM-DD`) hoặc ngày-giờ có nằm trong tương lai không.
 *
 * - Chuỗi rỗng → `null` (không có giá trị → không validate, để form khác báo).
 * - Chuỗi không parse được → `null` (để trình duyệt/HTML5 `type=date` chặn trước).
 * - Ngày trong quá khứ → message lỗi (tiếng Anh, khớp phong cách UI hiện tại).
 */
export function validateNotPast(
  label: string,
  value: string | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!value) return null;

  /*
   * Với `<input type="date">` giá trị là `YYYY-MM-DD` → parse theo giờ địa
   * phương và so sánh với **đầu ngày hôm nay** (không phải now chính xác),
   * nếu không thì deadline = hôm nay sẽ bị coi là quá khứ.
   *
   * ⚠️ `new Date("2026-12-01")` được JS parse theo **UTC** → ở múi giờ UTC+7
   * thành 07:00 ngày 01/12, còn ở UTC-5 thành 19:00 ngày 31/11 → lệch 1 ngày.
   * Vì vậy ta parse thủ công theo giờ địa phương.
   */
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (isDateOnly) {
    const [y, m, day] = value.split("-").map((n) => parseInt(n, 10));
    const d = new Date(y, m - 1, day);
    if (Number.isNaN(d.getTime())) return null;
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    if (d.getTime() < startOfToday.getTime()) {
      return `${label} cannot be in the past.`;
    }
    return null;
  }

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  if (d.getTime() < now.getTime()) {
    return `${label} cannot be in the past.`;
  }
  return null;
}

/**
 * Kiểm tra 1 mốc không được vượt quá 1 mốc trần (ví dụ hạn chót milestone
 * không được sau deadline của project).
 *
 * - Giá trị rỗng → `null` (không có giá trị → không validate).
 * - Mốc trần rỗng → `null` (project không có deadline → không giới hạn).
 * - Vượt quá mốc trần → message lỗi.
 *
 * @param label      Tên hiển thị của giá trị đang kiểm tra (vd "Due date").
 * @param value      Giá trị cần kiểm tra.
 * @param maxLabel   Tên hiển thị của mốc trần (vd "project deadline").
 * @param maxValue   Mốc trần.
 */
export function validateNotAfter(
  label: string,
  value: string | null | undefined,
  maxLabel: string,
  maxValue: string | null | undefined,
): string | null {
  if (!value || !maxValue) return null;

  const v = toCalendarDay(value);
  const m = toCalendarDay(maxValue);
  if (!v || !m) return null;

  // So sánh theo NGÀY (YYYY-MM-DD) → không lệch do timezone.
  if (v > m) {
    return `${label} cannot be later than the ${maxLabel}.`;
  }
  return null;
}

/**
 * Rút ra chuỗi ngày `YYYY-MM-DD` của 1 giá trị ngày/ngày-giờ.
 *
 * - `YYYY-MM-DD` → giữ nguyên.
 * - ISO đầy đủ (`2026-12-20T00:00:00Z`) → lấy phần ngày đầu tiên.
 *
 * ⚠️ Quy ước này khớp với `toDateInput` dùng ở các form date input
 * (`value.slice(0, 10)`) → so sánh luôn nhất quán với giá trị user thấy.
 */
function toCalendarDay(value: string): string | null {
  const s = value.trim();
  if (!s) return null;
  const day = s.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/**
 * Kiểm tra thứ tự 2 mốc: `end` phải >= `start`.
 *
 * @param allowEqual Cho phép `end === start` (mặc định `true` — deadline
 *                   thường được phép trùng ngày với start).
 */
export function validateOrder(
  endLabel: string,
  end: string | null | undefined,
  startLabel: string,
  start: string | null | undefined,
  allowEqual = true,
): string | null {
  if (!end || !start) return null;
  const e = parseLocal(end);
  const s = parseLocal(start);
  if (e === null || s === null) return null;
  if (allowEqual ? e < s : e <= s) {
    return allowEqual
      ? `${endLabel} must be on or after ${startLabel}.`
      : `${endLabel} must be after ${startLabel}.`;
  }
  return null;
}

/**
 * Parse ngày/ngày-giờ về timestamp theo **giờ địa phương**.
 *
 * - `YYYY-MM-DD` → parse thủ công (tránh JS parse theo UTC → lệch ngày).
 * - Còn lại (`YYYY-MM-DDTHH:mm`, ISO đầy đủ) → `new Date()` bình thường.
 *
 * @returns timestamp, hoặc `null` nếu không parse được.
 */
function parseLocal(value: string): number | null {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (dateOnly) {
    const [y, m, day] = value.split("-").map((n) => parseInt(n, 10));
    const d = new Date(y, m - 1, day);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/**
 * Gộp nhiều lỗi validate → trả về lỗi đầu tiên (hoặc `null`).
 */
export function firstError(...errors: Array<string | null>): string | null {
  for (const e of errors) {
    if (e) return e;
  }
  return null;
}
