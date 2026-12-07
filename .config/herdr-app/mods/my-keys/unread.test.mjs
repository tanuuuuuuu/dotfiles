// node --test unread.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextUnread } from "./unread.js";

const a = (address, status, focused = false) => ({ address, status, focused });

test("入力待ちを、終わったものより先に選ぶ", () => {
  assert.equal(nextUnread([a("t1", "working", true), a("t2", "done"), a("t3", "blocked")]).address, "t3");
});

test("入力待ちを見ている間にもう一度押すと、次の対象へ進む", () => {
  const list = [a("t1", "blocked", true), a("t2", "blocked"), a("t3", "done")];
  assert.equal(nextUnread(list).address, "t2");
  assert.equal(nextUnread([a("t1", "blocked"), a("t2", "blocked", true), a("t3", "done")]).address, "t3");
  assert.equal(nextUnread([a("t1", "blocked"), a("t2", "blocked"), a("t3", "done", true)]).address, "t1");
});

test("対象が無い、または見ているものだけなら null", () => {
  assert.equal(nextUnread([a("t1", "working", true), a("t2", "idle")]), null);
  assert.equal(nextUnread([a("t1", "blocked", true), a("t2", "working")]), null);
  assert.equal(nextUnread([]), null);
});
