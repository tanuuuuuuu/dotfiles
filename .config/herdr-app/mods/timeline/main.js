// 自分が担当している GitHub Projects の項目を、期限の早い順のタイムラインで見せる全体表示。
// 上に「注意」（期限なし・期限切れ・動きなし・遅れ気味・ブロック中・閉じ忘れ。判定は checks.js の checks）、
// 下に開始〜期限の横棒を並べる。注意の種類を選ぶと、上にその項目と理由が出て、下では当たらない行が薄くなる
// （開いた直後は薄くしない。同じボタンをもう一度押すと、薄くするのをやめる）。
// 下は親子の並び: 親イシューの下に子を字下げする。期限の無いものも棒なしで出す。
// 子を持つ行は、行頭の三角でたたんだり開いたりできる（たたんだ行は覚えておく）。
// 列の見出し「タイトル」の左の三角は、全部まとめての開閉。
// 兄弟の順は期限の早い順で、親の位置は、下にあるタスク（子を持たない行）の期限で決まる（tree.js）。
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
//
// ファイルの分け方: この main.js は View 本体（状態・設定と GitHub からの読み込み・操作・render での組み立て）。
// 計算は model.js（項目の状態 stateOf・幅の割り振り layout・組み立てに使う値 plan）と、その下の
// dates / github / projects / checks / tree / holidays / axis（どれも node --test で試せる）。
// 色の意味・書体・寸法は look.js、覚えておく値は store.js、担当者のアバター画像は avatars.js、画面の部品は ui/ の下
// （controls = 汎用のボタンなど、top = 題名・更新・期間、attention = 注意、chart = タイムラインの横軸・横棒・行の並び、
// row = 行の左側の題名の欄・期間の欄・開閉の三角など。row は注意の一覧でも使う）。
// 見本のデータ（herdr-app check 用）は sample.js。
import { View } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme, settings, home, exec, focused, shared, readTextFile, checking } from "herdr";
import { today } from "./dates.js";
import { args, page, shape } from "./github.js";
import { scope, folderName } from "./projects.js";
import { plan } from "./model.js";
import { store } from "./store.js";
import { avatars } from "./avatars.js";
import { PAD, FONT } from "./look.js";
import { SAMPLE } from "./sample.js";
import { message } from "./ui/controls.js";
import { header, refresh, toolbar, failures } from "./ui/top.js";
import { chips, listing } from "./ui/attention.js";
import { axis, rows } from "./ui/chart.js";

const CONFIG = () => `${home()}/.config/herdr-timeline.json`;

export default class Timeline extends View {
  init(_props, cx) {
    this.store = store(localStorage); // 覚えておく値（期間・たたんだ行・項目の控え）
    this.avatars = avatars();  // 担当者のアバター画像（「担当」の列の丸アイコン）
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
    this.folded = this.store.folded(); // たたんでいる行（tree の key）。何も覚えていなければ、全部開く
    this.spot = false;         // 下のタイムラインで、その種類に当たらない行を薄くするか。ボタンを押すと入り、同じボタンをもう一度押すと切れる
    this.width = 0;            // 画面の幅（書く px）。幅の割り振りは model.js の layout
    this.months = this.store.range(); // 表示する期間（model.js の RANGES の名前）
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
        const kept = this.store.kept(p);
        if (kept) { this.items[p.name] = kept.items; this.at[p.name] = kept.at; }
      }
      this.portraits(cx);
      this.reload(cx);
    });
  }

  // 出しているプロジェクトを全部読み直す。読んでいる最中にもう一度呼ばれたら、何もしない
  reload(cx) {
    if (!this.projects || this.loading.size) return;
    for (const p of this.projects) this.loading.add(p.name);
    cx.notify();
    cx.spawn(async (cx) => {
      await Promise.all(this.projects.map((p) => this.fetch(p).then(() => cx.notify())));
      this.portraits(cx);
    });
  }

  // 担当者（項目と、その親）のアバター画像を用意する（前に取ってあった分が使えると分かったら、描き直す）
  portraits(cx) {
    const people = Object.values(this.items).flat().flatMap((i) => [...(i.who ?? []), ...(i.parents ?? []).flatMap((p) => p.who ?? [])]);
    cx.spawn(async (cx) => { if (await this.avatars.load(people)) cx.notify(); });
  }

  // 1 プロジェクト分を読む。100 件を超えたら続きも読む
  async fetch(p) {
    try {
      const items = [];
      for (let after = null, guard = 0; guard < 20; guard++) {
        const r = await exec("gh", args(p, after), { timeout: 20000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `gh が失敗しました（${r.code}）`);
        const { nodes, next, project, me } = page(JSON.parse(r.stdout));
        items.push(...nodes.map((n) => shape(p, n, project, me)));
        if (!next) break;
        after = next;
      }
      this.items[p.name] = items;
      this.at[p.name] = Date.now();
      delete this.errors[p.name];
      this.store.keep(p, this.at[p.name], items);
    } catch (e) {
      this.errors[p.name] = String(e?.message ?? e);
    }
    this.loading.delete(p.name);
  }

  // 押した項目を、普段のブラウザ（macOS の既定のブラウザ）で開く。この画面は閉じない（戻ってきて続きを見られるように）
  open(item) {
    if (item.url) exec("open", [item.url]).catch(() => null);
  }

  // 注意の種類を選ぶ。選ぶと下で当たらない行を薄くし、同じ種類をもう一度押すと、薄くするのをやめる
  choose(key, cx) {
    this.spot = this.pick === key ? !this.spot : true;
    this.pick = key;
    cx.notify();
  }

  // 1 つのプロジェクトに絞る（null は「すべて」）。覚えない（開き直すと「すべて」に戻る）
  narrow(only, cx) {
    this.only = only;
    cx.notify();
  }

  // たたんでいる行を入れ替えて、覚える
  setFolded(keys, cx) {
    this.folded = new Set(keys);
    this.store.setFolded(this.folded);
    cx.notify();
  }

  // 1 行をたたむ・開く（row は tree の行）
  toggleFold(row, cx) {
    this.setFolded(row.open ? [...this.folded, row.key] : [...this.folded].filter((k) => k !== row.key), cx);
  }

  setRange(months, cx) {
    this.months = months;
    this.store.setRange(months);
    cx.notify();
  }

  // 画面の幅が変わったとき。届くのはウィンドウの px なので、ズームで割って書く px に直す
  resize(size, cx) {
    const width = size.width / (Number(settings()?.zoom) || 1);
    if (width !== this.width) { this.width = width; cx.notify(); }
  }

  render() {
    const t = theme();
    const root = v_flex().id("timeline").relative().size_full().min_h(0).p(PAD).gap(6).bg(t.popover).text_color(t.foreground).text_size(FONT.body)
      .on_size_change((size, cx) => this.resize(size, cx));
    if (this.problem) return root.child(message(t, "設定を読めませんでした", this.problem));
    if (!this.projects) return root;

    const p = plan(this, today());
    return root
      .child(header(this, t))
      .child(refresh(this, t))
      .children(failures(t, p.failed))
      .when(p.blank, (el) => el.child(message(t, "読み込み中", "GitHub から自分の担当分を読んでいます")))
      .when(!p.blank, (el) => el
        .child(chips(this, t, p.all, p.picked))
        .child(listing(this, t, p))
        .child(toolbar(this, t))
        // 見出しと行の間は空けない（背景の帯と線を、見出しの線に付けるため）
        .child(v_flex().flex_1().min_h(0)
          .child(axis(this, t, p))
          .child(rows(this, t, p))));
  }
}
