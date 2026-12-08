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
// - タイムラインの行は、題名を押すと、そのイシューを普段のブラウザで開く（注意の一覧は、行のどこを押しても開く）。
// - 自分の担当の行は、棒を引いて日付を変えられる（タスクも親も。たたんだ親は除く）: 右端 = 期限、左端 = 開始日、中 = 期間ごとずらす。
//   棒の無い行（期限なし）は、棒の場所を引くと、押した日から離した日までが開始日と期限に入る。
//   離した瞬間に GitHub に保存する（確かめる画面も、保存できたという知らせも出さない。保存できなかったときだけ、元に戻して理由を出す）。
// - 期間の欄の日付（開始日・期限のそれぞれ）は、押すと入力欄になる。表示と同じ「26/12/24」の形で打って Enter で保存。
//   空にして Enter で、その日付だけを消す。欄の外を押すか Esc で、何も変えずにやめる。
//   掴む場所と日付の計算は drag.js、保存の問い合わせは github.js の saveArgs。
//
// ファイルの分け方: この main.js は View 本体（状態・設定と GitHub からの読み込み・操作・render での組み立て）。
// 計算は model.js（項目の状態 stateOf・幅の割り振り layout・組み立てに使う値 plan）と、その下の
// dates / github / projects / checks / tree / holidays / axis / drag（どれも node --test で試せる）。
// 色の意味・書体・寸法は look.js、覚えておく値は store.js、担当者のアバター画像は avatars.js、画面の部品は ui/ の下
// （controls = 汎用のボタンなど、top = 題名・更新・期間、attention = 注意、chart = タイムラインの横軸・横棒・行の並び、
// row = 行の左側の題名の欄・期間の欄・開閉の三角など。row は注意の一覧でも使う）。
// 見本のデータ（herdr-app check 用）は sample.js。
import { View } from "gpui-kit";
import { v_flex, InputState } from "gpui-base";
import { theme, settings, home, exec, focused, shared, props, closeOverlay, readTextFile, checking } from "herdr";
import { today, period, typedDate } from "./dates.js";
import { args, page, shape, saveArgs } from "./github.js";
import { scope, folderName } from "./projects.js";
import { plan } from "./model.js";
import { pulled, changeText } from "./drag.js";
import { store } from "./store.js";
import { avatars } from "./avatars.js";
import { PAD, FONT, PULL_MIN, FIELD_HINT } from "./look.js";
import { SAMPLE } from "./sample.js";
import { message } from "./ui/controls.js";
import { header, refresh, toolbar, failures, note } from "./ui/top.js";
import { chips, listing } from "./ui/attention.js";
import { axis, rows } from "./ui/chart.js";

const CONFIG = () => `${home()}/.config/herdr-timeline.json`;
const zoom = () => Number(settings()?.zoom) || 1; // マウスの位置と画面の幅はウィンドウの px で届くので、これで割って書く px に直す

export default class Timeline extends View {
  init(_props, cx) {
    // この画面のキーボードの受け口。根元に付けておくと、入力欄で押した Esc が、Herdr（画面ごと閉じる）より先にここへ届く
    // （render の on_key_down。受け口が無いと、Herdr の側が先に受け取って閉じてしまう）
    this.keys = cx.focus_handle();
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
    this.targets = {};         // プロジェクトの名前 → 日付の保存先 { project, start, end }（プロジェクトとフィールドの ID。読むまで無い）
    this.drag = null;          // 掴んでいる棒: { id, project, what, per, from, to, at, x0, start, end, moved, now }（now は引いたぶんの日付）
    this.saving = false;       // GitHub に保存している最中か（その間は、掴めず、読み直せない）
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
        if (kept?.target) this.targets[p.name] = kept.target; // 読み直しを待たずに、日付を変えられるように
      }
      this.portraits(cx);
      this.reload(cx);
    });
  }

  // 出しているプロジェクトを全部読み直す。読んでいる最中にもう一度呼ばれたら、何もしない
  reload(cx) {
    if (!this.projects || this.loading.size || this.saving) return;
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

  // 1 プロジェクト分を読む。100 件を超えたら続きも読む。
  // 読んでいる最中に日付の保存が挟まったら（edits が変わる）、読んだ中身は保存の前のものかもしれないので、捨てて読み直す
  // （読み直している間も日付を変えられるようにしてあるため。捨てないと、変えた棒が古い日付に戻って見える）
  async fetch(p) {
    try {
      for (let tries = 0; tries < 5; tries++) {
        const mark = this.edits, items = [];
        for (let after = null, guard = 0; guard < 20; guard++) {
          const r = await exec("gh", args(p, after), { timeout: 20000 });
          if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `gh が失敗しました（${r.code}）`);
          const { nodes, next, project, me, fields } = page(JSON.parse(r.stdout));
          items.push(...nodes.map((n) => shape(p, n, project, me)));
          if (project && fields.start && fields.end) this.targets[p.name] = { project, ...fields };
          if (!next) break;
          after = next;
        }
        if (this.edits !== mark) continue;
        this.items[p.name] = items;
        this.at[p.name] = Date.now();
        delete this.errors[p.name];
        this.store.keep(p, this.at[p.name], items, this.targets[p.name]);
        break;
      }
    } catch (e) {
      this.errors[p.name] = String(e?.message ?? e);
    }
    this.loading.delete(p.name);
  }

  // 押した項目を、普段のブラウザ（macOS の既定のブラウザ）で開く。この画面は閉じない（戻ってきて続きを見られるように）
  open(item) {
    if (item.url) exec("open", [item.url]).catch(() => null);
  }

  // 棒を掴む（掴む場所は ui/chart.js の grip）。what は start / end / move / create、ax は横軸（{ per, from, to }）、
  // at は押した位置（棒を描く場所の左からの px。create で、どの日を押したかに使う。分からなければ始めない）。
  // ここではまだ何も変えない（動かさずに離せば、何も起きない）
  grab(item, what, ax, e, at) {
    if (what === "create" && at == null) return;
    this.note = null;
    this.drag = { id: item.id, project: item.project, what, ...ax, at, x0: e.position.x / zoom(), start: item.start, end: item.end, moved: false, now: null };
  }

  // 掴んだまま動かす（ウィンドウのどこへ動いても届く）。PULL_MIN より動いたら、引いたぶんの日付で描き直す
  pull(e, cx) {
    const g = this.drag;
    if (!g) return;
    if (e.pressed_button !== "left") { // ウィンドウの外で離した: 何も変えずにやめる
      this.drag = null;
      return cx.notify();
    }
    const dx = e.position.x / zoom() - g.x0;
    if (!g.moved && Math.abs(dx) < PULL_MIN) return;
    const now = pulled(g, dx);
    if (g.moved && now.start === g.now.start && now.end === g.now.end) return; // 日付が同じなら描き直さない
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

  // 項目の日付を dates（{ start, end }）にして、GitHub に保存する。先に画面へ出し、保存できたときは何も知らせない。
  // 保存できなかったら、元に戻して理由を出す（note）
  save(project, id, dates, cx) {
    const p = this.projects.find((x) => x.name === project), target = this.targets[project];
    const item = (this.items[project] ?? []).find((i) => i.id === id);
    if (!p || !target || !item || this.saving) return;
    const before = { start: item.start, end: item.end };
    const changes = Object.fromEntries(["start", "end"].filter((k) => dates[k] !== before[k]).map((k) => [k, dates[k]]));
    if (!Object.keys(changes).length) return;
    Object.assign(item, changes);
    this.edits++;
    this.saving = true;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const r = await exec("gh", saveArgs(target, id, changes), { timeout: 20000 });
        if (r.code !== 0) error = r.stderr.trim().split("\n").pop() || `gh が失敗しました（${r.code}）`;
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
  // 同梱の agent-usage と同じ作り）。ほかのキーは何もしない
  key(e, cx) {
    if (e.key !== "escape") return;
    const overlay = props()?.overlay;
    if (!this.typing && !overlay) return; // 閉じる相手が分からなければ、Herdr に任せる
    cx.stop_propagation();
    if (this.typing) this.stopTyping(cx); else closeOverlay(overlay);
  }

  // 入力欄で Enter を押したとき: 打った日付を保存する。空なら、その日付だけを消す。
  // 形が違う・暦に無い日付・開始日が期限より後になるものは、保存せず、欄を赤くして打ち直させる（typing.bad）
  enter(cx) {
    const w = this.typing, item = w && (this.items[w.project] ?? []).find((i) => i.id === w.id);
    if (!item) return this.stopTyping(cx);
    const date = typedDate(this.field.value()), dates = { start: item.start, end: item.end, [w.which]: date };
    if (date === undefined || (dates.start && dates.end && dates.start > dates.end)) {
      w.bad = true;
      return cx.notify();
    }
    this.typing = null;
    this.keys.focus();
    cx.notify();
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
          .child(rows(this, t, p))))
      .when(Boolean(this.note), (el) => el.child(note(this, t)));
  }
}
