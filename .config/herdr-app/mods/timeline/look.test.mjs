// node --test look.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { blend, colors } from "./look.js";

test("色を下地に混ぜる", () => {
  assert.equal(blend("#ffffff", "#000000", 0.5), "#808080");
  assert.equal(blend("#6ca4f8", "#1e2024", 1), "#6ca4f8");
  assert.equal(blend("#6ca4f8", "#1e2024", 0), "#1e2024");
  // 透明度つきの色は、そのぶん薄く混ぜる（80 = 約 50%）
  assert.equal(blend("#ffffff80", "#000000", 0.5), "#404040");
  // 読めない形の色は、そのまま返す
  assert.equal(blend("rgb(1,2,3)", "#000000", 0.5), "rgb(1,2,3)");
});

test("担当外の親の色は、透けない", () => {
  const t = { ansi1: "#f78166", ansi2: "#56d364", ansi3: "#e3b341", ansi4: "#6ca4f8", muted: "#959698", dim: "#646668", foreground: "#eeeeef", popover: "#1e2024" };
  const c = colors(t);
  for (const name of ["doing", "todo", "late"]) assert.match(c.away(name), /^#[0-9a-f]{6}$/);
  assert.match(c.awayRing, /^#[0-9a-f]{6}$/);
});
