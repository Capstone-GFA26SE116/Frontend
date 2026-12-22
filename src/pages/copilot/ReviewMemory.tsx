import { labels, limit, periods, tally, type Vote } from "./review-memory";

export function ReviewMemory({ votes, busy, failed, change }: {
  votes: Vote[] | null; busy: boolean; failed: boolean; change: (votes: Vote[] | null) => void;
}) {
  return <details className="ws-memory">
    <summary>Ghi nhớ giờ dời lịch · {votes ? votes.length + " phản hồi" : "Đang tắt"}</summary>
    <p>Chỉ lưu {limit} phản hồi gần nhất theo tài khoản trên trình duyệt này. Khi rà soát lịch, trợ lý dùng buổi bạn đã nhận hoặc đánh dấu không phù hợp để tìm giờ khác trong cùng ngày.</p>
    {votes && <>
      <div className="ws-periods">{periods.map(period => {
        const {yes, no, status} = tally(votes, period);
        return <div key={period}><b>Buổi {labels[period]} · {status}</b>
          <small>{yes} lần nhận · {no} lần tránh</small></div>;
      })}</div>
      <p>Chênh lệch từ 2 lần mới ảnh hưởng đến đề xuất. Mỗi lần xác nhận chỉ tính một lần cho mỗi buổi. Chọn giữ lịch cũ sẽ không tự tính là tránh.</p>
    </>}
    <button type="button" disabled={busy} onClick={() => change(votes ? null : [])}>
      {votes ? "Tắt và xóa phản hồi" : "Bật ghi nhớ trên trình duyệt này"}
    </button>
    {failed && <p role="alert">Trình duyệt không cho cập nhật bộ nhớ. Cài đặt trước đó vẫn được giữ.</p>}
  </details>;
}
