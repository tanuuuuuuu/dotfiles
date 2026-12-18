// GitHub の、自分に関わるものを見せる全体表示。2 つのモードがあり、題名の右のボタンか Tab キーで切り替える（出していたモードは覚えておく）。
//   プロジェクト  自分が担当している GitHub Projects の項目を、期限の早い順のタイムラインで見せる（この下の説明は、こちらのモードのもの）
//   レビュー      自分に来ているレビュー依頼・自分がレビューを返して相手の反応を待っている PR（自分が承認したものは除く）・
//                 自分が出している PR を、「次に動くのは誰か」で 2 つの段に分けて見せる:
//                 To do = 自分が動くもの（レビューする・直す・マージする・依頼する・仕上げる）、Waiting = 相手の返事を待つもの。
//                 どちらも待ちの長い順。「作成者 → レビュアー」の列で、自分の顔（明るい縁）が矢印の先にあれば来た依頼、根元にあれば自分の PR。
//                 範囲は GitHub 全体（プロジェクトやフォルダでは絞らない）。見るだけで、行を押すと普段のブラウザで開く。
//                 問い合わせと、どの段に入るかの判定は reviews.js、画面の部品は ui/reviews.js。
//                 待ちの日数を目立たせる境目は、設定の limits.reviewWaitDays（既定は 3 日）。
//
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
//   右上のボタン（いつの時点のデータか＋更新の印）を押すか、R キーを押すと、その場で読み直す（出しているモードの分だけ）。
// - タイムラインの行は、題名を押すと、そのイシューを普段のブラウザで開く（注意の一覧は、行のどこを押しても開く）。
// - 自分の担当の行は、棒を引いて日付を変えられる（タスクも親も。たたんだ親は除く）: 右端 = 期限、左端 = 開始日、中 = 期間ごとずらす。
//   棒の無い行（期限なし）は、棒の場所を引くと、押した日から離した日までが開始日と期限に入る。
//   離した瞬間に GitHub に保存する（確かめる画面も、保存できたという知らせも出さない。保存できなかったときだけ、元に戻して理由を出す）。
// - 期間の欄の日付（開始日・期限のそれぞれ）は、押すと入力欄になる。表示と同じ「26/12/24」の形で打って Enter で保存。
//   空にして Enter で、その日付だけを消す。欄の外を押すか Esc で、何も変えずにやめる。
//   掴む場所・引いた日付・打った日付・変える前との差の計算は edit.js、保存の問い合わせは github.js の saveArgs。
//
// ファイルの分け方: この main.js は View 本体（状態・設定と GitHub からの読み込み・操作・render での組み立て）。
// 計算は model.js（項目の状態 stateOf・幅の割り振り layout・組み立てに使う値 plan）と、その下の
// dates / github / projects / checks / tree / holidays / axis / edit（どれも node --test で試せる。edit は日付を変える計算）。
// 色の意味・書体・寸法は look.js、覚えておく値は store.js、担当者のアバター画像は avatars.js、画面の部品は ui/ の下
// （controls = 汎用のボタンなど、top = 題名・更新・期間、attention = 注意、chart = タイムラインの横軸・横棒・行の並び、
// row = 行の左側の題名の欄・期間の欄・開閉の三角など。row は注意の一覧でも使う）。
// 見本のデータ（herdr-app check 用）は sample.js。
import { View } from "gpui-kit";
import { v_flex, InputState } from "gpui-base";
import { theme, settings, home, exec, focused, shared, props, closeOverlay, readTextFile, checking } from "herdr";
import { today, period } from "./dates.js";
import { args, page, shape, saveArgs, failure } from "./github.js";
import { args as reviewArgs, parse as parseReviews, board } from "./reviews.js";
import { scope, folderName } from "./projects.js";
import { plan } from "./model.js";
import { hold, follow, typed, changed, changeText } from "./edit.js";
import { store } from "./store.js";
import { avatars } from "./avatars.js";
import { PAD, FONT, FIELD_HINT } from "./look.js";
import { SAMPLE } from "./sample.js";
import { message } from "./ui/controls.js";
import { header, refresh, toolbar, failures, note } from "./ui/top.js";
import { chips, listing } from "./ui/attention.js";
import { axis, rows } from "./ui/chart.js";
import { reviews } from "./ui/reviews.js";

const CONFIG = () => `${home()}/.config/herdr-timeline.json`;
const zoom = () => Number(settings()?.zoom) || 1; // マウスの位置と画面の幅はウィンドウの px で届くので、これで割って書く px に直す

export default class Timeline extends View {
  init(_props, cx) {
    // この画面のキーボードの受け口。根元に付けておくと、入力欄で押した Esc が、Herdr（画面ごと閉じる）より先にここへ届く
    // （render の on_key_down。受け口が無いと、Herdr の側が先に受け取って閉じてしまう）。
    // 開いたときからキーボードをここに向けておく（R で読み直せるように。向けないと、キーが届かない）
    this.keys = cx.focus_handle();
    this.keys.focus();
    this.store = store(localStorage); // 覚えておく値（期間・たたんだ行・項目の控え）
    this.avatars = avatars();  // 担当者のアバター画像（「担当」の列の丸アイコン）
    this.mode = this.store.mode(); // 出しているモード: projects / reviews
    // レビューのモードの中身: 項目（reviews.js の shape）、自分（{ login, avatar }）、読んだ時刻（ms）、読めなかった理由、
    // 読んでいる最中か、件数が多くて出していない分があるか
    this.reviews = { items: [], me: null, at: null, error: null, loading: false, cut: false };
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
    this.targets = {};         // プロジェクトの名前 → 日付の保存先 { project, start, end }（プロジェクトとフィールドの ID。読むまで無い）
    this.drag = null;          // 掴んでいる棒（edit.js の hold。now は引いたぶんの日付）
    this.saving = false;       // GitHub に保存している最中か（その間は、日付を変えられず、読み直せない）
    this.edits = 0;            // 保存を始めた・終えた回数（読み直しの最中に保存が挟まったかを、fetch が見分けるのに使う）
    this.note = null;          // 保存できなかったときの知らせ: { title, text, error }
    this.typing = null;        // 期間の欄で打っている日付: { id, project, which: start / end, text: いま打ってある文字, bad: それが保存できない形か }
    this.field = InputState.new({ placeholder: FIELD_HINT }); // その入力欄（1 つを使い回す）
    this.field.on("submit", (_e, cx) => this.enter(cx));
    // 打つたびに描き直す（開始日の入力欄は、打ってある文字の幅に合わせるため。ui/row.js の field）
    this.field.on("change", (_e, cx) => { if (this.typing) { this.typing.text = this.field.value(); this.typing.bad = false; cx.notify(); } });
    if (checking()) {
      this.folded = new Set(["I1"]); // たたんだ行の描き方も検査させる
      this.targets = Object.fromEntries(SAMPLE.projects.map((p) => [p.name, { project: "P", start: "S", end: "E" }])); // 掴む場所も
      this.note = { title: "見本", text: "期限 00/01/01 → 00/01/02", error: "見本の理由" }; // 保存できなかったときの知らせも
      this.typing = { id: "2", project: "見本 2", which: "start", text: "", bad: true }; // 期間の欄の入力欄も
      this.projects = SAMPLE.projects;
      for (const p of SAMPLE.projects) this.items[p.name] = SAMPLE.items.filter((i) => i.project === p.name);
      Object.assign(this.reviews, SAMPLE.reviews); // レビューのモードの中身も（render が、検査のときは両方のモードを描く）
      return;
    }
    // レビューは設定ファイルが要らないので、設定を読むのを待たずに、前回の控えを出して読み直す
    const keptReviews = this.store.keptReviews();
    if (keptReviews) Object.assign(this.reviews, keptReviews);
    cx.spawn(async (cx) => this.reloadReviews(cx));
    cx.timer.after(300, () => { if (!this.typing) this.keys.focus(); }); // 開いた直後はアプリがキーボードを持ち直すので、もう一度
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
        if (kept?.target) this.targets[p.name] = kept.target; // 読み直しを待たずに、日付を変えられるように
      }
      this.portraits(cx);
      this.reloadProjects(cx);
    });
  }

  // 出しているモードの分を読み直す（右上の更新の印と R キー）
  reload(cx) {
    if (this.mode === "reviews") this.reloadReviews(cx); else this.reloadProjects(cx);
  }

  // レビューを読み直して、画面と控えに入れる。読んでいる最中にもう一度呼ばれたら、何もしない。
  // 読めなかったら、理由を出す（前に読んだ項目は出したまま）
  reloadReviews(cx) {
    const r = this.reviews;
    if (r.loading) return;
    r.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await exec("gh", reviewArgs(), { timeout: 20000 });
        if (out.code !== 0) throw new Error(failure(out));
        const { me, items, cut } = parseReviews(JSON.parse(out.stdout));
        Object.assign(r, { me, items, cut, at: Date.now(), error: null });
        this.store.keepReviews({ at: r.at, me, items, cut });
      } catch (e) {
        r.error = String(e?.message ?? e);
      }
      r.loading = false;
      cx.notify();
      this.portraits(cx);
    });
  }

  // モードを替えて、覚える。日付を打っている最中・棒を掴んでいる最中なら、何も変えずにやめてから替える
  setMode(mode, cx) {
    if (mode === this.mode) return;
    this.stopTyping(cx);
    this.drag = null;
    this.mode = mode;
    this.store.setMode(mode);
    cx.notify();
  }

  // 右上の更新の表示に出すもの（出しているモードの分）: { busy: 読んでいる最中か, at: いつの時点のデータか（ms。まだ無ければ null） }。
  // プロジェクトのモードで、設定を読めなかったときは null（読み直せるものが無いので、出さない）
  status() {
    if (this.mode === "reviews") return { busy: this.reviews.loading, at: this.reviews.at };
    if (this.problem) return null;
    const stamps = Object.values(this.at);
    return { busy: this.loading.size > 0, at: stamps.length ? Math.min(...stamps) : null };
  }

  // 出しているプロジェクトを全部読み直す。読んでいる最中にもう一度呼ばれたら、何もしない
  reloadProjects(cx) {
    if (!this.projects || this.loading.size || this.saving) return;
    for (const p of this.projects) this.loading.add(p.name);
    cx.notify();
    cx.spawn(async (cx) => {
      await Promise.all(this.projects.map((p) => this.fetch(p).then(() => cx.notify())));
      this.portraits(cx);
    });
  }

  // 担当者（項目と、その親）と、レビューに出てくる人（作成者・レビュアー・自分。チームには画像が無い）のアバター画像を用意する
  // （前に取ってあった分が使えると分かったら、描き直す）
  portraits(cx) {
    const assigned = Object.values(this.items).flat().flatMap((i) => [...(i.who ?? []), ...(i.parents ?? []).flatMap((p) => p.who ?? [])]);
    const reviewing = [this.reviews.me, ...this.reviews.items.flatMap((i) => [i.author, ...i.reviewers])].filter((p) => p?.login && !p.team);
    const people = [...assigned, ...reviewing];
    cx.spawn(async (cx) => { if (await this.avatars.load(people)) cx.notify(); });
  }

  // 1 プロジェクト分を読み直して、画面と控えに入れる。読めなかったら、理由を出す（前に読んだ項目は出したまま）
  async fetch(p) {
    try {
      const items = await this.readSettled(p);
      if (items) {
        this.items[p.name] = items;
        this.at[p.name] = Date.now();
        delete this.errors[p.name];
        this.store.keep(p, this.at[p.name], items, this.targets[p.name]);
      }
    } catch (e) {
      this.errors[p.name] = String(e?.message ?? e);
    }
    this.loading.delete(p.name);
  }

  // 日付の保存に挟まれずに読み終えた、1 プロジェクト分の項目。
  // 読んでいる最中に保存が挟まったら（edits が変わる）、読んだ中身は保存の前のものかもしれないので、捨てて読み直す
  // （読み直している間も日付を変えられるようにしてあるため。捨てないと、変えた棒が古い日付に戻って見える）。
  // 5 回続けて挟まれたら、あきらめて null（画面は前に読んだ項目のまま）
  async readSettled(p) {
    for (let tries = 0; tries < 5; tries++) {
      const mark = this.edits;
      const items = await this.read(p);
      if (this.edits === mark) return items;
    }
    return null;
  }

  // 1 プロジェクト分の項目を、100 件ずつ全部のページ読む（多くても 20 ページまで）。
  // 日付の保存先（プロジェクトとフィールドの ID）も、分かったところで覚える
  async read(p) {
    const items = [];
    for (let after = null, pages = 0; pages < 20; pages++) {
      const r = await exec("gh", args(p, after), { timeout: 20000 });
      if (r.code !== 0) throw new Error(failure(r));
      const { nodes, next, project, me, fields } = page(JSON.parse(r.stdout));
      items.push(...nodes.map((n) => shape(p, n, project, me)));
      if (project && fields.start && fields.end) this.targets[p.name] = { project, ...fields };
      if (!next) break;
      after = next;
    }
    return items;
  }

  // 押した項目を、普段のブラウザ（macOS の既定のブラウザ）で開く。この画面は閉じない（戻ってきて続きを見られるように）
  open(item) {
    if (item.url) exec("open", [item.url]).catch(() => null);
  }

  // 棒を掴む（掴む場所は ui/chart.js の grip）。what は start / end / move / create、ax は横軸（{ per, from, to }）、
  // at は押した位置（棒を描く場所の左からの px。create で、どの日を押したかに使う。分からなければ始めない: edit.js の hold）。
  // ここではまだ何も変えない（動かさずに離せば、何も起きない）
  grab(item, what, ax, e, at) {
    const g = hold(item, what, ax, at, e.position.x / zoom());
    if (!g) return;
    this.note = null;
    this.drag = g;
  }

  // 掴んだまま動かす（ウィンドウのどこへ動いても届く）。引いたことになったら、引いたぶんの日付で描き直す（edit.js の follow）
  pull(e, cx) {
    const g = this.drag;
    if (!g) return;
    if (e.pressed_button !== "left") { // ウィンドウの外で離した: 何も変えずにやめる
      this.drag = null;
      return cx.notify();
    }
    const now = follow(g, e.position.x / zoom() - g.x0);
    if (!now) return;
    g.moved = true;
    g.now = now;
    cx.notify();
  }

  // 離す。引いて日付が変わっていれば、その場で GitHub に保存する
  drop(cx) {
    const g = this.drag;
    if (!g) return;
    this.drag = null;
    if (!g.moved) return;
    cx.notify();
    this.save(g.project, g.id, g.now, cx);
  }

  // 読んである項目のうち、プロジェクト project の id のもの（無ければ undefined）
  itemOf(project, id) {
    return (this.items[project] ?? []).find((i) => i.id === id);
  }

  // 項目の日付を dates（{ start, end }）にして、GitHub に保存する。変わった日付だけを書き換える（edit.js の changed）。
  // 先に画面へ出しておき、保存できなかったら、元に戻して理由を出す（note）
  save(project, id, dates, cx) {
    const p = this.projects.find((x) => x.name === project), target = this.targets[project], item = this.itemOf(project, id);
    if (!p || !target || !item || this.saving) return;
    const before = { start: item.start, end: item.end };
    const changes = changed(before, dates);
    if (!changes) return;
    Object.assign(item, changes);
    this.edits++;
    this.saving = true;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const r = await exec("gh", saveArgs(target, id, changes), { timeout: 20000 });
        if (r.code !== 0) error = failure(r);
      } catch (e) {
        error = String(e?.message ?? e);
      }
      this.saving = false;
      this.edits++;
      if (error) {
        Object.assign(item, before);
        this.note = { title: item.title, text: changeText(before, dates), error };
      } else {
        item.moved = today(); // GitHub の側でも、項目の更新日が今日になる（「動きなし」の判定に使う）
        this.store.keep(p, this.at[project], this.items[project], target);
      }
      cx.notify();
    });
  }

  // 保存できなかったときの知らせを消す
  dismiss(cx) {
    this.note = null;
    cx.notify();
  }

  // 期間の欄の日付を押したとき: その日付（which は start / end）を、打って変えられる入力欄にする。
  // 保存している間・保存先が分からないプロジェクトでは、始めない
  type(item, which, cx) {
    if (this.saving || !this.targets[item.project]) return;
    const text = period(item)[which] ?? "";
    this.typing = { id: item.id, project: item.project, which, text, bad: false };
    this.note = null;
    this.field.set_value(text);
    this.field.set_selected_range({ start: 0, end: text.length }); // 全部選んでおく（そのまま打てば、入れ替わる）
    this.field.focus();
    cx.notify();
    cx.timer.after(50, () => { if (this.typing) this.field.focus(); }); // 欄が描かれてから、もう一度（描く前の指示は効かないことがある）
  }

  // 打つのをやめる（何も変えない）。入力欄の外を押したとき、Esc を押したとき。
  // 入力欄が消えるので、キーボードはこの画面の受け口に戻す（次の Esc は、いつもどおり画面を閉じる）
  stopTyping(cx) {
    if (!this.typing) return;
    this.typing = null;
    this.keys.focus();
    cx.notify();
  }

  // キーを押したとき: 日付を打っている最中の Esc は、打つのをやめるだけにする（画面は閉じない）。
  // 打っていないときの Esc は、いつもどおり画面を閉じる（受け口を持つと Esc はここで受けることになるので、自分で閉じる。
  // 同梱の agent-usage と同じ作り）
  key(e, cx) {
    if (e.key === "escape") {
      const overlay = props()?.overlay;
      if (!this.typing && !overlay) return; // 閉じる相手が分からなければ、Herdr に任せる
      cx.stop_propagation();
      if (this.typing) this.stopTyping(cx); else closeOverlay(overlay);
      return;
    }
    // Tab だけを押したとき: モードを替える（題名の右のボタンと同じ）。R だけを押したとき: GitHub から読み直す（右上の更新の印と同じ）。
    // 日付を打っている最中と、ほかのキーと一緒のとき（cmd-shift-r は、この画面の開け閉め）は何もしない
    const m = e.modifiers ?? {};
    if ((e.key !== "r" && e.key !== "tab") || this.typing || m.control || m.alt || m.platform || m.shift) return;
    cx.stop_propagation();
    if (e.key === "tab") this.setMode(this.mode === "reviews" ? "projects" : "reviews", cx); else this.reload(cx);
  }

  // 入力欄で Enter を押したとき: 打った日付を保存する。空なら、その日付だけを消す。
  // 保存できない形（edit.js の typed）なら、保存せず、欄を赤くして打ち直させる（typing.bad）
  enter(cx) {
    const w = this.typing, item = w && this.itemOf(w.project, w.id);
    if (!item) return this.stopTyping(cx);
    const dates = typed(item, w.which, this.field.value());
    if (!dates) {
      w.bad = true;
      return cx.notify();
    }
    this.stopTyping(cx);
    this.save(w.project, w.id, dates, cx);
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
    const width = size.width / zoom();
    if (width !== this.width) { this.width = width; cx.notify(); }
  }

  render() {
    const t = theme();
    const root = v_flex().id("timeline").relative().size_full().min_h(0).p(PAD).gap(6).bg(t.popover).text_color(t.foreground).text_size(FONT.body)
      .track_focus(this.keys).on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => this.resize(size, cx))
      .on_window_mouse_move((e, cx) => this.pull(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.drop(cx));
    const status = this.status();
    // 検査（herdr-app check）のときは、両方のモードの中身を続けて描く（検査は開いた直後の 1 回しか描かないので）
    const modes = checking() ? ["projects", "reviews"] : [this.mode];
    return root
      .child(header(this, t))
      .when(Boolean(status), (el) => el.child(refresh(this, t, status)))
      .children(modes.flatMap((mode) => (mode === "reviews" ? this.reviewParts(t) : this.projectParts(t))))
      .when(Boolean(this.note), (el) => el.child(note(this, t)));
  }

  // プロジェクトのモードの中身（題名の行の下に並べる部品）
  projectParts(t) {
    if (this.problem) return [message(t, "設定を読めませんでした", this.problem)];
    if (!this.projects) return [];
    const p = plan(this, today());
    if (p.blank) return [...failures(t, p.failed), message(t, "読み込み中", "GitHub から自分の担当分を読んでいます")];
    return [
      ...failures(t, p.failed),
      chips(this, t, p.all, p.picked),
      listing(this, t, p),
      toolbar(this, t),
      // 見出しと行の間は空けない（背景の帯と線を、見出しの線に付けるため）
      v_flex().flex_1().min_h(0).child(axis(this, t, p)).child(rows(this, t, p)),
    ];
  }

  // レビューのモードの中身。まだ 1 度も読めていなければ「読み込み中」だけ（読めなかったら、その理由だけ）
  reviewParts(t) {
    const r = this.reviews;
    const failed = failures(t, r.error ? [{ name: "レビュー", error: r.error }] : []);
    if (!r.at && !r.items.length) return r.error ? failed : [message(t, "読み込み中", "GitHub から、レビューに関わる PR を読んでいます")];
    return [...failed, reviews(this, t, board(r.items, today(), this.limits))];
  }
}
