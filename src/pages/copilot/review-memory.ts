import type { Change } from "./review-logic";

export const periods = ["morning", "afternoon", "night"] as const;
export type WorkPeriod = typeof periods[number];
export const labels = { morning: "sáng", afternoon: "chiều", night: "tối" };
export type Vote = { period: WorkPeriod; accepted: boolean };
export const limit = 20;

// API timestamps include the Work Profile offset. Never convert to device time.
export function periodOf(start: string): WorkPeriod {
  const hour = Number(start.slice(11, 13));
  return hour >= 6 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "night";
}

export function proposedPeriods(changes: Change[], verified?: string[]) {
  return [...new Set(changes.flatMap(c =>
    c.proposed && (!verified || verified.includes(c.item.slot_id)) ? [periodOf(c.proposed.start)] : []))];
}

export function tally(votes: Vote[], period: WorkPeriod) {
  const relevant = votes.filter(v => v.period === period);
  const yes = relevant.filter(v => v.accepted).length;
  const no = relevant.length - yes;
  return { yes, no, status: yes - no >= 2 ? "Ưu tiên" : no - yes >= 2 ? "Hạn chế" : "Trung lập" };
}

function key(id: string) { return "metanoia:review-hours:v1:" + id; }

// null means disabled. Only the period and decision are kept, never calendar IDs or text.
export function readMemory(id?: string): Vote[] | null {
  if (!id) return null;
  try {
    const data = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    if (!Array.isArray(data) || data.length > limit ||
        !data.every(v => v && periods.includes(v.period) && typeof v.accepted === "boolean")) return null;
    return data.map(({period, accepted}) => ({period, accepted}));
  } catch { return null; }
}

export function writeMemory(id: string, votes: Vote[] | null) {
  try {
    if (votes === null) localStorage.removeItem(key(id));
    else localStorage.setItem(key(id), JSON.stringify(votes.slice(-limit)));
    return true;
  } catch { return false; }
}

// Attach only at send time. Old chat turns cannot replay erased votes.
export function withFeedback(request: string, votes: Vote[] | null) {
  return votes?.length ? JSON.stringify({ ...JSON.parse(request), review_feedback: votes }) : request;
}
