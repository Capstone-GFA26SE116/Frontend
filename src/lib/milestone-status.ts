/**
 * ===========================================================
 * Mô tả trạng thái milestone — dùng chung cho MỌI màn hình
 * ===========================================================
 *
 * Vì sao cần file này:
 *   Trạng thái milestone có 5 giá trị ("Planned", "InProgress",
 *   "Delivered", "InRevision", "Approved") nhưng tên tiếng Anh KHÔNG
 *   tự giải thích — user mới không biết "InRevision" nghĩa là gì.
 *
 *   → Ta gom nhãn + mô tả tiếng Anh vào MỘT chỗ để:
 *     1. Mọi dropdown status (Milestones / Planning / Project Detail /
 *        Group Detail) hiện cùng một nhãn.
 *     2. Chỗ nào cũng lấy được câu giải thích để hiện tooltip.
 *
 * Nội dung mô tả viết theo góc nhìn của người dùng (không phải của hệ
 * thống): "đã bàn giao cho khách chưa", "khách chưa duyệt"…
 */

export interface MilestoneStatusMeta {
  /** Giá trị gửi lên BE. */
  value: string;
  /** Nhãn hiển thị. */
  label: string;
  /** Giải thích ngắn, 1 câu, tiếng Anh. */
  description: string;
}

/**
 * 5 trạng thái milestone, đúng thứ tự hiển thị trong dropdown.
 *
 * ⚠️ `value` phải khớp chính xác với enum BE (`MilestoneStatus`).
 */
export const MILESTONE_STATUS_META: readonly MilestoneStatusMeta[] = [
  {
    value: "Planned",
    label: "Planned",
    description:
      "Chưa bắt đầu — giai đoạn này mới chỉ nằm trên kế hoạch, chưa làm gì.",
  },
  {
    value: "InProgress",
    label: "In Progress",
    description:
      "Đội của bạn đang thực hiện giai đoạn này ngay lúc này.",
  },
  {
    value: "Delivered",
    label: "Delivered",
    description:
      "Đã bàn giao cho khách hàng — họ đã nhận được kết quả nhưng chưa nghiệm thu.",
  },
  {
    value: "InRevision",
    label: "In Revision",
    description:
      "Khách hàng yêu cầu chỉnh sửa — bạn đang làm lại phần họ đã nêu.",
  },
  {
    value: "Approved",
    label: "Approved",
    description:
      "Khách hàng đã chấp nhận kết quả. Giai đoạn này hoàn thành chính thức.",
  },
];

/** Danh sách status hợp lệ (để render `<option>`). */
export const MILESTONE_STATUS_VALUES: readonly string[] =
  MILESTONE_STATUS_META.map((s) => s.value);

/** Map nhanh `value` → metadata. */
const META_BY_VALUE = new Map(
  MILESTONE_STATUS_META.map((s) => [s.value.toLowerCase(), s]),
);

/**
 * Tìm metadata theo giá trị status (không phân biệt hoa/thường).
 *
 * Trả `null` nếu BE trả về status lạ (VD status cũ) → UI fallback về
 * label gốc, không làm vỡ trang.
 */
export function getMilestoneStatusMeta(
  status: string | null | undefined,
): MilestoneStatusMeta | null {
  if (!status) return null;
  return META_BY_VALUE.get(status.trim().toLowerCase()) ?? null;
}

/** Nhãn đẹp của status (fallback về chính chuỗi gốc nếu không biết). */
export function milestoneStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return getMilestoneStatusMeta(status)?.label ?? status;
}

/** Mô tả của status (fallback về chuỗi rỗng nếu không biết). */
export function milestoneStatusDescription(
  status: string | null | undefined,
): string {
  if (!status) return "";
  return getMilestoneStatusMeta(status)?.description ?? "";
}
