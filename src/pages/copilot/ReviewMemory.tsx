import { Link } from "react-router-dom";
import { labels, limit, periods, tally } from "./review-memory";
import type { useReviewMemory } from "./useReviewMemory";

export function ReviewMemory({ memory, busy }: {
  memory: ReturnType<typeof useReviewMemory>; busy: boolean;
}) {
  const { state, problem, saving, reload, change, legacy } = memory;
  const disabled = busy || saving;
  const votes = state?.enabled ? state.votes : null;
  return <details className="ws-memory">
    <summary>Ghi nhớ giờ dời lịch · {problem ? "Cần kiểm tra" : !state ? "Đang tải…" :
      votes ? votes.length + " phản hồi" : "Đang tắt"}</summary>
    {state && <>
      <p>Đồng bộ {limit} phản hồi gần nhất trên các trình duyệt dùng chung tài khoản. Chỉ lưu buổi và lựa chọn của bạn. Trợ lý dùng thông tin này khi tìm giờ khác trong cùng ngày.</p>
      {votes && <>
        <div className="ws-periods">{periods.map(period => {
          const {yes, no, status} = tally(votes, period);
          return <div key={period}><b>Buổi {labels[period]} · {status}</b>
            <small>{yes} lần nhận · {no} lần tránh</small></div>;
        })}</div>
        <p>Chênh lệch từ 2 lần mới ảnh hưởng đến đề xuất. Mỗi lần xác nhận chỉ tính một lần cho mỗi buổi. Giữ lịch cũ không tự tính là tránh.</p>
        <Link to="/work-profile">Xem Work Profile ↗</Link>
      </>}
      {!votes && !!legacy?.length && <p>Bạn có {legacy.length} phản hồi cũ trên trình duyệt này. Chọn đồng bộ để chuyển chúng vào tài khoản.</p>}
      <div className="ws-options">
        {!votes && <button type="button" disabled={disabled} onClick={() => void change("enable", legacy ?? [])}>
          {legacy?.length ? "Đồng bộ " + legacy.length + " phản hồi" : "Bật ghi nhớ cho tài khoản"}
        </button>}
        {(votes || legacy) && <button type="button" disabled={disabled} onClick={() => void change("disable")}>
          Tắt và xóa phản hồi
        </button>}
      </div>
    </>}
    {problem && <p role="alert">{problem === "conflict" ? "Phản hồi đã thay đổi trên thiết bị khác. Hãy tải lại trước khi tiếp tục."
      : problem === "write" ? "Chưa xác minh được phản hồi vừa gửi. Tải lại để kiểm tra."
      : problem === "cleanup" ? "Đã cập nhật tài khoản nhưng chưa xóa được bản cũ trên trình duyệt."
      : "Chưa tải được phản hồi. Bạn vẫn có thể xem lịch."}
      {" "}<button type="button" disabled={disabled} onClick={() => void reload()}>Tải lại</button></p>}
  </details>;
}
