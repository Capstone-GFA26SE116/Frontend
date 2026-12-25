import test from "node:test";
import assert from "node:assert/strict";
import { placementReasons } from "../src/pages/copilot/workspace-logic.ts";

const at = time => "2026-12-24T" + time + ":00+07:00";
const gap = (start, end) => ({ start: at(start), end: at(end) });
const item = { current: gap("10:00", "11:00"), deadline: at("15:00") };
const evidence = { search_after: at("11:00"), buffer_minutes: 15,
  longest_short_gap: gap("11:15", "12:00"), selected_gap: gap("13:00", "15:00") };
const move = { item, evidence, proposed: gap("13:00", "14:00") };
const explain = change => placementReasons(change, at("18:00")).join(" ");

test("explains the original duration, short gap and first fit in the profile clock", () => {
  assert.match(explain(move), /1 giờ liên tục.*15 phút.*45 phút.*11:15.*12:00.*13:00.*15:00.*đầu tiên/);
  assert.doesNotMatch(explain(move), /phản hồi/);
});

test("personalized slot is not described as the earliest", () => {
  const text = explain({ ...move, without_feedback: gap("11:00", "12:00"),
    evidence: { ...evidence, longest_short_gap: null } });
  assert.match(text, /phản hồi/);
  assert.doesNotMatch(text, /đầu tiên/);
});

test("distinguishes deadline, short time and fully booked window", () => {
  const full = { item, proposed: null, evidence: { ...evidence, longest_short_gap: null, selected_gap: null } };
  assert.match(explain(full), /đến hạn .*15:00/);
  assert.match(explain({ ...full, item: { ...item, deadline: null } }), /cuối khoảng tìm kiếm .*18:00/);
  assert.match(explain({ ...full, item: { ...item, deadline: at("11:00") } }), /đã đến hoặc quá hạn/);
  assert.match(explain({ ...full, evidence: { ...evidence, selected_gap: null } }), /45 phút/);
});

test("old responses do not invent reasons", () => {
  assert.equal(explain({ ...move, evidence: undefined }), "");
});

test("explains whether a chosen period is preferred or the early one was avoided", () => {
  const compare = (original_score, selected_score) => explain({...move,
    without_feedback:gap("09:05","10:05"), evidence:{...evidence,original_score,selected_score,longest_short_gap:null}});
  assert.match(compare(0,2), /09:05 thuộc buổi trung lập.*13:00 thuộc buổi ưu tiên/);
  assert.match(compare(-2,0), /09:05 thuộc buổi hạn chế.*13:00 thuộc buổi trung lập/);
});
