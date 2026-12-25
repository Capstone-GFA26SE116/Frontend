import type { WorkProfileDurationExample } from "../../lib/api-client";

// The API returns newest first. Compare actual logged values, never reconstruct
// missing updates or infer historical bookings from the example minutes.
export function historyComparison(rows: WorkProfileDurationExample[]) {
  const first = rows.at(-1)?.scheduling_impact;
  const last = rows[0]?.scheduling_impact;
  if (!first || !last || first.estimate_minutes == null ||
      first.previous_work_minutes == null || last.current_work_minutes == null ||
      !rows.every(row => row.scheduling_impact?.estimate_minutes === first.estimate_minutes &&
        row.domain_id === rows[0].domain_id)) return null;
  return {
    estimate: first.estimate_minutes,
    before: first.previous_work_minutes,
    after: last.current_work_minutes,
    applied: rows.every(row => row.scheduling_impact?.applies_to_schedule === true),
  };
}
