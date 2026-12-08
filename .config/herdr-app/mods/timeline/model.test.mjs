// node --test model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { stateOf, layout, spotlight, plan } from "./model.js";
import { tree } from "./tree.js";

const item = (over) => ({ id: "x", project: "A", title: "t", pr: false, start: null, end: null, ...over });
const now = "2026-12-08";
const pick = (s) => [s.kind, s.late, s.drawn, s.bar, s.dates];
const away = (over) => stateOf(item({ outside: true, closed: false, ...over }), now);

test("項目の状態: 自分の担当分", () => {
  // 進行中（青）・まだ始めていない（灰）
  assert.deepEqual(pick(stateOf(item({ doing: true, start: "2026-12-01", end: "2026-12-31" }), now)), ["doing", false, true, "doing", "check"]);
  assert.deepEqual(pick(stateOf(item({ doing: false, start: "2026-12-01", end: "2026-12-31" }), now)), ["todo", false, true, "todo", "check"]);
  // 期限切れは、進行中でも赤。今日が期限なら、まだ切れていない
  assert.deepEqual(pick(stateOf(item({ doing: true, start: "2026-11-01", end: "2026-12-07" }), now)), ["doing", true, true, "late", "check"]);
  assert.equal(stateOf(item({ end: now }), now).late, false);
  // 期限なし: 棒は描かない。期間の欄は「？」で目立たせる
  assert.deepEqual(pick(stateOf(item({ doing: true, start: "2026-12-01" }), now)), ["doing", false, false, "doing", "check"]);
  // 開始日なし: 棒は描く（枠だけにするかは axis.js の bar の noStart）
  assert.deepEqual(pick(stateOf(item({ end: "2026-12-31" }), now)), ["todo", false, true, "todo", "check"]);
  assert.equal(stateOf(item({}), now).outside, false);
});

test("項目の状態: 子イシューを束ねるだけの項目は、期限の「？」を出さない", () => {
  const sub = { total: 10, done: 8 };
  // 日付が 1 つも無ければ空ける。開始日だけ入っていれば、入れ物ではないので、期限を「？」で目立たせる
  assert.equal(stateOf(item({ sub }), now).dates, "blank");
  assert.equal(stateOf(item({ sub, start: "2026-12-01" }), now).dates, "check");
  // 期限が入っていれば、ふつうの項目と同じ（開始日が無ければ「？」、期限切れなら赤）
  assert.equal(stateOf(item({ sub, end: "2026-12-31" }), now).dates, "check");
  // 子イシューの無い項目は、今までどおり「？」で目立たせる
  assert.equal(stateOf(item({}), now).dates, "check");
});

test("項目の状態: つなぎの行（自分の担当ではない親）", () => {
  // 閉じた親: 緑。期限を過ぎていても期限切れとはしない。日付はそのまま出す
  const closed = stateOf(item({ outside: true, closed: true, start: "2026-01-01", end: "2026-01-31" }), now);
  assert.deepEqual(pick(closed), ["done", false, true, "done", "plain"]);
  assert.equal(closed.outside, true);
  // 日付の無い閉じた親: 棒も日付も出さない
  assert.deepEqual(pick(stateOf(item({ outside: true, closed: true }), now)), ["done", false, false, "done", "blank"]);
  assert.equal(closed.away, false);
  // 開いている担当外の親: その親の Status の色（進行中は青、それ以外は灰）で棒を描き、薄くする（away）。日付は目立たせずに出す
  assert.deepEqual(pick(away({ doing: true, start: "2026-12-01", end: "2026-12-31" })), ["doing", false, true, "doing", "quiet"]);
  assert.deepEqual(pick(away({ doing: false, start: "2026-12-01", end: "2026-12-31" })), ["todo", false, true, "todo", "quiet"]);
  assert.equal(away({ end: "2026-12-31" }).away, true);
  // 期限を過ぎていれば赤。期限が無ければ棒は描かない（「？」は出さない）。日付が 1 つも無ければ空ける
  assert.deepEqual(pick(away({ doing: true, start: "2026-01-01", end: "2026-01-31" })), ["doing", true, true, "late", "quiet"]);
  assert.deepEqual(pick(away({ start: "2026-12-01" })), ["todo", false, false, "todo", "quiet"]);
  assert.deepEqual(pick(away({})), ["todo", false, false, "todo", "blank"]);
});

test("項目の状態: 親（子を持つ行）は控えめに見せる", () => {
  const look = (s) => [s.parent, s.title, s.shape];
  // タスク（子を持たない行）: 濃い文字、太い棒。parent を渡さなければタスクとして扱う
  assert.deepEqual(look(stateOf(item({ doing: true, end: "2026-12-31" }), now)), [false, "foreground", "thick"]);
  assert.deepEqual(look(stateOf(item({ doing: true, end: "2026-12-31" }), now, false)), [false, "foreground", "thick"]);
  // 自分の親: 薄い文字、細い棒。それ以外（色・期間の欄の出し方）はタスクと同じ
  const mine = stateOf(item({ doing: true, start: "2026-11-01", end: "2026-12-07" }), now, true);
  assert.deepEqual(look(mine), [true, "muted", "thin"]);
  assert.deepEqual(pick(mine), ["doing", true, true, "late", "check"]);
  // 閉じた親: 薄い文字、細い棒
  assert.deepEqual(look(stateOf(item({ outside: true, closed: true, end: "2026-01-31" }), now, true)), [true, "muted", "thin"]);
  // 開いている担当外の親: いちばん薄い文字、細い棒
  assert.deepEqual(look(stateOf(item({ outside: true, closed: false, end: "2026-12-31" }), now, true)), [true, "dim", "thin"]);
});

test("幅の割り振り: 広い画面と狭い画面", () => {
  // 広い画面: 題名の欄は上限（560）まで、注意の一覧は 4 列（460px の列が、すき間ごと入るだけ）
  assert.deepEqual(layout(2040), { inner: 2000, info: 520, left: 520 + 132 + 12, chart: 2000 - 520 - 132 - 12, cols: 4 });
  assert.equal(layout(3000).info, 560);
  // 狭い画面: 題名の欄は下限（340）、棒の場所も最低 120 は取る、一覧は 1 列
  assert.deepEqual(layout(500), { inner: 460, info: 340, left: 484, chart: 120, cols: 1 });
  // 幅がまだ分からないとき（0）は 1200 とみなす
  assert.deepEqual(layout(0), layout(1200));
});

test("薄くしない項目", () => {
  const mine = (id, over) => item({ id, issue: id, title: id, parents: [], ...over });
  const items = [mine("p"), mine("k", { parents: [{ issue: "p" }] }), mine("solo")];
  const open = tree(items), folded = tree(items, new Set(["p"]));
  const hits = (...ids) => ids.map((id) => ({ item: { id }, why: "" }));
  // 注意を押していないときは、薄くしない
  assert.equal(spotlight(open, hits("solo"), false), null);
  // 当たる行があるとき: 当たった項目だけ
  assert.deepEqual([...spotlight(open, hits("solo"), true)], ["solo"]);
  // たたんだ中にだけ当たる項目があるときも、薄くする（たたんだ親の行は、plan が warn にして薄くしない）
  assert.deepEqual([...spotlight(folded, hits("k"), true)], ["k"]);
  // 当たる項目が 1 つも無いときは、薄くしない
  assert.equal(spotlight(open, hits(), true), null);
  assert.equal(spotlight(open, hits("elsewhere"), true), null);
});

test("組み立てに使う値: たたんだ中に当たる行は薄くせず、warn を付ける", () => {
  const mine = (id, over) => item({ id, issue: id, title: id, parents: [], doing: false, moved: now, progress: null, entered: false, sub: null, blockers: [], ...over });
  const s = {
    projects: [{ name: "見本" }, { name: "見本 2" }], only: null,
    items: { "見本": [mine("p", { end: "2026-12-31" }), mine("k", { parents: [{ issue: "p" }] })], "見本 2": [mine("solo", { end: "2026-12-20" })] },
    errors: { "見本 2": "読めませんでした" }, loading: new Set(),
    months: "6m", folded: new Set(["p"]), pick: "undated", spot: true, limits: {}, daysOff: [], width: 1240,
  };
  const p = plan(s, now);
  assert.equal(p.many, true);
  assert.deepEqual(p.rows.map((r) => [r.item.id, r.warn, r.faded]), [["solo", false, true], ["p", true, false]]);
  assert.deepEqual(p.parents, ["p"]);
  // たたんだ親（p）の行には、中のタスクのうち期限のあるものの棒を重ねる。k は期限が無いので載らない
  assert.deepEqual(p.rows.map((r) => r.rollup.length), [0, 0]);
  const dated = plan({ ...s, items: { ...s.items, "見本": [...s.items["見本"], mine("k2", { end: "2026-12-25", doing: true, parents: [{ issue: "p" }] })] } }, now);
  const folded = dated.rows.find((r) => r.item.id === "p");
  assert.deepEqual(folded.rollup.map((t) => [t.id, t.state.shape, t.state.bar, t.bar.noStart]), [["k2", "thick", "doing", true]]);
  // 開いている親には載せない（タスクは自分の行に出ている）
  assert.deepEqual(plan({ ...s, folded: new Set() }, now).rows.map((r) => r.rollup.length), [0, 0, 0]);
  assert.deepEqual(p.rows.map((r) => r.state.parent), [false, true]); // 子を持つ行は、たたんでいても親
  assert.deepEqual(p.rows.map((r) => [r.state.shape, r.state.title]), [["thick", "foreground"], ["thin", "muted"]]);
  // 注意の一覧は、親でも親として扱わない（題名は濃い文字、棒は太い棒のまま）
  const asParent = plan({ ...s, pick: "done", items: { ...s.items, "見本": [mine("p", { sub: { total: 1, done: 1 } }), mine("k", { parents: [{ issue: "p" }] })] } }, now);
  assert.deepEqual(asParent.columns.flat().map((h) => [h.item.id, h.state.parent, h.state.title, h.state.shape]), [["p", false, "foreground", "thick"]]);
  assert.equal(p.allFolded, true);
  assert.deepEqual(p.failed, [{ name: "見本 2", error: "読めませんでした" }]);
  assert.equal(p.blank, false);
  assert.equal(p.rows[0].bar.noStart, true);
  // 1 つに絞ると、プロジェクトの名前の列は出さない
  assert.equal(plan({ ...s, only: "見本" }, now).many, false);
  // 子を持つ行が 1 つでもあれば、開閉の三角の場所を全行で取る。1 つも無い一覧（見本 2 だけ）では取らない
  assert.equal(p.nested, true);
  assert.deepEqual(p.rows.map((r) => r.nested), [true, true]);
  const flat = plan({ ...s, only: "見本 2" }, now);
  assert.equal(flat.nested, false);
  assert.deepEqual(flat.rows.map((r) => r.nested), [false]);
});

test("組み立てに使う値: 掴めるのは自分の担当の行だけ。引いている行は、引いたぶんの日付で描く", () => {
  const mine = (id, over) => item({ id, issue: id, title: id, project: "見本", parents: [], doing: false, moved: now, progress: null, entered: false, sub: null, blockers: [], ...over });
  const s = {
    projects: [{ name: "見本" }], only: null, errors: {}, loading: new Set(),
    items: { "見本": [mine("p", { start: "2026-12-01", end: "2026-12-31" }), mine("k", { start: "2026-12-10", end: "2026-12-20", parents: [{ issue: "p" }] }), mine("none")] },
    months: "3m", folded: new Set(), pick: "undated", spot: false, limits: {}, daysOff: [], width: 1240,
    targets: { "見本": { project: "P", start: "S", end: "E" } },
  };
  const whats = (p) => Object.fromEntries(p.rows.map((r) => [r.item.id, r.grips.map((g) => g.what)]));
  // 親（p）もタスク（k）も、棒の端と中を掴める。棒の無い行（none）は、行の幅いっぱいで日付を入れる
  const all = { p: ["start", "move", "end"], k: ["start", "move", "end"], none: ["create"] };
  assert.deepEqual(whats(plan(s, now)), all);
  assert.deepEqual(plan(s, now).rows.find((r) => r.item.id === "none").grips, [{ what: "create", left: 0, width: plan(s, now).box.chart }]);
  // たたんだ親は掴めない（中のタスクの棒を重ねているので）
  assert.deepEqual(whats(plan({ ...s, folded: new Set(["p"]) }, now)), { p: [], none: ["create"] });
  // つなぎの行（担当外の親）は掴めない
  const lent = plan({ ...s, items: { "見本": [mine("k", { end: "2026-12-20", parents: [{ issue: "o", title: "親", end: "2026-12-31", closed: false }] })] } }, now);
  assert.deepEqual(lent.rows.map((r) => [r.item.outside === true, r.grips.length > 0]), [[true, false], [false, true]]);
  // 読み直している間も掴める（開いた直後から変えられるように）
  assert.deepEqual(whats(plan({ ...s, loading: new Set(["見本"]) }, now)), all);
  // 保存先が分からない間・保存している間は、どれも掴めない
  for (const over of [{ targets: {} }, { targets: undefined }, { saving: true }]) {
    assert.deepEqual(whats(plan({ ...s, ...over }, now)), { p: [], k: [], none: [] });
  }
  // 期間の欄の日付を打てる行: 掴める行と同じ決まりだが、たたんだ親も打てる（日付の欄は、どの行のものか紛れないので）
  const typables = (p) => Object.fromEntries(p.rows.map((r) => [r.item.id, r.typable]));
  assert.deepEqual(typables(plan(s, now)), { p: true, k: true, none: true });
  assert.deepEqual(typables(plan({ ...s, folded: new Set(["p"]) }, now)), { p: true, none: true });
  assert.deepEqual(lent.rows.map((r) => r.typable), [false, true]);
  for (const over of [{ targets: {} }, { targets: undefined }, { saving: true }]) {
    assert.deepEqual(typables(plan({ ...s, ...over }, now)), { p: false, k: false, none: false });
  }
  // 打っている日付は、その行にだけ渡す
  const typing = { id: "k", project: "見本", which: "end", text: "", bad: false };
  assert.deepEqual(plan({ ...s, typing }, now).rows.map((r) => r.typing), [null, typing, null]);
  // 棒の無い行を引いている間: 引いたぶんの棒を描く。元の位置は無いので、枠は出さない
  {
    const made = plan({ ...s, drag: { id: "none", what: "create", moved: true, now: { start: "2026-12-10", end: "2026-12-12" } } }, now).rows.find((r) => r.item.id === "none");
    assert.deepEqual([made.state.drawn, made.ghost, made.grips.map((g) => g.what)], [true, null, ["create"]]);
  }
  // 引いている間: その行は引いたぶんの日付と棒、元の位置は ghost。項目そのものと行の順は変えない
  const drag = { id: "k", what: "end", moved: true, now: { start: "2026-12-10", end: "2027-01-15" } };
  const p = plan({ ...s, drag }, now), k = p.rows.find((r) => r.item.id === "k"), still = plan(s, now).rows.find((r) => r.item.id === "k");
  assert.equal(k.item.end, "2027-01-15");
  assert.equal(s.items["見本"][1].end, "2026-12-20");
  assert.deepEqual(k.ghost, still.bar);
  assert.ok(k.bar.width > still.bar.width);
  assert.deepEqual(p.rows.map((r) => r.item.id), plan(s, now).rows.map((r) => r.item.id));
  assert.deepEqual(whats(p), { p: [], k: ["end"], none: [] });
  assert.equal(k.grips[0].width, p.box.chart);
  // 掴んだだけで動かしていない間は、何も変えない
  assert.deepEqual(plan({ ...s, drag: { ...drag, moved: false, now: null } }, now).rows.map((r) => [r.item.end, r.ghost]), plan(s, now).rows.map((r) => [r.item.end, r.ghost]));
});
