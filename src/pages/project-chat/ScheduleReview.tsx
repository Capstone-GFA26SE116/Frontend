import { useState } from "react";
import type { ProposedSlotDto, ProposeScheduleResponse } from "../../lib/api-client";

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short",
});
const timeLabel = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours}h` : "", rest || !hours ? `${rest}m` : ""].filter(Boolean).join(" ");
}

interface ScheduleReviewProps {
  proposal: ProposeScheduleResponse;
  confirmed: boolean;
  busy: boolean;
  nameOf: (taskId: string, subtaskId: string | null) => string | undefined;
  onRecalculate: (dates: string[]) => Promise<boolean>;
  onApprove: () => void;
  onLater: () => void;
  onCalendar: () => void;
}

export function ScheduleReview({
  proposal, confirmed, busy, nameOf, onRecalculate, onApprove, onLater, onCalendar,
}: ScheduleReviewProps) {
  const [date, setDate] = useState("");
  const days = new Map<string, ProposedSlotDto[]>();
  const slots = [...proposal.slots].sort((a, b) =>
    Date.parse(a.start) - Date.parse(b.start),
  );
  for (const slot of slots) {
    const key = new Date(slot.start).toDateString();
    const list = days.get(key) ?? [];
    list.push(slot);
    days.set(key, list);
  }
  const unavailable = proposal.unavailable_days ?? [];
  const taskCount = new Set(slots.map((slot) => slot.task_id)).size;

  return <>
    {slots.length > 0 ? (
      <p className="pc-schedule-summary">
        <strong>{taskCount} {taskCount === 1 ? "task" : "tasks"}</strong>
        <span>{slots.length} {slots.length === 1 ? "slot" : "slots"}</span>
        <span>{days.size} {days.size === 1 ? "day" : "days"}</span>
        <span>{duration(slots.reduce((total, slot) => total + slot.proposed_minutes, 0))}</span>
      </p>
    ) : <p>No suitable slot found for these tasks.</p>}
    {!!proposal.warnings.length && (
      <details className="pc-schedule-day pc-schedule-warnings">
        <summary>{proposal.warnings.length} {proposal.warnings.length === 1 ? "warning" : "warnings"}</summary>
        <ul>
          {proposal.warnings.map((warning, index) => (
            <li key={index}>{warning.message ?? `${nameOf(warning.task_id, null) ?? "A task"} does not have a suitable slot yet.`}</li>
          ))}
        </ul>
      </details>
    )}
    {!proposal.is_feasible && !proposal.warnings.length && (
      <p>Some work still needs a slot{proposal.missing_minutes > 0 ? ` · ${duration(proposal.missing_minutes)} remaining` : ""}.</p>
    )}
    <div className="pc-schedule-days">
      {[...days.entries()].map(([key, items]) => (
        <details key={key} className="pc-schedule-day">
          <summary>
            <strong>{dayLabel.format(new Date(items[0].start))}</strong>
            <span>{items.length} {items.length === 1 ? "slot" : "slots"}</span>
          </summary>
          <ul className="pc-schedule-slots">
            {items.map((slot) => (
              <li key={slot.slot_id}>
                <span className="pc-schedule-time">{timeLabel.format(new Date(slot.start))}–{timeLabel.format(new Date(slot.end))}</span>
                <div>
                  <strong>{nameOf(slot.task_id, slot.subtask_id) ?? "Task"}</strong>
                  {slot.explanation && <details className="pc-schedule-reason">
                    <summary>Why this time?</summary>
                    <p>{slot.explanation}</p>
                  </details>}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
    {confirmed ? (
      <button type="button" className="aic-btn aic-btn--secondary" onClick={onCalendar}>See the calendar</button>
    ) : <>
      {unavailable.length > 0 && (
        <div className="pc-actions" aria-label="Busy dates">
          {unavailable.map((day) => (
            <button type="button" key={day} className="aic-btn aic-btn--ghost" disabled={busy}
              aria-label={`Remove busy date ${day}`}
              onClick={() => void onRecalculate(unavailable.filter((value) => value !== day))}>
              {dayLabel.format(new Date(`${day}T12:00:00`))} ×
            </button>
          ))}
        </div>
      )}
      <form className="pc-actions pc-schedule-controls" onSubmit={async (event) => {
        event.preventDefault();
        if (date && !unavailable.includes(date) && await onRecalculate([...unavailable, date])) {
          setDate("");
        }
      }}>
        <label>Busy date <input type="date" value={date} disabled={busy} onChange={(event) => setDate(event.target.value)} /></label>
        <button type="submit" className="aic-btn aic-btn--secondary" disabled={busy || !date || unavailable.includes(date)}>
          Find other times
        </button>
      </form>
      {slots.length > 0 && <div className="pc-actions">
        <button type="button" className="aic-btn aic-btn--primary" disabled={busy} onClick={onApprove}>
          Add {slots.length} {slots.length === 1 ? "slot" : "slots"} to the calendar
        </button>
        <button type="button" className="aic-btn aic-btn--secondary" disabled={busy} onClick={onLater}>Later</button>
      </div>}
    </>}
  </>;
}
