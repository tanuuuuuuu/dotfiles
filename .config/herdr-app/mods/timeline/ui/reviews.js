// レビューのモードの部品: 2 つの段（To do・Waiting）の見出しと、その行の並び（reviews）。
// どの段に入るか・並び・待ちの日数は reviews.js の board が決めたものを見るだけ（ここで項目を判定しない）。
// ここで決めるのは、やることの言葉と見た目だけ（KINDS）。
// 行は、どこを押しても、その PR を普段のブラウザで開く（controls.js の clickable）
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { MAX } from "../reviews.js";
import {
  PROSE, FONT, ROW, HEAD_H, HEAD_GAP, INFO_PAD, INFO_GAP, MARK, RING, GRID, FACE, FACE_RING, FACE_MAX, FACE_MORE_GAP, SCROLL_W, ROWS_PB,
  DO_W, REPO_W, FLOW_W, CI_W, DIFF_W, WAIT_W, COLS_H, SECTION_GAP, FLOW_GAP, VERDICT, VERDICT_GAP, PENDING, ARROW_W, colors,
} from "../look.js";
import { clickable } from "./controls.js";

const ARROW = "mods/timeline/arrow-right.svg", CHECK = "mods/timeline/check.svg", CROSS = "mods/timeline/cross.svg";

// やること（reviews.js の kind）ごとの、言葉と見た目。
//   color  印の色（look.js の colors の名前。無ければ薄い灰色）
//   tint   言葉にも、その色を付ける（直す・マージする）
//   ring   印を輪にする（いますぐ人を待たせてはいないもの）
//   quiet  行を控えめにする（題名と言葉を薄くする: 返事待ちと下書き）
const KINDS = {
  review: { label: "レビューする", color: "review" },
  fix: { label: "直す", color: "bad", tint: true },
  merge: { label: "マージする", color: "good", tint: true },
  ask: { label: "依頼する", ring: true },
  finish: { label: "仕上げる", ring: true, quiet: true },
  wait: { label: "返事待ち", color: "review", ring: true, quiet: true },
};
// レビュアーの判定の言葉（カーソルを乗せたときに出す）
const VERDICTS = { approved: "承認", changes: "修正依頼", commented: "コメントのみ", pending: "返事待ち" };

// 行の頭の印
function mark(t, k) {
  const color = k.color ? colors(t)[k.color] : t.dim, dot = div().w(MARK).h(MARK).rounded(MARK / 2).flex_none();
  return k.ring ? dot.border(RING).border_color(color) : dot.bg(color);
}

// 顔（丸アイコン）。画像がまだ無い人とチームは、頭文字の丸（画像は view.avatars が用意する）。
// 自分の顔は、明るい縁で囲む（どの行でも、自分が矢印のどちら側にいるかが目に入るように）。
// 縁のぶんの場所は、誰の顔にも取る（自分かどうかで、並びがずれないように）
function face(view, t, p, self) {
  const path = p.team || !p.login ? null : view.avatars.path(p.login);
  const pic = path ? image(path).size(FACE).rounded(FACE / 2)
    : div().size(FACE).rounded(FACE / 2).bg(t.raised).flex().items_center().justify_center().text_size(FONT.tiny).text_color(t.muted).child((p.login ?? "?").slice(0, 1).toUpperCase());
  return div().flex_none().p(FACE_RING).rounded(FACE / 2 + FACE_RING).when(self, (el) => el.bg(t.foreground)).child(pic);
}

const arrow = (t) => svg(ARROW).size(ARROW_W).text_color(t.dim);
const dot = () => div().w(PENDING).h(PENDING).rounded(PENDING / 2).flex_none();

// レビュアーの判定の印: 承認は緑のチェック、修正依頼は赤のバツ、コメントだけは灰色の点、まだ返事が無ければ灰色の輪
function verdict(t, v) {
  const c = colors(t);
  if (v === "approved") return svg(CHECK).size(VERDICT).text_color(c.good);
  if (v === "changes") return svg(CROSS).size(VERDICT).text_color(c.bad);
  return v === "commented" ? dot().bg(t.dim) : dot().border(RING).border_color(t.dim);
}

// 「作成者 → レビュアー」の列。矢印はいつも右向きで、PR を出した人から、レビューする人へ。
// 自分に来ている依頼は「作成者 → 自分」、自分が出した PR は「自分 → レビュアー（判定の印つき）」になる。
// レビュアーは FACE_MAX 人まで並べ、残りは「+2」。カーソルを乗せると、名前と判定を出す
function flow(view, t, item) {
  const me = view.reviews.me?.login;
  const shown = item.reviewers.slice(0, FACE_MAX), more = item.reviewers.length - shown.length;
  const name = (r) => `${r.team ? "チーム " : "@"}${r.login}${item.mine ? `（${VERDICTS[r.verdict] ?? ""}）` : ""}`;
  const names = `${item.author ? `@${item.author.login}` : "?"} → ${item.reviewers.length ? item.reviewers.map(name).join("  ") : "レビュアーなし"}`;
  return h_flex().id(`flow-${item.id}`).w(FLOW_W).flex_none().gap(FLOW_GAP).items_center().tooltip(names)
    .when(Boolean(item.author), (el) => el.child(face(view, t, item.author, item.author.login === me)))
    .child(arrow(t))
    .children(shown.map((r) => h_flex().flex_none().gap(VERDICT_GAP).items_center()
      .child(face(view, t, r, !r.team && r.login === me))
      .when(item.mine, (el) => el.child(verdict(t, r.verdict)))))
    .when(more > 0, (el) => el.child(div().ml(FACE_MORE_GAP).text_size(FONT.tiny).text_color(t.muted).child(`+${more}`)))
    .when(!item.reviewers.length, (el) => el.child(div().font_family(PROSE).text_size(FONT.small).text_color(t.dim).child("未依頼")));
}

// CI の列: 通過・失敗・実行中。チェックの無い PR は「–」
function ci(t, state) {
  const c = colors(t), cell = h_flex().w(CI_W).flex_none().gap(FLOW_GAP).items_center().font_family(PROSE).text_size(FONT.small);
  if (state === "pass") return cell.child(svg(CHECK).size(VERDICT).text_color(c.good)).child(div().text_color(t.muted).child("通過"));
  if (state === "fail") return cell.child(svg(CROSS).size(VERDICT).text_color(c.bad)).child(div().text_color(c.bad).child("失敗"));
  if (state === "running") return cell.child(dot().bg(c.warn)).child(div().text_color(t.muted).child("実行中"));
  return cell.child(div().text_color(t.dim).child("–"));
}

// 1 行（row は reviews.js の board の行: { item, days, long }）
function line(view, t, row) {
  const { item, days, long } = row, k = KINDS[item.kind] ?? KINDS.ask, c = colors(t);
  const wait = days == null ? "–" : days === 0 ? "今日" : `${days}日`;
  return clickable(view, t, `review-${item.id}`, item, h_flex().h(ROW).px(INFO_PAD).gap(INFO_GAP).items_center()
    .child(h_flex().w(DO_W).flex_none().gap(INFO_GAP).items_center()
      .child(mark(t, k))
      .child(div().flex_none().font_family(PROSE).text_size(FONT.medium).text_color(k.tint ? c[k.color] : k.quiet ? t.muted : t.foreground).child(k.label))
      .when(Boolean(item.team), (el) => el.child(div().id(`team-${item.id}`).min_w(0).truncate().font_family(PROSE).text_size(FONT.tiny).text_color(t.dim)
        .tooltip(`チーム ${item.team} 宛ての依頼`).child("チーム"))))
    .child(div().flex_1().min_w(0).truncate().font_family(PROSE).text_color(k.quiet ? t.muted : t.foreground).child(item.title))
    .child(div().w(REPO_W).flex_none().truncate().text_size(FONT.small).text_color(t.dim).child(item.ref))
    .child(flow(view, t, item))
    .child(ci(t, item.ci))
    .child(h_flex().w(DIFF_W).flex_none().gap(FLOW_GAP).justify_end().text_size(FONT.small)
      .child(div().text_color(c.good).child(`+${item.add}`))
      .child(div().text_color(c.bad).child(`−${item.del}`)))
    .child(h_flex().w(WAIT_W).flex_none().justify_end().font_family(PROSE).text_size(FONT.medium)
      .child(div().text_color(days == null ? t.dim : long ? c.warn : t.muted).when(long, (el) => el.font_semibold()).child(wait))));
}

// 段の見出し（To do・Waiting）と件数。main は上の段か（件数を目立つ色にする）
function heading(t, title, count, main) {
  return h_flex().h(HEAD_H).flex_none().gap(HEAD_GAP).items_center()
    .child(div().flex_none().text_size(FONT.label).font_semibold().text_color(main ? t.foreground : t.muted).child(title))
    .child(div().flex_none().text_size(FONT.medium).font_semibold().text_color(!count ? t.dim : main ? colors(t).warn : t.muted).child(String(count)));
}

// 列の見出し。first はいちばん左の列の名前（上の段は「やること」、下の段は「状態」）。幅は行と同じ
function columns(t, first) {
  const head = (label) => div().font_family(PROSE).text_size(FONT.small).text_color(t.muted).child(label);
  return h_flex().h(COLS_H).flex_none().px(INFO_PAD).gap(INFO_GAP).items_center().border_b(GRID).border_color(t.input)
    .child(head(first).w(DO_W).flex_none())
    .child(head("タイトル").flex_1().min_w(0))
    .child(head("リポジトリ").w(REPO_W).flex_none())
    .child(head("作成者 → レビュアー").w(FLOW_W).flex_none())
    .child(head("CI").w(CI_W).flex_none())
    .child(h_flex().w(DIFF_W).flex_none().justify_end().child(head("差分")))
    .child(h_flex().w(WAIT_W).flex_none().justify_end().child(head("待ち")));
}

// 顔と矢印の読み方（上の段の見出しの右に置く）。自分が誰か分かるまでは出さない
function legend(view, t) {
  const me = view.reviews.me;
  if (!me?.login) return null;
  const someone = () => div().flex_none().p(FACE_RING).child(div().size(FACE).rounded(FACE / 2).bg(t.dim)); // 自分ではない誰か（下地に埋もれない濃さの丸）
  const entry = (parts, text) => h_flex().flex_none().gap(FLOW_GAP).items_center().children(parts)
    .child(div().font_family(PROSE).text_size(FONT.small).text_color(t.muted).child(text));
  return h_flex().flex_none().gap(HEAD_GAP * 2).items_center()
    .child(entry([someone(), arrow(t), face(view, t, me, true)], "自分に来た依頼"))
    .child(entry([face(view, t, me, true), arrow(t), someone()], "自分が出した PR"));
}

// レビューのモードの中身。b は reviews.js の board（{ todo, waiting }）。
// スクロールする場所は、右へ SCROLL_W だけ広げる（タイムラインの行の並びと同じ。スクロールバーが行に被らないように）
export function reviews(view, t, b) {
  const quiet = (text) => div().h(ROW).px(INFO_PAD).flex().items_center().font_family(PROSE).text_color(t.dim).child(text);
  const lines = (rows, none) => (rows.length ? rows.map((row) => line(view, t, row)) : [quiet(none)]);
  const key = legend(view, t);
  return div().flex_1().min_h(0).mr(-SCROLL_W)
    .child(div().id("review-rows").size_full().overflow_y_scrollbar()
      .child(v_flex().w_full().pb(ROWS_PB).pr(SCROLL_W)
        .child(heading(t, "To do", b.todo.length, true).child(div().flex_1()).when(Boolean(key), (el) => el.child(key)))
        .child(columns(t, "やること"))
        .children(lines(b.todo, "いま、やることはありません"))
        .child(heading(t, "Waiting", b.waiting.length, false).mt(SECTION_GAP))
        .child(columns(t, "状態"))
        .children(lines(b.waiting, "返事を待っている PR はありません"))
        .when(Boolean(view.reviews.cut), (el) => el.child(quiet(`件数が多いので、来ている依頼・自分の PR を、それぞれ ${MAX} 件まで出しています`)))));
}
