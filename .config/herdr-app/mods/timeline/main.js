// 自分が担当している GitHub Projects の項目を、期限の早い順のタイムラインで見せる全体表示。
// 上に「注意」（期限なし・期限切れ・動きなし・遅れ気味・ブロック中・閉じ忘れ。判定は checks.js の checks）、
// 下に開始〜期限の横棒を並べる。注意の種類を選ぶと、上にその項目と理由が出て、下では当たらない行が薄くなる
// （開いた直後は薄くしない。同じボタンをもう一度押すと、薄くするのをやめる）。
// 下は親子の並び: 親イシューの下に子を字下げする。期限の無いものも棒なしで出す。
// 子を持つ行は、行頭の三角でたたんだり開いたりできる（たたんだ行は覚えておく）。
// 列の見出し「タイトル」の左の三角は、全部まとめての開閉。
//
// - どのプロジェクトを出すかは、開いたときのスペースのフォルダで決まる（projects.js の scope）。
//   プロジェクトが名指ししているフォルダならそのプロジェクトだけ、それ以外（Private など）は全部。
//   複数出しているときは、見出しのボタンで 1 つに絞れる（開き直すと「すべて」に戻る）。
// - プロジェクトの一覧・日付のフィールド名・絞り込みは ~/.config/herdr-timeline.json に書く
//   （組織名が入るので、公開している dotfiles には置かない。書き方は config.example.json）。
//   判定のしきい値（何日で「動きなし」か、など）も同じファイルの limits で変えられる。
//   祝日ではない休み（年末年始など）は daysOff に書く: "12-29" は毎年その日、"2027-08-13" はその日だけ。
// - 読むのは gh（本人のログイン）。前回の結果を覚えておいてすぐ出し、開くたびに裏で読み直す。
//   右上のボタン（いつの時点のデータか＋更新の印）を押すと、その場で読み直す。
// - 行を押すと、そのイシューを普段のブラウザで開く。日付はそこで直す。見るだけの画面。
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings, home, exec, focused, shared, readTextFile, checking } from "herdr";
import { today, period } from "./dates.js";
import { args, page, shape } from "./github.js";
import { scope, folderName, label } from "./projects.js";
import { checks } from "./checks.js";
import { tree } from "./tree.js";
import { span, scale, bar } from "./axis.js";

const CONFIG = () => `${home()}/.config/herdr-timeline.json`;
const PROSE = "Hiragino Sans"; // 既定の UI 書体は日本語を持たない
const PAD = 20, ROW = 26, GAP = 12;
// 題名の欄の幅（全行で同じ。棒の左端をそろえる）。広い画面では題名を長く出し、狭い画面では棒の場所を残す
const infoWidth = (inner) => Math.round(Math.min(560, Math.max(340, inner * 0.26)));
const DATE_W = 132;  // 「26/12/01 – 26/12/19」の欄
const COL_MIN = 460; // 「注意」の一覧の、列の最小幅
const LIST_MAX = 8;  // 「注意」の一覧の高さの上限（行数）。超えたら、その中でスクロールする
const RANGES = [["1m", "1か月"], ["3m", "3か月"], ["6m", "半年"], ["1y", "1年"], ["all", "全期間"]]; // 中身は axis.js の span
const STORE_RANGE = "timeline.months";
const STORE_FOLDED = "timeline.folded"; // たたんだ行（イシューの ID の並び）
const OLD_RANGES = { 3: "3m", 6: "6m", 0: "all" }; // 前は月数で覚えていた
const INDENT = 18;   // 子 1 段ぶんの字下げ
const FOLD_W = 14, FOLD_GAP = 3; // 開閉の三角の場所の幅と、その右の印までのすき間
// 色の意味（1 色 1 意味）: 青 = 進行中 / 灰 = まだ始めていない / 緑 = 完了（閉じた親）/ 赤 = 期限切れ / 黄 = 注意（入れ忘れ・理由・件数）/ 紫 = 今日。
// 紫はテーマに無いので、GitHub の紫を直に書く。ほかはテーマの色の名前で指す
const TODAY = "#a371f7";
const CORNER = 16;   // 右上の角に置く更新の表示の、上と右の空き
const AXIS_H = 42;   // 横軸の見出しの高さ（月の名前と日の数字の 2 段）
const cacheKey = (p) => `timeline.items:${p.owner}/${p.number}`;

// herdr-app check のときだけ使う見本（GitHub へは問い合わせない。データがある状態の描画まで検査させるため）
const SAMPLE = {
  projects: [{ name: "見本", owner: "example", number: 1, folders: ["見本のフォルダ"] }, { name: "見本 2", owner: "example", number: 2 }],
  items: [
    { id: "1", project: "見本", title: "期限のある項目", ref: "repo#1", url: null, pr: false, status: "進行中", doing: true, start: "2000-01-01", end: "2999-01-01",
      issue: "I1", parents: [{ issue: "I0", title: "担当外の親", ref: "repo#0", url: null, closed: true }],
      progress: 0, entered: false, sub: { total: 2, done: 2 }, moved: "2000-01-01", blockers: [{ ref: "repo#9", title: "先にやるもの" }] },
    { id: "2", project: "見本 2", title: "開始日のない項目", ref: "repo#2", url: null, pr: false, status: "未着手", doing: false, start: null, end: "2000-01-01",
      progress: null, entered: false, sub: null, moved: null, blockers: [] },
    { id: "3", project: "見本", title: "期限のない項目", ref: "repo#3", url: null, pr: true, status: "進行中", doing: true, start: null, end: null,
      issue: "I3", parents: [{ issue: "I1" }],
      progress: null, entered: false, sub: null, moved: null, blockers: [] },
  ],
};

export default class Timeline extends View {
  init(_props, cx) {
    this.folder = folderName(shared("space-folders")?.[""], focused()?.space);
    this.projects = null;      // 出すプロジェクト。設定を読むまで null
    this.items = {};           // プロジェクトの名前 → 項目
    this.at = {};              // プロジェクトの名前 → 読んだ時刻（ms）
    this.errors = {};          // プロジェクトの名前 → 読めなかった理由
    this.loading = new Set();
    this.problem = null;       // 設定が読めないとき
    this.limits = {};          // 判定のしきい値（設定の limits。無ければ checks.js の既定）
    this.daysOff = [];         // 祝日ではない休みの日（設定の daysOff）
    this.pick = "undated";     // 上に出している注意の種類
    this.only = null;          // 1 つに絞っているプロジェクトの名前（null は、出せるもの全部）
    this.folded = new Set();   // たたんでいる行（tree の key）。何も覚えていなければ、全部開く
    try { this.folded = new Set(JSON.parse(localStorage.getItem(STORE_FOLDED) ?? "[]")); } catch { /* 壊れていたら、全部開いた状態から */ }
    this.spot = false;         // 下のタイムラインで、その種類に当たらない行を薄くするか。ボタンを押すと入り、同じボタンをもう一度押すと切れる
    this.width = 0;
    this.infoW = 400;
    const saved = localStorage.getItem(STORE_RANGE);
    this.months = RANGES.some(([k]) => k === saved) ? saved : OLD_RANGES[saved] ?? "6m";
    if (checking()) {
      this.folded = new Set(["I1"]); // たたんだ行の描き方も検査させる
      this.projects = SAMPLE.projects;
      for (const p of SAMPLE.projects) this.items[p.name] = SAMPLE.items.filter((i) => i.project === p.name);
      return;
    }
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(CONFIG());
        if (text == null) throw new Error(`${CONFIG().replace(home(), "~")} がありません（書き方は mods/timeline/config.example.json）`);
        const config = JSON.parse(text);
        this.limits = config.limits ?? {};
        this.daysOff = config.daysOff ?? [];
        this.projects = scope(config.projects ?? [], this.folder);
        if (!this.projects.length) throw new Error("設定にプロジェクトが 1 つもありません");
      } catch (e) {
        this.problem = String(e?.message ?? e);
        cx.notify();
        return;
      }
      for (const p of this.projects) {
        try {
          const kept = JSON.parse(localStorage.getItem(cacheKey(p)) ?? "null");
          if (kept) { this.items[p.name] = kept.items; this.at[p.name] = kept.at; }
        } catch { /* 壊れた控えは捨てて、読み直しに任せる */ }
      }
      this.reload(cx);
    });
  }

  // 出しているプロジェクトを全部読み直す。読んでいる最中にもう一度呼ばれたら、何もしない
  reload(cx) {
    if (!this.projects || this.loading.size) return;
    for (const p of this.projects) this.loading.add(p.name);
    cx.notify();
    cx.spawn(async (cx) => { await Promise.all(this.projects.map((p) => this.fetch(p).then(() => cx.notify()))); });
  }

  // 1 プロジェクト分を読む。100 件を超えたら続きも読む
  async fetch(p) {
    try {
      const items = [];
      for (let after = null, guard = 0; guard < 20; guard++) {
        const r = await exec("gh", args(p, after), { timeout: 20000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `gh が失敗しました（${r.code}）`);
        const { nodes, next, project } = page(JSON.parse(r.stdout));
        items.push(...nodes.map((n) => shape(p, n, project)));
        if (!next) break;
        after = next;
      }
      this.items[p.name] = items;
      this.at[p.name] = Date.now();
      delete this.errors[p.name];
      localStorage.setItem(cacheKey(p), JSON.stringify({ at: this.at[p.name], items }));
    } catch (e) {
      this.errors[p.name] = String(e?.message ?? e);
    }
    this.loading.delete(p.name);
  }

  // 押した項目を、普段のブラウザ（macOS の既定のブラウザ）で開く。この画面は閉じない（戻ってきて続きを見られるように）
  open(item) {
    if (item.url) exec("open", [item.url]).catch(() => null);
  }

  // たたんでいる行を入れ替えて、覚える
  setFolded(keys, cx) {
    this.folded = new Set(keys);
    localStorage.setItem(STORE_FOLDED, JSON.stringify([...this.folded]));
    cx.notify();
  }

  setRange(months, cx) {
    this.months = months;
    localStorage.setItem(STORE_RANGE, months);
    cx.notify();
  }

  // 状態の印: 進行中は青く塗った丸、閉じた親は緑に塗った丸、それ以外は灰色の輪。
  // 開いているが自分の担当ではない親には、印を出さない（場所だけ空ける）
  mark(t, item) {
    const dot = div().w(8).h(8).rounded(4).flex_none();
    if (item.outside) return item.closed ? dot.bg(t.ansi2) : dot;
    return item.doing ? dot.bg(t.ansi4) : dot.border(1.5).border_color(t.dim);
  }

  // 題名の欄。印・題名・リポジトリと番号（複数のプロジェクトを出しているときは、その名前も）。
  // why は注意の一覧で添える理由（「47日動きなし」など）。depth は親子の並びでの字下げの段数。
  // つなぎの行（outside）は薄い文字にする。閉じた親は緑の印で分かるので文字は添えず、開いている担当外の親には「担当外」と添える
  // row はタイムラインの行のときだけ渡す（tree の行に、warn = たたんだ中に注意の対象がある、を足したもの）。
  // そのときは、印の左に開閉の三角の場所を取り、たたんでいれば隠した件数（+3）を題名の後ろに添える
  info(t, item, many, why, row = null) {
    const depth = row?.depth ?? 0;
    return h_flex().gap(8).items_center().min_w(0)
      .when(depth > 0, (el) => el.child(div().w(depth * INDENT - 8).flex_none()))
      .child(row ? h_flex().flex_none().gap(FOLD_GAP).items_center().child(this.fold(t, row)).child(this.mark(t, item)) : this.mark(t, item))
      .child(div().flex_1().min_w(0).truncate().font_family(PROSE).text_color(item.outside ? t.muted : t.foreground).child(item.title))
      .when(Boolean(row) && row.kids > 0 && !row.open, (el) => el.child(div().flex_none().text_size(11).text_color(row.warn ? t.ansi3 : t.dim).child(`+${row.hidden.length}`)))
      .when(Boolean(item.outside) && !item.closed, (el) => el.child(div().flex_none().font_family(PROSE).text_size(10.5).text_color(t.dim).child("担当外")))
      .when(Boolean(why), (el) => el.child(div().flex_none().font_family(PROSE).text_size(11).text_color(t.ansi3).child(why)))
      .when(item.pr, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child("PR")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(item.ref))
      .when(many, (el) => el.child(div().flex_none().w(84).truncate().font_family(PROSE).text_size(11).text_color(t.muted).child(item.project)));
  }

  // 開閉の三角。子を持つ行だけ押せる（子の無い行は、場所だけ空けて印の位置をそろえる）。
  // 押しても行のクリック（イシューを開く）にはしない
  fold(t, row) {
    const slot = div().w(FOLD_W).h(16).flex_none().flex().items_center().justify_center();
    if (!row.kids) return slot;
    return slot.id(`fold-${row.key}`).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.setFolded(row.open ? [...this.folded, row.key] : [...this.folded].filter((k) => k !== row.key), cx);
      })
      .child(svg(row.open ? "mods/timeline/fold-open.svg" : "mods/timeline/fold-closed.svg").size(11).text_color(t.muted));
  }

  // 見出しの三角: 全部まとめての開閉。各行の三角と同じ列に置く。
  // 全部たたんであれば「▸」で、押すと全部開く。1 つでも開いていれば「▾」で、押すと全部たたむ。
  // 開閉できる行が無ければ、場所だけ空ける
  foldAll(t, parents) {
    const slot = div().w(FOLD_W).h(16).flex_none().flex().items_center().justify_center();
    if (!parents.length) return slot;
    const allFolded = parents.every((k) => this.folded.has(k));
    return slot.id("fold-all").rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(allFolded ? "すべて開く" : "すべて閉じる")
      .on_click((_e, cx) => this.setFolded(allFolded ? [] : parents, cx))
      .child(svg(allFolded ? "mods/timeline/fold-closed.svg" : "mods/timeline/fold-open.svg").size(11).text_color(t.muted));
  }

  clickable(t, id, item, el) {
    return el.id(id).rounded(5).hover((s) => s.bg(t.hover)).cursor_pointer().on_click(() => this.open(item));
  }

  // 注意の種類を選ぶボタンの並び。件数が 0 の種類も同じ場所に出す（並びを動かさない）
  chips(t, all, picked) {
    const chip = (c) => {
      const on = c.key === picked.key, n = c.hits.length;
      return this.option(t, `check-${c.key}`, on,
        (cx) => { this.spot = this.pick === c.key ? !this.spot : true; this.pick = c.key; cx.notify(); }, [
          div().font_family(PROSE).text_size(12).text_color(on ? t.foreground : t.muted).child(c.label),
          div().text_size(11.5).font_semibold().text_color(!n ? t.dim : c.key === "late" ? t.ansi1 : t.ansi3).child(String(n))]);
    };
    return h_flex().h(30).flex_none().gap(10).items_center()
      .child(div().flex_none().font_family(PROSE).text_size(12).font_semibold().text_color(t.muted).child("注意"))
      .child(this.group(t, all.map(chip)))
      .child(div().min_w(0).truncate().font_family(PROSE).text_size(11).text_color(t.dim).child(picked.note));
  }

  // タイムラインに表示する期間を選ぶ行。注意の一覧の下、タイムラインのすぐ上の右側（日付の見出しの上）に置く
  toolbar(t) {
    return h_flex().h(30).flex_none().gap(10).items_center().justify_end()
      .child(div().flex_none().font_family(PROSE).text_size(12).font_semibold().text_color(t.muted).child("表示する期間"))
      .child(this.group(t, RANGES.map(([months, label]) =>
        this.toggle(t, `range-${months}`, label, this.months === months, (cx) => this.setRange(months, cx)))));
  }

  // 選んだ種類の一覧。幅に入るだけ列を作って、上から順に詰める。
  // 高さは「いちばん多い種類」に合わせて決めてある（rows）ので、種類を切り替えても下のタイムラインは動かない
  listing(t, picked, many, cols, rows) {
    const hits = picked.hits, per = Math.max(1, Math.ceil(hits.length / cols));
    const columns = Array.from({ length: cols }, (_, i) => hits.slice(i * per, (i + 1) * per));
    return div().id("timeline-checks").flex_none().h(rows * ROW).mb(10).overflow_y_scrollbar()
      .when(!hits.length, (el) => el.child(div().h(ROW).px(6).flex().items_center().font_family(PROSE).text_color(t.dim).child("当てはまる項目はありません")))
      .when(hits.length > 0, (el) => el.child(h_flex().items_start().gap(GAP * 2)
        .children(columns.map((col) => v_flex().flex_1().min_w(0).children(col.map(({ item, why }) =>
          this.clickable(t, `check-row-${item.id}`, item, h_flex().h(ROW).px(6).items_center().child(this.info(t, item, many, why).flex_1())),
        ))))));
  }

  // どれか 1 つを選ぶボタンの組（プロジェクトの絞り込み・注意の種類・表示する期間）。
  // 押せるものだと分かるよう、組を枠と一段暗い下地で囲み、選んでいるものだけ明るい板にする
  group(t, buttons) {
    return h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.background).border_1().border_color(t.input).children(buttons);
  }

  // 組の中のボタン 1 つ。中身（文字や件数）は呼ぶ側が渡す
  option(t, id, on, pick, content) {
    return h_flex().id(id).h(22).px(9).gap(6).items_center().rounded(6).cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => pick(cx)).children(content);
  }

  // 文字だけのボタン（プロジェクトの絞り込みと、表示する期間で使う）
  toggle(t, id, label, on, pick) {
    return this.option(t, id, on, pick, [div().font_family(PROSE).text_size(11.5).text_color(on ? t.foreground : t.muted).child(label)]);
  }

  // 横軸の見出し。上の段に年月、下の段に日の数字（GitHub のロードマップと同じ形。中身は axis.js の scale）。
  // 月の頭の線は見出しの中まで伸ばし、年月の文字の左に付ける。日の数字は後ろを塗って、線の上に載せる。
  // 今日は文字で書かず、数字の色と、見出しの下の線に載せた点（rows が描く）で示す。休みの日の数字は薄くする。
  // スクロールしても動かないよう、行の外に置く
  // 左には、行の列の見出し（タイトル・プロジェクト・期間）を、日の数字と同じ段に置く
  // parents は開閉できる行の名前の並び（見出しの三角で、まとめて開閉するのに使う）
  axis(t, s, chart, many, parents) {
    const W = 28; // 日の数字を入れる箱の幅（数字はその中央に置く）
    const head = (label) => div().font_family(PROSE).text_size(11).text_color(t.muted).child(label);
    return h_flex().h(AXIS_H).flex_none().border_b(1).border_color(t.input)
      .child(h_flex().w(this.infoW + DATE_W + 12).h(AXIS_H).flex_none().items_end().pb(5)
        .child(h_flex().w(this.infoW).flex_none().px(6).gap(8)
          .child(h_flex().flex_none().gap(FOLD_GAP).items_center().child(this.foldAll(t, parents)).child(div().w(8).flex_none())) // 行の頭の、開閉の三角と印のぶん
          .child(head("タイトル").flex_1().min_w(0))
          .when(many, (el) => el.child(head("プロジェクト").w(84).flex_none())))
        .child(h_flex().w(DATE_W).flex_none().justify_center().child(head("期間"))))
      .child(div().relative().w(chart).h(AXIS_H).flex_none().overflow_hidden()
        .children(s.starts.map((x) => div().absolute().left(x).top(2).w(1).h(AXIS_H - 2).bg(t.border)))
        .children(s.months.map((m) => div().absolute().left(m.x + 6).top(4).text_size(11).text_color(t.muted).child(m.label)))
        .children(s.days.map((d) => div().absolute().left(d.x - W / 2).top(23).w(W).flex().justify_center()
          .child(div().px(2).bg(t.popover).text_size(11).text_color(d.today ? TODAY : d.off ? t.dim : t.muted)
            .when(d.today, (el) => el.font_semibold()).child(d.label)))));
  }

  // 「26/12/01 – 26/12/19」（dates.js の period）。入っていない日付は「？」を目立つ色で出す。
  // 期限を過ぎていれば期限を赤くする。
  // 閉じた親は、入っている日付をそのまま出す（入れ忘れや期限切れとしては扱わない）。
  // 開いているが自分の担当ではない親は、空けておく
  dates(t, item, late) {
    const cell = h_flex().w(DATE_W).flex_none().gap(4).justify_end().text_size(11.5);
    const { start, end } = period(item);
    if (item.outside) {
      if (!item.closed || (!start && !end)) return cell;
      return cell
        .child(div().text_color(t.muted).child(start ?? ""))
        .child(div().text_color(t.dim).child("–"))
        .child(div().w(58).text_color(t.ansi2).child(end ?? "")); // 終わりの日は緑（期限切れの赤と同じく、状態を色で示す）
    }
    return cell
      .child(div().text_color(start ? t.muted : t.ansi3).child(start ?? "？"))
      .child(div().text_color(t.dim).child("–"))
      .child(div().w(58).text_color(!end ? t.ansi3 : late ? t.ansi1 : t.foreground).child(end ?? "？"));
  }

  // 横棒。進行中は青、まだ始めていないものは灰色、期限を過ぎたものは赤、閉じた親は緑。開始日が無いものは枠だけ
  stripe(t, item, range, chart) {
    const b = bar(item, range, chart);
    const color = item.closed ? t.ansi2 : b.late ? t.ansi1 : item.doing ? t.ansi4 : t.muted + "b3";
    const el = div().absolute().left(b.left).top(7).w(b.width).h(ROW - 14).rounded(3);
    return b.noStart ? el.border(1.5).border_color(color) : el.bg(color);
  }

  // list: 描く行（tree の行）。期限の無い項目と、開いているが自分の担当ではない親は、棒なしの行になる。
  // focus: 選んだ注意の種類に当たる項目の id（薄くしないときは null）。たたんだ中に当たる項目がある行も、薄くしない
  rows(t, list, many, range, s, chart, focus) {
    const left = this.infoW + DATE_W + 12;
    // 背景（休みの日の帯、目盛りの線、今日の線と点）は、行と一緒にスクロールさせず、表示する場所いっぱいに敷く。
    // こうすると、行が少なくても、見出しの線のすぐ下から下の端まで途切れない
    const back = div().absolute().left(left).top(0).w(chart).h_full()
      .children(s.bands.map((b) => div().absolute().left(b.x).top(0).w(b.width).h_full().bg(t.muted + "1a")))
      .children(s.lines.map((x) => div().absolute().left(x).top(0).w(1).h_full().bg(t.border)))
      .child(div().absolute().left(s.today - 0.75).top(0).w(1.5).h_full().bg(TODAY));
    return div().relative().flex_1().min_h(0)
      .child(back)
      // 今日の点。見出しの下の線に載せる（この箱の上にはみ出して描く）
      .child(div().absolute().left(left + s.today - 3.5).top(-4).w(7).h(7).rounded(4).bg(TODAY))
      .child(div().id("timeline-rows").size_full().overflow_y_scrollbar()
        .child(v_flex().w_full().pb(8).children(list.map((row) => {
          const item = row.item;
          const warn = Boolean(focus) && row.hidden.some((id) => focus.has(id));
          const late = Boolean(item.end) && !item.outside && bar(item, range, chart).late;
          const drawn = Boolean(item.end) && (!item.outside || item.closed); // 棒を描く行（自分の担当分と、閉じた親）
          return this.clickable(t, `row-${item.id}`, item, h_flex().h(ROW).items_center()
            .when(Boolean(focus) && !focus.has(item.id) && !warn, (el) => el.opacity(0.3))
            .child(div().w(this.infoW).flex_none().px(6).child(this.info(t, item, many, null, { ...row, warn })))
            .child(this.dates(t, item, late))
            .child(div().w(12).flex_none())
            .child(div().relative().w(chart).h(ROW).flex_none().overflow_hidden()
              .when(drawn, (el) => el.child(this.stripe(t, item, range, chart)))));
        }))));
  }

  header(t) {
    // 出せるプロジェクトが複数あるときだけ、絞り込みのボタンにする。1 つなら名前を出すだけ
    const pick = (key, label, only) => this.toggle(t, `only-${key}`, label, this.only === only, (cx) => { this.only = only; cx.notify(); });
    const names = this.projects.length > 1
      ? this.group(t, [pick("all", "すべて", null), ...this.projects.map((p, i) => pick(i, label(p), p.name))])
      : div().flex_none().font_family(PROSE).text_size(12).text_color(t.muted).child(label(this.projects[0]));
    return h_flex().flex_none().items_center().gap(12).h(30)
      .child(div().font_family(PROSE).text_size(15).font_semibold().child("GitHub プロジェクト"))
      .child(names);
  }

  // 更新のボタンと、いつの時点のデータか。画面の右上の角に、上と右の空きが同じになるよう置く（題名の行には入れない）。
  // 枠のない印だけが押せて、その右に日時を薄い文字で添える。読んでいる間は印が回るだけで、文字は変えない
  refresh(t) {
    const busy = this.loading.size > 0;
    const stamps = Object.values(this.at);
    const read = stamps.length ? new Date(Math.min(...stamps)) : null;
    const two = (n) => String(n).padStart(2, "0");
    const when = read ? `${today(read).replaceAll("-", "/")} ${two(read.getHours())}:${two(read.getMinutes())} 時点` : "読み込み中";
    const BOX = 26, TEXT = 11;
    // 文字は印の箱（BOX）の中央にあるので、箱を少し上へずらして、文字の上の空きを右の空き（CORNER）にそろえる
    return h_flex().absolute().right(CORNER).top(CORNER - (BOX - TEXT) / 2).gap(4).items_center()
      .child(div().id("reload").w(BOX).h(BOX).flex().items_center().justify_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover)).tooltip("GitHub から読み直す").on_click((_e, cx) => this.reload(cx))
        .child(busy ? svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.muted).spin(900) : svg("mods/timeline/refresh.svg").size(13).text_color(t.muted)))
      .child(div().font_family(PROSE).text_size(TEXT).text_color(t.dim).child(when));
  }

  message(t, title, body) {
    return v_flex().flex_1().items_center().justify_center().gap(8).font_family(PROSE)
      .child(div().text_size(15).font_semibold().child(title))
      .child(div().text_size(12).text_color(t.muted).child(body));
  }

  render() {
    const t = theme();
    const root = v_flex().id("timeline").relative().size_full().min_h(0).p(PAD).gap(6).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .on_size_change((size, cx) => {
        const width = size.width / (Number(settings()?.zoom) || 1); // 届くのはウィンドウの px。書く px に直す
        if (width !== this.width) { this.width = width; cx.notify(); }
      });
    if (this.problem) return root.child(this.message(t, "設定を読めませんでした", this.problem));
    if (!this.projects) return root;

    const items = this.projects.filter((p) => !this.only || p.name === this.only).flatMap((p) => this.items[p.name] ?? []);
    // プロジェクトの名前の列は、2 つ以上を混ぜて出しているときだけ出す（1 つに絞っているときは、どの行も同じ名前なので出さない）
    const many = this.projects.length > 1 && !this.only;
    const inner = (this.width || 1200) - PAD * 2;
    this.infoW = infoWidth(inner);
    const chart = Math.max(120, inner - this.infoW - DATE_W - 12);
    const range = span(items, today(), this.months);
    const axis = scale(range, chart, this.daysOff);
    const all = checks(items, today(), this.limits);
    const picked = all.find((c) => c.key === this.pick) ?? all[0];
    const cols = Math.max(1, Math.floor((inner + GAP * 2) / (COL_MIN + GAP * 2)));
    const listRows = Math.min(LIST_MAX, Math.max(1, ...all.map((c) => Math.ceil(c.hits.length / cols))));
    const list = tree(items, this.folded);
    const parents = tree(items).filter((r) => r.kids > 0).map((r) => r.key); // 開閉できる行（たたむ前の木から数える）
    // 注意のボタンを押している間は、当たらない行を薄くする。当たる項目が木の中に 1 つも無ければ、薄くしない
    const hit = new Set(picked.hits.map((h) => h.item.id));
    const focus = this.spot && list.some((r) => hit.has(r.item.id) || r.hidden.some((id) => hit.has(id))) ? hit : null;
    const failed = this.projects.filter((p) => this.errors[p.name]);
    const waiting = this.projects.some((p) => !this.items[p.name] && this.loading.has(p.name));

    return root
      .child(this.header(t))
      .child(this.refresh(t))
      .children(failed.map((p) => div().flex_none().font_family(PROSE).text_size(12).text_color(t.ansi1)
        .child(`${p.name} を読めませんでした: ${this.errors[p.name]}`)))
      .when(waiting && !items.length, (el) => el.child(this.message(t, "読み込み中", "GitHub から自分の担当分を読んでいます")))
      .when(!waiting || items.length > 0, (el) => el
        .child(this.chips(t, all, picked))
        .child(this.listing(t, picked, many, cols, listRows))
        .child(this.toolbar(t))
        // 見出しと行の間は空けない（背景の帯と線を、見出しの線に付けるため）
        .child(v_flex().flex_1().min_h(0)
          .child(this.axis(t, axis, chart, many, parents))
          .child(this.rows(t, list, many, range, axis, chart, focus))));
  }
}
