import type { Change, Period } from "./review-logic";

export interface Workload {
  window: { start: string; end: string };
  absence: { start: string; end: string } | null;
  affected: string[];
  free_minutes: number;
  committed_minutes: number;
  extra_minutes: number;
  adjusted_minutes: number;
  factor: number;
  samples: number;
  balance_minutes: number;
  risk_count: number;
  unknown_count: number;
  calendar_connected: boolean;
  priorities: {
    project: string; title: string; deadline: string; minutes: number;
    booked_minutes: number; available_before_deadline: number;
    group: boolean; at_risk: boolean; k: number | null;
  }[];
}

export interface Answer {
  review?: import("./review-logic").Review;
  kind: string;
  reply: string;
  options: { id: string; title: string }[];
  suggestions: string[];
  workload?: Workload;
}

export interface Exchange {
  request: string;
  question: string;
  answer: Answer;
}

export function historyForChat(turns: Exchange[]) {
  const lines = turns.slice(-3).flatMap(({ question, answer }) => [
    { role: "user", text: question },
    { role: "assistant", text: answer.reply },
  ]);
  while (lines.reduce((n, line) => n + line.text.length, 0) > 2000) lines.splice(0, 2);
  return lines;
}

export function duration(value: number) {
  const minutes = Math.abs(value);
  const hours = Math.floor(minutes / 60);
  return [hours && hours + " giờ", (!hours || minutes % 60) && minutes % 60 + " phút"]
    .filter(Boolean).join(" ");
}

// Keep the profile's wall clock even when the browser is in another time zone.
export function localTime(iso: string) {
  return iso.slice(8, 10) + "/" + iso.slice(5, 7) + " · " + iso.slice(11, 16);
}

export function interval(period: Period) {
  return localTime(period.start) + " – " + (period.start.slice(0, 10) === period.end.slice(0, 10)
    ? period.end.slice(11, 16) : localTime(period.end));
}

function spanLength(period: Period) {
  const seconds = (Date.parse(period.end) - Date.parse(period.start)) / 1000;
  const remainder = seconds % 60;
  return remainder ? Math.floor(seconds / 60) + " phút " + remainder + " giây" : duration(seconds / 60);
}

export function placementReasons(change: Change, windowEnd: string): string[] {
  const { item, evidence, proposed, without_feedback } = change;
  if (!evidence) return []; // Older API versions don't provide the search trace.
  const { search_after, buffer_minutes, longest_short_gap: short, selected_gap: gap } = evidence;
  const reasons = ["Cần " + spanLength(item.current) + " liên tục, bằng thời lượng trên lịch cũ."];
  if (item.deadline && Date.parse(item.deadline) <= Date.parse(search_after)) {
    reasons.push("Chỉ có thể dời từ " + localTime(search_after) + ", khi đã đến hoặc quá hạn.");
    return reasons;
  }
  if (buffer_minutes) {
    reasons.push("Đã chừa " + duration(buffer_minutes) + " trước và sau các lịch bận.");
  }
  if (short) {
    const scope = proposed ? "Trước giờ phù hợp đầu tiên" : "Trong thời gian có thể dời";
    reasons.push(scope + ", khoảng trống dài nhất chỉ có " + spanLength(short) + " (" + interval(short) + ").");
  }
  if (proposed && gap) {
    if (without_feedback && evidence.original_score != null && evidence.selected_score != null) {
      const rank = (score: number) => score >= 2 ? "ưu tiên" : score <= -2 ? "hạn chế" : "trung lập";
      reasons.push("Theo phản hồi lúc đề xuất, " + without_feedback.start.slice(11, 16) +
        " thuộc buổi " + rank(evidence.original_score) + ", còn " + proposed.start.slice(11, 16) +
        " thuộc buổi " + rank(evidence.selected_score) + ".");
    }
    reasons.push(without_feedback
      ? "Khung " + interval(gap) + " đủ dài và phù hợp hơn với phản hồi của bạn trong cùng ngày."
      : "Khung " + interval(gap) + " là khoảng trống đầu tiên đủ dài sau khi xét giờ làm, giờ nghỉ và lịch bận.");
  } else if (!proposed && !short) {
    const limit = item.deadline && Date.parse(item.deadline) <= Date.parse(windowEnd)
      ? "hạn " + localTime(item.deadline) : "cuối khoảng tìm kiếm " + localTime(windowEnd);
    reasons.push("Không còn khoảng trống phù hợp từ " + localTime(search_after) + " đến " + limit + ".");
  }
  return reasons;
}

export function assistantFailure(status?: number, timedOut = false) {
  if (timedOut) return "Đợi phản hồi quá lâu. Bạn có thể thử lại.";
  switch (status) {
    case 401: return "Không xác thực được phiên. Vui lòng đăng nhập lại.";
    case 403: return "Gói hiện tại chưa hỗ trợ trợ lý cá nhân.";
    case 409: return "Tài khoản chưa có gói đang hoạt động. Hãy kiểm tra gói của bạn.";
    case 422: return "Câu hỏi chưa hợp lệ. Hãy kiểm tra nội dung và gửi lại.";
    case 429: return "Đã chạm giới hạn lượt hỏi. Vui lòng thử lại sau.";
    case 502: case 503: case 504: return "Dịch vụ trợ lý tạm thời không phản hồi. Vui lòng thử lại sau.";
    default: return "Chưa nhận được phản hồi. Kiểm tra kết nối rồi thử lại.";
  }
}

export function validAnswer(answer: Answer | null | undefined): answer is Answer {
  if (!answer || typeof answer.reply !== "string" || !answer.reply.trim() || !Array.isArray(answer.options) ||
      !answer.options.every(o => typeof o?.title === "string" && typeof o.id === "string") ||
      !Array.isArray(answer.suggestions) || !answer.suggestions.every(s => typeof s === "string")) return false;
  const { review, workload } = answer;
  const period = (p: Period) => typeof p?.start === "string" && typeof p.end === "string" &&
    Date.parse(p.start) < Date.parse(p.end);
  const strings = (values: unknown) => Array.isArray(values) && values.every(v => typeof v === "string");
  if (workload && (!period(workload.window) || (workload.absence && !period(workload.absence)) ||
      !strings(workload.affected) || !Array.isArray(workload.priorities) ||
      !workload.priorities.every(p => typeof p?.deadline === "string" && Number.isFinite(Date.parse(p.deadline)) &&
        typeof p.title === "string" && typeof p.project === "string"))) return false;
  if (!review) return true;
  return typeof review.window_end === "string" && Number.isFinite(Date.parse(review.window_end)) &&
    strings(review.protected) && (!review.absence || period(review.absence)) &&
    Array.isArray(review.changes) && review.changes.every(c =>
      typeof c?.item?.slot_id === "string" && typeof c.item.title === "string" &&
      period(c.item.current) && (!c.proposed || period(c.proposed)) &&
      (!c.without_feedback || period(c.without_feedback)) &&
      (!c.item.deadline || typeof c.item.deadline === "string") &&
      (!c.evidence || (typeof c.evidence.search_after === "string" &&
        (!c.evidence.selected_gap || period(c.evidence.selected_gap)) &&
        (!c.evidence.longest_short_gap || period(c.evidence.longest_short_gap)))));
}
