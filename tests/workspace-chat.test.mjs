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
