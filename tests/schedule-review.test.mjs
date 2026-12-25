import test from "node:test";
import assert from "node:assert/strict";
import { applyReviewedChanges } from "../src/pages/copilot/review-logic.ts";

function change(id, offset = 0) {
  const time = hour => new Date(Date.UTC(2099, 6, 11, hour + offset)).toISOString();
  return {
    item: { slot_id: id, task_id: "t" + id, subtask_id: "sub", status: "approved",
      current: { start: time(1), end: time(2) }, title: "Prepare demo", deadline: time(10),
      reason: "absence", conflict: null },
    proposed: { start: time(6), end: time(7) },
  };
}

function fixture() {
  const changes = [change("one"), change("two", 1)];
  const writes = [];
  const slots = Object.fromEntries(changes.map(({ item: i }) => [i.slot_id, {
    id: i.slot_id, taskId: i.task_id, subTaskId: i.subtask_id, scheduleProposalId: "proposal",
    startTime: i.current.start, endTime: i.current.end, status: "Approved",
    originalStartTime: null, kbiasUsed: 1.25, isManualOverride: false, explanation: "Original",
  }]));
  const api = {
    refresh: async () => ({ changes }),
    get: async id => ({ ok: true, data: slots[id] }),
    update: async (id, body) => {
      writes.push(id);
      Object.assign(slots[id], body);
      return { ok: true, data: null };
    },
  };
  const control = new AbortController();
  return { changes, writes, slots, api, control, run: chosen => applyReviewedChanges(chosen ?? changes, api, control.signal) };
}

test("only explicitly selected slots move and retain the subtask and proposal links", async () => {
  const { changes, writes, slots, run } = fixture();
  const original = { ...slots.two };
  assert.deepEqual(await run([changes[1]]), { saved: ["two"] });
  assert.deepEqual(writes, ["two"]);
  assert.deepEqual(slots.two, { ...original, startTime: changes[1].proposed.start, endTime: changes[1].proposed.end });
  assert.equal((await run([changes[1]])).problem, "stale");
  assert.equal(writes.length, 1);
});

test("a new conflict, unavailable review or expired preview never triggers PUT", async () => {
  const f = fixture();
  f.api.refresh = async () => ({ changes: [f.changes[0], change("two", 2)] });
  assert.equal((await f.run()).problem, "stale");
  f.api.refresh = async () => undefined;
  assert.equal((await f.run()).problem, "unavailable");
  f.control.abort();
  await f.run();
  assert.deepEqual(f.writes, []);
});

test("group, overridden, reassigned, started and completed work is protected", async () => {
  for (const patch of [{ groupTaskId: "g" }, { isManualOverride: true }, { subTaskId: "other" },
    { taskId: "another" }, { status: "InProgress" }, { status: "Done" }]) {
    const f = fixture();
    Object.assign(f.slots.one, patch);
    assert.equal((await f.run()).problem, "stale");
    assert.deepEqual(f.writes, []);
  }
});

test("a failure reports only verified changes and stops further writes", async () => {
  const f = fixture();
  const update = f.api.update;
  f.api.update = (id, body) => id === "two" ? { ok: false } : update(id, body);
  assert.deepEqual(await f.run(), { saved: ["one"], problem: "unverified" });
  const g = fixture();
  g.api.update = async () => ({ ok: true, data: null });
  assert.deepEqual(await g.run(), { saved: [], problem: "unverified" });
});

test("a missed booking can be restored and verified as Approved", async () => {
  const f = fixture();
  f.slots.one.status = "Missed";
  f.changes[0].item.status = "missed";
  assert.deepEqual(await f.run([f.changes[0]]), { saved: ["one"] });
  assert.equal(f.slots.one.status, "Approved");
});

test("a conflict at write time identifies the failed move and preserves verified moves", async () => {
  const error = { ok: false, status: 409, errorCode: "SLOT_OVERLAP",
    details: { overlaps: [{ slotId: "blocker", taskTitle: "Họp nhóm" }] } };
  for (const failed of ["one", "two"]) {
    const f = fixture();
    const update = f.api.update;
    f.api.update = async (id, body) => id === failed ? error : update(id, body);
    const saved = failed === "one" ? [] : ["one"];
    assert.deepEqual(await f.run(), { saved, problem: "conflict", slotId: failed, error });
    assert.deepEqual(f.writes, saved);
  }
});

test("no writes for a changed duration, no fit, or an expired deadline", async () => {
  for (const edit of [c => { c.proposed.end = c.item.deadline; },
    c => { c.proposed = null; }, c => { c.item.deadline = c.item.current.end; }]) {
    const f = fixture();
    edit(f.changes[0]);
    assert.equal((await f.run()).problem, "stale");
    assert.deepEqual(f.writes, []);
  }
});

test("an invalid second move stops the entire selection before the first write", async () => {
  for (const edit of [
    ([a,b]) => { b.proposed = a.proposed; },
    ([a,b]) => { b.item.slot_id = a.item.slot_id; },
    ([,b]) => { b.item.deadline = "invalid"; },
    ([,b]) => { b.proposed.end = b.proposed.start; },
  ]) {
    const f = fixture();
    edit(f.changes);
    assert.deepEqual(await f.run(), { saved: [], problem: "stale" });
    assert.deepEqual(f.writes, []);
  }
});

test("a later slot already locked or unavailable prevents all writes", async () => {
  for (const patch of [{status:"Done"}, {isManualOverride:true}, {groupSubTaskId:"x"}, null]) {
    const f = fixture();
    if (patch) Object.assign(f.slots.two, patch);
    else delete f.slots.two;
    assert.equal((await f.run()).problem, patch ? "stale" : "unavailable");
    assert.deepEqual(f.writes, []);
  }
});

test("check again before each later write even after a successful preflight", async () => {
  const f = fixture();
  const update = f.api.update;
  f.api.update = (id, body) => {
    f.slots.two.status = "InProgress";
    return update(id, body);
  };
  assert.deepEqual(await f.run(), {saved:["one"], problem:"stale"});
  assert.deepEqual(f.writes, ["one"]);
});

test("a lost response never causes a second PUT or a false success", async () => {
  const f = fixture();
  const update = f.api.update;
  f.api.update = async (id, body) => { await update(id, body); throw Error("offline"); };
  assert.deepEqual(await f.run(), {saved:[],problem:"unverified"});
  assert.deepEqual(f.writes, ["one"]);
  assert.equal((await f.run()).problem, "stale");
  assert.deepEqual(f.writes, ["one"]);
});

test("do not reuse a preview if a different time off or duplicate slot is returned", async () => {
  for (const refresh of [
    changes => ({ changes, absence:changes[0].proposed }),
    changes => ({ changes:[...changes, changes[0]] }),
    changes => ({ changes, window_end:changes[0].proposed.end }),
  ]) {
    const f = fixture();
    f.api.refresh = async () => refresh(f.changes);
    assert.equal((await f.run()).problem, "stale");
    assert.deepEqual(f.writes, []);
  }
});
