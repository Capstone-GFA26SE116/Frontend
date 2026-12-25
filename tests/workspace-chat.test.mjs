import assert from "node:assert/strict";
import test from "node:test";
import { duration, historyForChat, localTime } from "../src/pages/copilot/workspace-logic.ts";

test("duration separates the sign from the displayed time", () => {
  assert.equal(duration(0), "0 phút");
  assert.equal(duration(-95), "1 giờ 35 phút");
  assert.equal(duration(120), "2 giờ");
});

test("local time uses the profile offset rather than the device", () => {
  assert.equal(localTime("2026-12-27T23:59:00+07:00"), "27/12 · 23:59");
});

test("history is limited to three complete pairs, excluding structured private data", () => {
  const turns = Array.from({ length: 4 }, (_, i) => ({
    question: String(i), answer: { reply: "answer", workload: { priorities: ["hidden"] } },
  }));
  const result = historyForChat(turns);
  assert.equal(result.length, 6);
  assert.deepEqual(result[0], { role: "user", text: "1" });
  assert.deepEqual(result[5], { role: "assistant", text: "answer" });
  assert.equal(JSON.stringify(result).includes("hidden"), false);
  assert.equal(turns.length, 4);
  turns.forEach(t => { t.answer.reply = "a".repeat(750); });
  assert.equal(historyForChat(turns).length, 4);
});

import { assistantFailure, validAnswer } from "../src/pages/copilot/workspace-logic.ts";

test("separates auth, plan, quota, outage and timeout failures", () => {
  assert.match(assistantFailure(401), /đăng nhập/);
  assert.match(assistantFailure(403), /Gói/);
  assert.match(assistantFailure(429), /giới hạn/);
  for (const code of [502,503,504]) assert.match(assistantFailure(code), /tạm thời/);
  assert.match(assistantFailure(undefined,true), /quá lâu/);
  assert.match(assistantFailure(), /kết nối/);
});

test("empty or incomplete success bodies are retryable, never actionable", () => {
  const good = {kind:"answer", reply:"ok", options:[], suggestions:[]};
  assert.equal(validAnswer(good),true);
  for (const value of [null, {}, {...good, options:[null]}, {...good, workload:{}},
      {...good, review:{window_end:"2099-01-02",changes:[{}],protected:[]}}]) {
    assert.equal(validAnswer(value),false);
  }
});

test("checks nested workload and protected titles before display", () => {
  const window = {start:"2026-12-24T08:00:00+07:00", end:"2026-12-24T17:00:00+07:00"};
  const answer = {reply:"OK", options:[], suggestions:[], workload:{window, affected:[], priorities:[]}};
  assert.equal(validAnswer(answer), true);
  assert.equal(validAnswer({...answer, workload:{...answer.workload, affected:[{}]}}), false);
  assert.equal(validAnswer({...answer, review:{window_end:window.end, changes:[], protected:[{}]}}), false);
});
