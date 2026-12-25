import test from "node:test";
import assert from "node:assert/strict";
import { historyComparison } from "../src/pages/work-profile/learning-history.ts";
import { feedbackChanges } from "../src/pages/copilot/review-memory.ts";

function row(before, after, applied = true) {
  return { domain_id: "design", scheduling_impact: { estimate_minutes: 60,
    previous_work_minutes: before, current_work_minutes: after, applies_to_schedule: applied } };
}
test("compares oldest input and newest output, including a single sample", () => {
  assert.deepEqual(historyComparison([row(87,82),row(78,87)]),
    { estimate:60, before:78, after:82, applied:true });
  assert.deepEqual(historyComparison([row(78,78,false)]),
    { estimate:60, before:78, after:78, applied:false });
});
test("does not invent history or mix two work types", () => {
  assert.equal(historyComparison([]), null);
  assert.equal(historyComparison([{}]), null);
  assert.equal(historyComparison([row(87,82), {...row(78,87), domain_id:"other"}]), null);
});
const yes = {period:"morning",accepted:true}, no = {period:"night",accepted:false};
const state = (...votes) => ({userId:"one",enabled:true,votes});
test("shows when the threshold is crossed or reversed", () => {
  assert.match(feedbackChanges(state(),state(yes))[0],/Vẫn trung lập/);
  assert.match(feedbackChanges(state(yes),state(yes,yes))[0],/Trung lập → Ưu tiên/);
  assert.match(feedbackChanges(state(no,no),state(no,no,{...no,accepted:true}))[0],/Hạn chế → Trung lập/);
});
test("uses both verified snapshots when the oldest choice expires", () => {
  const rest = Array(17).fill({period:"afternoon",accepted:true});
  const lines = feedbackChanges(state(yes,yes,no,...rest),state(yes,no,...rest,no));
  assert.equal(lines.length,2);
  assert.match(lines[0],/Ưu tiên → Trung lập/);
  assert.match(lines[1],/Trung lập → Hạn chế/);
});
test("no feedback leaks across accounts or after disabling", () => {
  assert.deepEqual(feedbackChanges(state(yes),{...state(),userId:"two"}),[]);
  assert.deepEqual(feedbackChanges(state(yes),{...state(),enabled:false}),[]);
});
