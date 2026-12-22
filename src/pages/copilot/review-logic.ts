import type { ApiErr, ApiResult, ScheduleSlotDto, UpdateScheduleSlotRequest } from "../../lib/api-client";

export type Period = { start: string; end: string };
export interface Change {
  item: {
    slot_id: string;
    task_id: string;
    subtask_id: string | null;
    title: string;
    current: Period;
    deadline: string | null;
    status: string;
    reason: "absence" | "missed" | "conflict";
    conflict: string | null;
  };
  proposed: Period | null;
  without_feedback?: Period | null;
}

export interface Review {
  absence: Period | null;
  window_end: string;
  changes: Change[];
  protected: string[];
}

interface ReviewApi {
  refresh: () => Promise<Review | undefined>;
  get: (id: string) => Promise<ApiResult<ScheduleSlotDto>>;
  update: (id: string, body: UpdateScheduleSlotRequest) => Promise<ApiResult<ScheduleSlotDto>>;
}

export type Outcome = { saved: string[] } & (
  | { problem?: "stale" | "unavailable" | "unverified" }
  | { problem: "conflict"; slotId: string; error: ApiErr }
);

const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);
function samePeriod(a: Period, b: Period) {
  return sameTime(a.start, b.start) && sameTime(a.end, b.end);
}

function unchanged(change: Change, fresh: Review) {
  const { item, proposed } = change;
  const found = fresh.changes.find(c => c.item.slot_id === item.slot_id);
  if (!found?.proposed || !proposed) return false;
  const next = found.item;
  return item.task_id === next.task_id && item.subtask_id === next.subtask_id &&
    item.title === next.title && item.status === next.status && item.reason === next.reason &&
    item.deadline === next.deadline && item.conflict === next.conflict &&
    samePeriod(item.current, next.current) && samePeriod(proposed, found.proposed);
}

function matches(slot: ScheduleSlotDto, change: Change, period: Period) {
  const item = change.item;
  return slot?.id === item.slot_id && slot.taskId === item.task_id &&
    (slot.subTaskId ?? null) === item.subtask_id && !slot.groupTaskId &&
    sameTime(slot.startTime, period.start) && sameTime(slot.endTime, period.end);
}

// Validate the entire selection before the first PUT, even for a malformed preview.
function validSelection(chosen: Change[]) {
  const ids = new Set<string>();
  const spans: [number, number][] = [];
  for (const { item, proposed } of chosen) {
    if (!proposed || ids.has(item.slot_id)) return false;
    ids.add(item.slot_id);
    const start = Date.parse(proposed.start), end = Date.parse(proposed.end);
    if (!(start > Date.now() && end > start) ||
        end - start !== Date.parse(item.current.end) - Date.parse(item.current.start) ||
        (item.deadline != null && !(end <= Date.parse(item.deadline)))) return false;
    spans.push([start, end]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  return spans.every(([start], i) => !i || spans[i - 1][1] <= start);
}

// PUT replaces the slot. Preserve its task links and scheduling metadata, and
// never claim a successful move without checking the persisted time.
export async function applyReviewedChanges(
  chosen: Change[], api: ReviewApi, signal: AbortSignal,
): Promise<Outcome> {
  const saved: string[] = [];
  if (!chosen.length || signal.aborted) return { saved };
  let writing = false;
  try {
    const fresh = await api.refresh();
    if (!fresh) return { saved, problem: "unavailable" };
    if (!validSelection(chosen) || !chosen.every(c => unchanged(c, fresh))) return { saved, problem: "stale" };
    for (const change of chosen) {
      const { item, proposed } = change;
      if (signal.aborted || !proposed) return { saved, problem: "unavailable" };
      const old = await api.get(item.slot_id);
      if (!old.ok || !old.data || signal.aborted) return { saved, problem: "unavailable" };
      const slot = old.data;
      if (!matches(slot, change, item.current) || slot.isManualOverride ||
        !["approved", "due", "missed"].includes(item.status) ||
        slot.status.toLowerCase() !== item.status || Date.parse(proposed.start) <= Date.now()) {
        return { saved, problem: "stale" };
      }
      writing = true;
      const updated = await api.update(slot.id, {
        subTaskId: slot.subTaskId, scheduleProposalId: slot.scheduleProposalId,
        startTime: new Date(proposed.start).toISOString(), endTime: new Date(proposed.end).toISOString(),
        originalStartTime: slot.originalStartTime, isManualOverride: slot.isManualOverride,
        kbiasUsed: slot.kbiasUsed, explanation: slot.explanation, status: "Approved",
      });
      // The server checks overlaps again at write time. A conflict rejects
      // this move, while the preceding verified moves have already committed.
      if (!updated.ok && updated.status === 409) {
        return { saved, problem: "conflict", slotId: slot.id, error: updated };
      }
      if (!updated.ok) return { saved, problem: "unverified" };
      const check = await api.get(slot.id);
      if (!check.ok || !matches(check.data, change, proposed) || check.data.status !== "Approved") {
        return { saved, problem: "unverified" };
      }
      saved.push(slot.id);
      writing = false;
    }
    return { saved };
  } catch {
    return { saved, problem: writing ? "unverified" : "unavailable" };
  }
}
