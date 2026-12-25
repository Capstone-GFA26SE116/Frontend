import type { WorkProfileDurationExample } from "../../lib/api-client";
import { historyComparison } from "./learning-history";

type Props = {
  rows: WorkProfileDurationExample[];
  name: string | null;
  days: number;
  timeZone?: string | null;
};

function stamp(value: string | null, timeZone?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Date unavailable";
  try {
    return new Date(value).toLocaleString("en-GB", {
      day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: timeZone || undefined,
    });
  } catch { return value; }
}

export function LearningHistory({ rows, name, days, timeZone }: Props) {
  const comparison = historyComparison(rows);
  const entries = rows.map((row, i) => {
    const impact = historyComparison([row]);
    return <li key={row.learned_at + "-" + i}>
      <div><strong>{row.task_title || "Untitled task"}</strong>
        <small>{stamp(row.learned_at, timeZone)}</small></div>
      <div><small>Estimated → actual</small>{row.estimated_minutes ?? "—"}m → {row.actual_minutes ?? "—"}m</div>
      {row.previous_k != null && row.current_k != null &&
        <div><small>K factor</small>{row.previous_k} → {row.current_k}</div>}
      {impact && <div><small>{impact.estimate}m example</small>{impact.before}m → {impact.after}m</div>}
    </li>;
  });

  return <section className="wp-card wp-card--full wp-learning" aria-label="Duration learning history">
    <div className="wp-card__head"><h2 className="wp-card__eyebrow">How your estimates changed</h2>
      <span className="wp-tag">{name || "Selected work type"} · {days} days</span></div>
    {!rows.length ? <p>No updates for this work type in the selected period.</p> : <>
      {comparison && <div className="wp-impact">
        <div><strong>{comparison.before}m → {comparison.after}m</strong>
          <small>For the same {comparison.estimate}m estimate</small></div>
        <p>From just before the oldest update shown to just after the newest.
          {" "}{comparison.applied ? "Your current plan uses this factor for new flexible work."
            : "Reference only. This comparison does not change your schedule."}</p>
      </div>}
      <small>{rows.length} recent {rows.length === 1 ? "update" : "updates"} · Newest first · Up to 10</small>
      <ol>{entries.slice(0, 3)}</ol>
      {entries.length > 3 && <details><summary>Show {entries.length - 3} older updates</summary>
        <ol start={4}>{entries.slice(3)}</ol></details>}
    </>}
  </section>;
}
