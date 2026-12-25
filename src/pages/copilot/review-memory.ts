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
  const preference = yes - no >= 2 ? "prefer" : no - yes >= 2 ? "avoid" : "neutral";
  const status = { prefer: "Ưu tiên", avoid: "Hạn chế", neutral: "Trung lập" }[preference];
  return { yes, no, preference, status } as const;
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
  return votes?.length ? JSON.stringify({ ...JSON.parse(request), review_feedback: votes.map(({ period, accepted }) => ({ period, accepted })) }) : request;
}

export type MemorySnapshot = { userId: string; version: string | null; enabled: boolean; votes: Vote[] };
export type MemoryAction = "enable" | "disable" | "append";

export function validMemory(data: MemorySnapshot | undefined, id: string) {
  return !!data && data.userId === id && (data.version === null || typeof data.version === "string") &&
    typeof data.enabled === "boolean" && Array.isArray(data.votes) && data.votes.length <= limit &&
    (data.enabled ? !!data.version : data.votes.length === 0) &&
    data.votes.every(v => v && periods.includes(v.period) && typeof v.accepted === "boolean");
}

export function memoryRequest(state: MemorySnapshot, action: MemoryAction, votes: Vote[] = []) {
  return { expectedUserId: state.userId, version: state.version, action,
    votes: votes.map(({period, accepted}) => ({period, accepted})) };
}

// Compare snapshots returned by the server. A new vote may also evict the
// oldest vote for a different period when the rolling window is full.
export function feedbackChanges(before: MemorySnapshot, after: MemorySnapshot) {
  if (before.userId !== after.userId || !before.enabled || !after.enabled) return [];
  return periods.flatMap(period => {
    const from = tally(before.votes, period);
    const to = tally(after.votes, period);
    if (from.yes === to.yes && from.no === to.no) return [];
    const title = "Buổi " + labels[period] + " · ";
    return [title + (from.status !== to.status
      ? from.status + " → " + to.status
      : "Vẫn " + to.status.toLowerCase()) +
      " (" + to.yes + " lần nhận, " + to.no + " lần tránh)."];
  });
}
