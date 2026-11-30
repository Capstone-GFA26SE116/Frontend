import { useEffect, useRef, useState, type FormEvent } from "react";
import { aiFetch, type ApiResult, type ProjectChatNotesDto } from "../../lib/api-client";

const topics = {
  goal: "Mục tiêu",
  scope: "Phạm vi",
  requirements: "Yêu cầu",
  deadline: "Hạn bàn giao",
  other: "Thông tin khác",
};

type Topic = keyof typeof topics;
type Fact = { topic: Topic; statement: string };
type Context = { confirmed: Fact[] };
type Research = { summary: string; sources: { number: number; url: string }[] };

function researchError(result: Extract<ApiResult<Research>, { ok: false }>) {
  if (result.errorCode === "project_research_disabled" || result.status === 404) {
    return "Tra cứu web chưa được bật cho dự án này.";
  }
  if (result.status === 429) return "Bạn đã hết lượt AI trong kỳ này.";
  if (result.errorCode === "plan_feature_locked" || result.errorCode === "no_active_plan") {
    return "Gói hiện tại chưa hỗ trợ tra cứu web.";
  }
  if (result.errorCode === "project_closed") return "Dự án đã đóng.";
  return "Chưa tra cứu được. Bạn có thể thử lại hoặc chỉnh từ khóa.";
}

export function ProjectUnderstanding({
  projectId, projectName, notes, refreshKey,
}: {
  projectId: string;
  projectName: string;
  notes?: ProjectChatNotesDto | null;
  refreshKey?: string;
}) {
  const path = `/chat/projects/${encodeURIComponent(projectId)}`;
  const [facts, setFacts] = useState<Fact[]>([]);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [topic, setTopic] = useState<Topic>("scope");
  const [statement, setStatement] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [keywords, setKeywords] = useState(projectName.slice(0, 180));
  const [researching, setResearching] = useState(false);
  const [research, setResearch] = useState<Research | null>(null);
  const [searchError, setSearchError] = useState("");
  const revision = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const requestedRevision = revision.current;
    void aiFetch<Context>(`${path}/context`, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted || requestedRevision !== revision.current) return;
      if (result.ok) {
        setFacts(result.data.confirmed);
        setLoadError("");
      } else {
        setLoadError("Chưa tải được thông tin đã xác nhận.");
      }
    });
    return () => controller.abort();
  }, [path, refreshKey]);

  function editFact(nextTopic: Topic, value: string) {
    setTopic(nextTopic);
    setStatement(value);
    setSaveError("");
    setSaved(false);
    setEditing(true);
  }

  async function saveCorrection(event: FormEvent) {
    event.preventDefault();
    if (saving || !statement.trim()) return;
    setSaving(true);
    setSaveError("");
    const result = await aiFetch<Context>(`${path}/context/confirmations`, {
      method: "POST",
      body: JSON.stringify({ topic, statement }),
    });
    setSaving(false);
    if (result.ok) {
      revision.current++;
      setFacts(result.data.confirmed);
      setLoadError("");
      setEditing(false);
      setSaved(true);
    } else {
      setSaveError(result.errorCode === "project_closed"
        ? "Dự án đã đóng."
        : "Chưa lưu được đính chính. Bạn có thể thử lại.");
    }
  }

  async function lookup(event: FormEvent) {
    event.preventDefault();
    if (researching || keywords.trim().length < 2) return;
    setResearching(true);
    setSearchError("");
    setResearch(null);
    const result = await aiFetch<Research>(`${path}/research`, {
      method: "POST",
      body: JSON.stringify({ keywords }),
    });
    setResearching(false);
    if (result.ok && result.data.summary && result.data.sources.length) {
      setResearch(result.data);
    } else {
      setSearchError(result.ok ? "Chưa tìm được nhận định có nguồn. Thử từ khóa cụ thể hơn." : researchError(result));
    }
  }

  const openQuestions = [...new Set([...(notes?.missing ?? []), ...(notes?.questions ?? [])])];
  return (
    <details className="pc-understanding">
      <summary>AI đang hiểu gì về dự án?</summary>
      <div className="pc-understanding__body">
        {loadError && <p role="status">{loadError}</p>}
        {facts.length > 0 && <div>
          <strong>Đã xác nhận</strong>
          <ul>
            {facts.map((fact) => <li key={fact.topic}>
              <span><b>{topics[fact.topic]}</b> {fact.statement}</span>{" "}
              <button type="button" className="aic-btn aic-btn--ghost"
                aria-label={`Sửa ${topics[fact.topic].toLowerCase()}`}
                onClick={() => editFact(fact.topic, fact.statement)}>Sửa</button>
            </li>)}
          </ul>
        </div>}
        {!!notes?.clear?.length && <div>
          <strong>Tóm tắt từ cuộc trò chuyện</strong>
          <ul>{notes.clear.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>}
        {openQuestions.length > 0 && <div>
          <strong>Cần xác nhận</strong>
          <ul>{openQuestions.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>}
        {!!notes?.risks?.length && <div>
          <strong>Rủi ro cần xem</strong>
          <ul>{notes.risks.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>}
        {!facts.length && !notes && !loadError && <p>Chưa có thông tin được xác nhận.</p>}
        <div className="pc-actions">
          {!editing && <button type="button" className="aic-btn aic-btn--ghost"
            onClick={() => editFact("scope", facts.find((fact) => fact.topic === "scope")?.statement ?? "")}>
            Đính chính
          </button>}
          {!searchOpen && <button type="button" className="aic-btn aic-btn--ghost"
            onClick={() => setSearchOpen(true)}>Tra cứu web</button>}
        </div>
        {saved && <p role="status">Đã lưu. Bản kế hoạch tiếp theo sẽ dùng thông tin này.</p>}
        {editing && <form onSubmit={saveCorrection}>
          <label>Mục đính chính
            <select value={topic} disabled={saving} onChange={(event) => {
              const selected = event.target.value as Topic;
              setTopic(selected);
              setStatement(facts.find((fact) => fact.topic === selected)?.statement ?? "");
            }}>
              {Object.entries(topics).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
            </select>
          </label>
          <label>Thông tin đúng
            <textarea value={statement} required rows={3} maxLength={400} disabled={saving}
              onChange={(event) => setStatement(event.target.value)} />
          </label>
          {saveError && <p role="alert">{saveError}</p>}
          <div className="pc-actions">
            <button type="submit" className="aic-btn aic-btn--ghost" disabled={saving || !statement.trim()}>
              {saving ? "Đang lưu…" : "Lưu đính chính"}
            </button>
            <button type="button" className="aic-btn aic-btn--ghost" disabled={saving}
              onClick={() => setEditing(false)}>Hủy</button>
          </div>
        </form>}
        {searchOpen && <form onSubmit={lookup}>
          <label>Từ khóa tra cứu công khai
            <input type="search" value={keywords} onChange={(event) => setKeywords(event.target.value)}
              minLength={2} maxLength={180} required disabled={researching} />
          </label>
          <div className="pc-actions">
            <button type="submit" className="aic-btn aic-btn--ghost" disabled={researching || keywords.trim().length < 2}>
              {researching ? "Đang tra cứu…" : "Tìm nguồn"}
            </button>
            <button type="button" className="aic-btn aic-btn--ghost" disabled={researching}
              onClick={() => setSearchOpen(false)}>Ẩn tìm kiếm</button>
          </div>
        </form>}
        {searchError && <p role="status">{searchError}</p>}
        {research && <div>
          <strong>Tham khảo từ web</strong>
          <p className="pc-understanding__research">{research.summary.split(/(\[\d+\])/g).map((part, index) => {
            const source = research.sources.find(({ number }) => part === `[${number}]`);
            return source
              ? <a key={index} href={source.url} target="_blank" rel="noreferrer">{part}</a>
              : part;
          })}</p>
        </div>}
      </div>
    </details>
  );
}
