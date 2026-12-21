import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { aiFetch } from "../../lib/api-client";
import { duration, historyForChat, localTime, type Answer, type Exchange, type Workload } from "./workspace-logic";
import "./workspace.css";

const examples = [
  ["calendar_view_week", "Tuần này tôi có bị quá tải không?"],
  ["flag", "Tôi nên ưu tiên dự án nào?"],
  ["more_time", "Nếu nhận thêm 20 giờ lập trình tuần sau thì sao?"],
  ["event_busy", "Nếu nghỉ sáng thứ Tư tuần sau thì việc nào bị ảnh hưởng?"],
];

function Breakdown({ report: r }: { report: Workload }) {
  const [all, setAll] = useState(false);
  const shortage = r.balance_minutes < 0;
  return <section className="ws-report" aria-label="Phân tích thời gian">
    <div className="ws-stats">
      <div>Giờ trống<strong>{duration(r.free_minutes)}</strong></div>
      <div>Còn cần xếp<strong>{duration(r.committed_minutes)}</strong></div>
      {r.extra_minutes > 0 && <div>Việc mới sau K<strong>{duration(r.adjusted_minutes)}</strong></div>}
      <div className={shortage ? "ws-warning" : "ws-balance"}>
        {shortage ? "Còn thiếu" : "Còn lại"}<strong>{duration(r.balance_minutes)}</strong>
      </div>
    </div>
    {r.absence && <div className="ws-block">
      <b>Nghỉ thử từ {localTime(r.absence.start)} đến {localTime(r.absence.end)}</b>
      {r.affected.length ? <ul>{r.affected.map((title, i) => <li key={i}>{title}</li>)}</ul>
        : <p>Không có lịch đã đặt trùng khoảng nghỉ.</p>}
    </div>}
    {!!r.priorities.length && <div className="ws-block">
      <b>Thứ tự ưu tiên theo hạn</b>
      {r.priorities.slice(0, all ? undefined : 3).map((item, i) =>
        <div className="ws-row" key={i}>
          <div><strong>{item.title}</strong>
            <small>{item.group ? "Nhóm · " : ""}{item.project} · Hạn {localTime(item.deadline)}</small>
          </div>
          <div>{duration(item.minutes)}
            {item.at_risk && <small className="ws-warning">Có thể trễ</small>}
          </div>
        </div>)}
      {r.priorities.length > 3 && <button onClick={() => setAll(!all)}>
        {all ? "Thu gọn" : "Xem thêm " + (r.priorities.length - 3) + " việc"}
      </button>}
    </div>}
    {r.unknown_count > 0 && <p className="ws-warning">Chưa tính {r.unknown_count} việc thiếu hạn hoặc thời lượng.</p>}
    {!r.calendar_connected && <p>Google Calendar chưa kết nối. Lịch ngoài có thể chưa được tính.</p>}
    <details>
      <summary>Vì sao có kết quả này?</summary>
      <p>Giờ trống lấy từ giờ làm việc, trừ giờ nghỉ và lịch đã đặt. Các việc đến hạn được tính theo phần còn lại sau khi trừ giờ đã xếp. Việc có hạn sớm hơn được xét trước.</p>
      {r.extra_minutes > 0 && <p>Việc mới dự kiến {duration(r.extra_minutes)} × {r.factor} ≈ {duration(r.adjusted_minutes)}. {r.samples ? "Hệ số K dựa trên " + r.samples + " mẫu của bạn." : "Dùng K mặc định vì chưa xác định được hệ số cá nhân phù hợp."}</p>}
      {r.priorities.map((item,i) => <p key={i}>
        <b>{item.title}</b> · Cần {duration(item.minutes + item.booked_minutes)}{item.group ? " theo ước tính nhóm" : " theo ước tính cá nhân"}.
        {" "}Đã có {duration(item.booked_minutes)} trên lịch, còn cần {duration(item.minutes)}.
        {" "}Trước hạn còn {duration(item.available_before_deadline)} sau các việc ưu tiên hơn.
      </p>)}
      <p>Chỉ tính việc đến hạn trong khoảng đang xem. Với tuần hiện tại, các việc quá hạn cũng được tính.</p>
      <p>Đây là ước tính tổng thời gian. Khoảng trống có thể bị chia nhỏ. Lịch của bạn vẫn giữ nguyên.</p>
    </details>
  </section>;
}

type Question = { text: string; selected_id?: string; label?: string };

export function WorkspaceChat() {
  const [turns, setTurns] = useState<Exchange[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Question | null>(null);
  const [failure, setFailure] = useState<{ question: Question; message: string } | null>(null);
  const current = useRef<AbortController | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => current.current?.abort(), []);
  useEffect(() => {
    const box = scroll.current;
    if (!box) return;
    const latest = box.querySelector<HTMLElement>("article:last-child");
    if (latest && !pending && !failure) latest.scrollIntoView({ block: "start" });
    else box.scrollTop = box.scrollHeight;
  }, [pending, turns, failure]);

  async function send(question: Question) {
    const text = question.text.trim();
    if (!text || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 35000);
    setPending(question);
    setFailure(null);
    const res = await aiFetch<Answer>("/assistant/turn", {
      method: "POST",
      signal: controller.signal,
      body: JSON.stringify({ text, selected_id: question.selected_id, language: "vi", workspace: true,
        history: historyForChat(turns) }),
    });
    window.clearTimeout(timeout);
    current.current = null;
    setPending(null);
    if (!res.ok) {
      const message = res.status === 403 ? "Gói hiện tại chưa hỗ trợ trợ lý cá nhân."
        : res.status === 401 ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
        : res.status === 429 ? "Đã chạm giới hạn lượt hỏi. Vui lòng thử lại sau."
        : "Chưa nhận được phản hồi. Bạn có thể gửi lại câu hỏi.";
      setFailure({ question, message });
    } else if (res.data.kind === "confirm") {
      setFailure({ question, message: "Hãy mở Lịch làm việc để thực hiện thay đổi. Chưa có thao tác nào được áp dụng." });
    } else {
      setTurns(prev => [...prev, { question: question.label || text, answer: res.data }]);
      if (input.trim() === text) setInput("");
    }
    requestAnimationFrame(() => editor.current?.focus());
  }

  return <section className="ws-chat" aria-label="Trợ lý cá nhân">
    <header>
      <div><strong>Trợ lý cá nhân</strong><small>Tất cả dự án · Chỉ xem và tính thử</small></div>
      {!!turns.length && <button disabled={!!pending} onClick={() => { setTurns([]); setFailure(null); setInput(""); }}>Hỏi lại từ đầu</button>}
      <Link to="/schedule">Lịch làm việc ↗</Link>
    </header>
    <div className="ws-scroll" ref={scroll}>
      {!turns.length && !pending && <div className="ws-start">
        <span className="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
        <h1>Bạn muốn sắp xếp công việc thế nào?</h1>
        <p>Hỏi về lịch, hạn công việc và thời gian còn trống giữa các dự án.</p>
        <div className="ws-prompts">{examples.map(([icon, text]) =>
          <button key={icon} onClick={() => void send({ text })}>
            <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>{text}
          </button>)}</div>
      </div>}
      <div className="ws-thread" role="log" aria-live="polite">
        {turns.map(({ question, answer }, index) =>
          <article key={index}>
            <p className="ws-mine">{question}</p>
            <p className="ws-reply">{answer.reply}</p>
            {answer.workload && <Breakdown report={answer.workload} />}
            {index === turns.length - 1 && !pending && <div className="ws-options">
              {answer.options.map(o => <button key={o.id} onClick={() => void send({ text: question, selected_id: o.id, label: o.title })}>{o.title}</button>)}
              {answer.suggestions.map(text => <button key={text} onClick={() => void send({ text })}>{text}</button>)}
            </div>}
          </article>)}
        {pending && <><p className="ws-mine">{pending.label || pending.text}</p><p>Đang kiểm tra…</p></>}
        {failure && <div role="alert">{failure.message} <button onClick={() => void send(failure.question)}>Thử lại</button></div>}
      </div>
    </div>
    <form onSubmit={e => { e.preventDefault(); void send({ text: input }); }}>
      <div>
        <textarea ref={editor} rows={1} maxLength={500} disabled={!!pending}
          aria-label="Câu hỏi" placeholder="Hỏi về lịch hoặc công việc…" value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }} />
        <button aria-label="Gửi" disabled={!input.trim() || !!pending}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button>
      </div>
      <small>Cuộc trò chuyện chỉ được giữ khi bạn ở màn hình này.</small>
    </form>
  </section>;
}
