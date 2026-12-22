import test from "node:test";
import assert from "node:assert/strict";
import { validMemory, memoryRequest, periodOf, proposedPeriods, readMemory, writeMemory, tally, withFeedback } from "../src/pages/copilot/review-memory.ts";

test("period is based on the profile clock, including overnight hours", () => {
  const hours = ["05","06","11","12","17","18","23"];
  assert.deepEqual(hours.map(h => periodOf("2099-01-02T"+h+":00:00+07:00")),
    ["night","morning","morning","afternoon","afternoon","night","night"]);
});

test("one decision per period, only after verification", () => {
  const changes = ["09","10","15",null].map((h,i) => ({item:{slot_id:String(i)},
    proposed:h && {start:"2099-01-02T"+h+":00:00+07:00"}}));
  assert.deepEqual(proposedPeriods(changes, ["0","1","3"]), ["morning"]);
  assert.deepEqual(proposedPeriods(changes, []), []);
  assert.deepEqual(proposedPeriods(changes), ["morning","afternoon"]);
});

test("feedback balances out before there is a new preference", () => {
  const yes = {period:"morning",accepted:true}, no = {period:"morning",accepted:false};
  assert.equal(tally([yes,yes],"morning").status,"Ưu tiên");
  assert.equal(tally([yes,yes,no],"morning").status,"Trung lập");
  assert.equal(tally([no,no],"morning").status,"Hạn chế");
  assert.equal(tally([no,no],"night").status,"Trung lập");
});

test("memory starts off, is account-specific, bounded and can be forgotten", t => {
  const values = new Map();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:k=>values.get(k), setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k),
  }});
  t.after(()=>delete globalThis.localStorage);
  assert.equal(readMemory("a"), null);
  assert.equal(writeMemory("a", []), true);
  assert.deepEqual(readMemory("a"), []);
  const votes = Array.from({length:23},(_,i)=>({period:"afternoon",accepted:i>4}));
  writeMemory("a",votes);
  assert.deepEqual(readMemory("a"), votes.slice(-20));
  assert.equal(readMemory("b"), null);
  const body = '{"workspace":true}';
  assert.equal(JSON.parse(withFeedback(body, readMemory("a"))).review_feedback.length,20);
  writeMemory("a",null);
  assert.equal(withFeedback(body,readMemory("a")),body);
  assert.equal(values.size,0);
  writeMemory("a",[{period:"malformed",accepted:true}]);
  assert.equal(readMemory("a"),null);
});

test("unavailable local storage does not prevent a review", t => {
  Object.defineProperty(globalThis,"localStorage",{configurable:true,get(){throw new Error("blocked")}});
  t.after(()=>delete globalThis.localStorage);
  assert.equal(readMemory("a"),null);
  assert.equal(writeMemory("a",[]),false);
});

test("server snapshots must belong to this account and respect the memory limit", () => {
  const vote = {period:"night", accepted:true};
  const state = {userId:"a", version:"revision", enabled:true, votes:[vote]};
  assert.equal(validMemory(state,"a"),true);
  assert.equal(validMemory(state,"b"),false);
  assert.equal(validMemory({...state,version:null},"a"),false);
  assert.equal(validMemory({...state,enabled:false},"a"),false);
  assert.equal(validMemory({...state,votes:Array(21).fill(vote)},"a"),false);
  assert.equal(validMemory({...state,votes:[{period:"day",accepted:true}]},"a"),false);
  assert.equal(validMemory({...state,version:null,enabled:false,votes:[]},"a"),true);
});

test("updates carry the account and revision but no task text or calendar IDs", () => {
  const state = {userId:"a",version:"r1",enabled:true,votes:[{period:"night",accepted:false}]};
  const vote = {period:"afternoon",accepted:true,slot_id:"123",title:"private"};
  assert.deepEqual(memoryRequest(state,"append",[vote]), {
    expectedUserId:"a",version:"r1",action:"append",votes:[{period:"afternoon",accepted:true}],
  });
  assert.deepEqual(memoryRequest(state,"disable").votes,[]);
});
