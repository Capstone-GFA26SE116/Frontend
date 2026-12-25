import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { aiFetch, extractOverlaps, getScheduleSlot, isSlotOverlapError, updateScheduleSlot } from "../../lib/api-client";
import { applyReviewedChanges, type Change, type Outcome, type Review } from "./review-logic";
import { labels, proposedPeriods, type Vote, type WorkPeriod } from "./review-memory";
import { interval, localTime, placementReasons, type Answer } from "./workspace-logic";

function cause({ item }: Change) {
  if (item.reason === "missed") return "Đã qua giờ, chưa bắt đầu";
  if (item.reason === "absence") return "Trùng khoảng nghỉ";
  return "Trùng lịch với " + (item.conflict || "một lịch khác");
}

function saveWarning(result: Outcome, review: Review) {
  switch (result.problem) {
    case "conflict": {
      const title = review.changes.find(c => c.item.slot_id === result.slotId)?.item.title;
      const label = title ? "“" + title + "”" : "việc này";
      if (!isSlotOverlapError(result.error)) return "Không thể dời " + label + ". Hãy xem lại lịch.";
      const names = extractOverlaps(result.error.details).map(slot => slot.taskTitle)
        .filter(name => typeof name === "string" && name.trim());
      const other = names.length ? [...new Set(names)].join(", ") : "một lịch khác";
      return "Chưa dời " + label + " vì trùng với " + other + ". Hãy xem lại đề xuất để chọn giờ khác.";
    }
    case "stale": return "Lịch đã thay đổi. Hãy xem lại đề xuất mới trước khi tiếp tục.";
    case "unverified": return "Chưa xác minh được lần lưu cuối. Kiểm tra lịch trước khi thử lại.";
    case "unavailable": return "Không thể kiểm tra lịch. Đã dừng các thay đổi còn lại.";
  }
}

interface Props {
  learn?: (feedback: Vote[]) => Promise<boolean>;
  review: Review;
  request: () => Promise<string>;
  active: boolean;
  onBusy: (busy: boolean) => void;
  onRefresh: () => void;
}

export function ScheduleReview({ review, request, active, onBusy, onRefresh, learn }: Props) {
  const [chosen, setChosen] = useState(() => review.changes.filter(c => c.proposed).map(c => c.item.slot_id));
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [avoided, setAvoided] = useState<WorkPeriod[]>([]);
  const [remembered, setRemembered] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef<AbortController | null>(null);
  useEffect(() => () => lock.current?.abort(), []);
  const editable = active && !outcome && !cancelled && !saving;
  const movable = review.changes.some(c => c.proposed);

  async function confirm() {
    if (!editable || lock.current || !chosen.length) return;
    const controller = new AbortController();
    lock.current = controller;
    setSaving(true);
    onBusy(true);
    const timeout = window.setTimeout(() => controller.abort(), 45000);
    try {
      const result = await applyReviewedChanges(
        review.changes.filter(c => chosen.includes(c.item.slot_id)),
        {
          refresh: async () => {
            const response = await aiFetch<Answer>("/assistant/turn", {
              method: "POST", body: await request(), signal: controller.signal,
            });
            return response.ok ? response.data.review : undefined;
          },
          get: id => getScheduleSlot(id, controller.signal),
          update: (id, body) => updateScheduleSlot(id, body, controller.signal),
        },
        controller.signal,
      );
      setOutcome(result);
      const periods = proposedPeriods(review.changes, result.saved);
      if (learn && periods.length) setRemembered(await learn(periods.map(period => ({period, accepted: true}))));
    } finally {
      window.clearTimeout(timeout);
      lock.current = null;
      setSaving(false);
      onBusy(false);
    }
  }

  if (!review.changes.length && !review.protected.length) return null;
  return <section className="ws-report ws-review" aria-label="Đề xuất dời lịch">
    <strong>Đề xuất dời lịch</strong>
    <small>Tìm giờ trống đến {localTime(review.window_end)}. Giữ nguyên thời lượng từng việc.</small>
    {review.absence && <p>Bạn bận từ {interval(review.absence)}. Khoảng này chỉ dùng để tìm giờ mới, không thêm vào lịch.</p>}
    {review.changes.map(change => {
      const { item, proposed } = change;
      const saved = outcome?.saved.includes(item.slot_id);
      const reasons = placementReasons(change, review.window_end);
      return <div key={item.slot_id} className="ws-move">
        <label className="ws-change">
          {proposed && <input type="checkbox" disabled={!editable} checked={chosen.includes(item.slot_id)}
            onChange={e => setChosen(e.target.checked ? [...chosen, item.slot_id] : chosen.filter(id => id !== item.slot_id))} />}
          <span>
            <strong>{item.title}</strong>
            <small>{cause(change)}{item.deadline && " · Hạn " + localTime(item.deadline)}</small>
            <span className="ws-times">{interval(item.current)}
              {proposed && <b> → {interval(proposed)}</b>}
            </span>
            {change.without_feedback && <small className="ws-saved">Đã điều chỉnh theo phản hồi của bạn. Nếu chọn giờ trống sớm nhất, việc này sẽ bắt đầu lúc {change.without_feedback.start.slice(11, 16)}.</small>}
            {!proposed && <small className="ws-warning">Chưa tìm được giờ phù hợp. Giữ nguyên lịch cũ.</small>}
            {saved && <b className="ws-saved">Đã dời và kiểm tra lại</b>}
          </span>
        </label>
        {reasons.length > 0 && <details className="ws-why">
          <summary>{proposed ? "Vì sao chọn giờ này?" : "Vì sao chưa xếp được?"}</summary>
          <ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </details>}
      </div>;
    })}
    {review.protected.length > 0 && <p className="ws-warning">Các lịch được giữ nguyên gồm {review.protected.join(" · ")}.</p>}
    {active && !outcome && !cancelled && movable && <div className="ws-actions">
      <button type="button" disabled={!editable || !chosen.length} onClick={() => void confirm()}>
        {saving ? "Đang kiểm tra và lưu…" : "Xác nhận dời " + chosen.length + " việc"}
      </button>
      <button type="button" disabled={saving} onClick={() => setCancelled(true)}>Giữ lịch cũ</button>
    </div>}
    {cancelled && <p>Đã giữ nguyên lịch.</p>}
    {cancelled && active && learn && <div className="ws-options">
      {proposedPeriods(review.changes).map(period =>
        <button key={period} type="button" disabled={avoided.includes(period)} onClick={async () => {
          const saved = await learn([{period, accepted: false}]);
          setRemembered(saved);
          if (saved) setAvoided(prev => [...prev, period]);
        }}>{avoided.includes(period) ? "Đã ghi nhận" : "Không phù hợp"} · Buổi {labels[period]}</button>)}
      {!!avoided.length && <button type="button" onClick={onRefresh}>Đề xuất lại</button>}
    </div>}
    {remembered === false && <p role="alert" className="ws-warning">
      Chưa xác minh được phản hồi về buổi làm việc. Kiểm tra mục Ghi nhớ giờ dời lịch trước khi gửi lại.
    </p>}
    {outcome && <div role="status" className="ws-outcome">
      <p>Đã xác minh {outcome.saved.length}/{chosen.length} việc được dời.</p>
      {remembered && learn && <small>Đã ghi nhận buổi bạn chọn cho lần đề xuất sau.</small>}
      {outcome.problem && <p className="ws-warning">{saveWarning(outcome, review)}</p>}
      <Link to="/schedule">Mở lịch làm việc ↗</Link>
      {active && outcome.problem && <button type="button" onClick={onRefresh}>Xem lại đề xuất</button>}
    </div>}
  </section>;
}
