// 画面に出すものの計算（画面の部品もアプリの機能も import しない。node --test で試せる）。
//   stateOf  1 件の状態。色・印・日付の欄・棒を描くかを、ここだけで決める
//   layout   画面の幅の割り振り
//   plan     render() が組み立てに使う値を、View の状態からまとめて出す（絞り込みやグループ分けはここに足す）
import { day } from "./dates.js";
import { checks, bundles } from "./checks.js";
import { tree } from "./tree.js";
import { span, scale, bar } from "./axis.js";
import { grips } from "./drag.js";
import { PAD, GAP, DATE_W, CHART_GAP, COL_MIN, LIST_MAX } from "./look.js";

// 表示する期間の選び方: [名前, ボタンの文字]。中身は axis.js の span
export const RANGES = [["1m", "1か月"], ["3m", "3か月"], ["6m", "半年"], ["1y", "1年"], ["all", "全期間"]];

// 1 件の状態。now は今日（"2026-12-08"）。parent は、タイムラインで子を持つ行か（たたんでいても親。
// 注意の一覧では渡さない＝偽）。実際に動くのはタスク（子を持たない行）なので、親は控えめに見せる。
//   kind     doing = 進行中 / todo = まだ始めていない / done = 完了（閉じた親）。開いている担当外の親も、その親の Status で doing か todo
//   outside  つなぎの行（tree.js が足した、自分の担当分ではない親。閉じていても開いていても）
//   away     開いているが自分の担当ではない親（棒と印を薄い色にする）
//   parent   子を持つ行（受け取った parent のまま）
//   late     期限を過ぎている（開いているものだけ。閉じた親は、入れ忘れや期限切れとしては扱わない）
//   drawn    棒を描くか（期限があるか）
//   bar      棒の色の意味（look.js の colors の名前）: 閉じた親は緑、期限切れは赤、進行中は青、それ以外は灰
//   shape    棒の形: thin = 細い棒（親）/ thick = 太い棒（タスク）。太い棒を追えば、実際に動くタスクだけが目に入るように
//   title    題名の文字の濃さ（テーマの色の名前）: foreground = 濃い文字（タスク）/
//            muted = 薄い文字（自分の親・閉じた親）/ dim = いちばん薄い文字（開いている担当外の親）
//   dates    期間の欄の出し方: check = 入っていない日付を「？」で目立たせ、期限切れなら赤（自分の担当分。親なら一段薄い文字）/
//            quiet = 入っている日付を薄い文字で出し、期限切れなら赤。入っていない日付は空ける（開いている担当外の親。入れるのは担当者なので）/
//            plain = 入っている日付をそのまま（閉じた親）/ blank = 空けておく（日付が 1 つも無い、つなぎの行と、子イシューを束ねるだけの項目。
//            束ねるだけの項目は、期限の入れ忘れとしては扱わないので）
export function stateOf(item, now, parent = false) {
  const outside = Boolean(item.outside);
  const kind = outside && item.closed ? "done" : item.doing ? "doing" : "todo";
  const away = outside && kind !== "done";
  const late = Boolean(item.end) && kind !== "done" && day(item.end) < day(now);
  const bundle = !outside && bundles(item); // 子イシューを束ねるだけの項目（checks.js）。期限の「？」を出さない
  return {
    kind, outside, away, parent, late,
    drawn: Boolean(item.end),
    bar: kind === "done" ? "done" : late ? "late" : kind,
    shape: parent ? "thin" : "thick",
    title: away ? "dim" : outside || parent ? "muted" : "foreground",
    dates: !outside && !bundle ? "check" : !item.start && !item.end ? "blank" : away ? "quiet" : "plain",
  };
}

// 題名の欄の幅（全行で同じ。棒の左端をそろえる）。広い画面では題名を長く出し、狭い画面では棒の場所を残す
const infoWidth = (inner) => Math.round(Math.min(560, Math.max(340, inner * 0.26)));

// 幅の割り振り。width は画面の幅（書く px。まだ分からなければ 0）。
//   inner  縁の空きを除いた幅
//   info   題名の欄の幅
//   left   棒の場所の左端（行の左から。題名の欄・期間の欄・すき間の後ろ）。題名の欄には、番号・担当・プロジェクトの列も入る
//   chart  棒の場所の幅
//   cols   注意の一覧の列の数（幅に入るだけ）
export function layout(width) {
  const inner = (width || 1200) - PAD * 2;
  const info = infoWidth(inner);
  return {
    inner, info,
    left: info + DATE_W + CHART_GAP,
    chart: Math.max(120, inner - info - DATE_W - CHART_GAP),
    cols: Math.max(1, Math.floor((inner + GAP * 2) / (COL_MIN + GAP * 2))),
  };
}

// 薄くしない項目の id（薄くしないときは null）。list は tree の行、hits は選んだ注意に当たった項目。
// 注意のボタンを押している間（spot）は、当たらない行を薄くする。当たる項目が木の中に 1 つも無ければ、薄くしない
export function spotlight(list, hits, spot) {
  const hit = new Set(hits.map((h) => h.item.id));
  return spot && list.some((r) => hit.has(r.item.id) || r.hidden.some((id) => hit.has(id))) ? hit : null;
}

// render() が組み立てに使う値。s は View の状態（projects only items errors loading months folded pick spot limits daysOff width。
// 日付を変えるための drag saving targets typing は、無くてもよい）。
// now は今日（"2026-12-08"）
export function plan(s, now) {
  const items = s.projects.filter((p) => !s.only || p.name === s.only).flatMap((p) => s.items[p.name] ?? []);
  // プロジェクトの名前の列は、2 つ以上を混ぜて出しているときだけ出す（1 つに絞っているときは、どの行も同じ名前なので出さない）
  const many = s.projects.length > 1 && !s.only;
  const box = layout(s.width);
  const range = span(items, now, s.months);
  const all = checks(items, now, s.limits);
  const picked = all.find((c) => c.key === s.pick) ?? all[0];
  // 選んだ種類の一覧は、幅に入るだけ列を作って、上から順に詰める。
  // 高さは「いちばん多い種類」に合わせて決める（listRows）ので、種類を切り替えても下のタイムラインは動かない
  const per = Math.max(1, Math.ceil(picked.hits.length / box.cols));
  const columns = Array.from({ length: box.cols }, (_, i) => picked.hits.slice(i * per, (i + 1) * per)
    .map((h) => ({ ...h, state: stateOf(h.item, now) })));
  const listRows = Math.min(LIST_MAX, Math.max(1, ...all.map((c) => Math.ceil(c.hits.length / box.cols))));
  const list = tree(items, s.folded);
  const parents = tree(items).filter((r) => r.kids > 0).map((r) => r.key); // 開閉できる行（たたむ前の木から数える）
  // 子を持つ行が 1 つでもあるか。1 つも無いときは、行の頭の開閉の三角の場所を取らない（全部の行が左に浮いて見えるため）
  const nested = parents.length > 0;
  const focus = spotlight(list, picked.hits, s.spot);
  // タイムラインの行: tree の行に、状態・棒の位置・warn（たたんだ中に注意の対象がある）・faded（薄くする）・nested を足したもの。
  // 状態は、子を持つ行なら親として決める（たたんでいても親。棒を細くし、題名と日付を控えめにする）。
  // たたんだ中に当たる項目がある行も、薄くしない。
  // rollup は、たたんだ親の行に重ねて出す、中のタスクの棒（期限のあるものだけ。[{ id, state, bar }]）。
  // たたむと中で何がいつ動くかが見えなくなるので、親の細い棒の上に、隠れているタスクの棒をそのまま載せる
  // 棒を引いている最中の行（s.drag。View の grab / pull）は、引いたぶんの日付（s.drag.now）で描き、元の位置を ghost に残す。
  // 項目そのものは、離して保存するまで変えない（引いている間は、並びも横軸も元の日付のまま。行が動かないように）。
  // grips は掴む場所（drag.js）: 自分の担当の行だけ（タスクも親も。つなぎの行＝担当外の親・閉じた親は掴めない）。
  // 棒があれば棒の端と中、棒が無ければ（期限なし）行の幅いっぱいが create（引いて開始日と期限を入れる）。
  // たたんだ親は掴めない（中のタスクの棒を重ねて出しているので、どれを掴んだのか分からなくなる。開いてから動かす）。
  // 保存先（s.targets）が分かっているプロジェクトで、保存している間は掴めない（読み直している間は掴める）。
  // 引いている間は、その行の幅いっぱいを掴んだ種類の場所にする（カーソルの形を保つ）
  const pulling = s.drag?.moved ? s.drag : null;
  const ready = !s.saving;
  const rows = list.map((row) => {
    const held = pulling?.id === row.item.id;
    const item = held ? { ...row.item, ...pulling.now } : row.item;
    const state = stateOf(item, now, row.kids > 0);
    const warn = Boolean(focus) && row.hidden.some((id) => focus.has(id));
    const rollup = row.inside.filter((task) => task.end).map((task) => ({ id: task.id, state: stateOf(task, now), bar: bar(task, range, box.chart) }));
    const shape = state.drawn ? bar(item, range, box.chart) : null;
    const whole = [{ left: 0, width: box.chart }];
    // 期間の欄の日付を打って変えられるか（自分の担当の行。たたんだ親も。日付の欄は、どの行のものか紛れないので）
    const typable = ready && !state.outside && Boolean(s.targets?.[item.project]);
    const can = ready && !state.outside && !(row.kids > 0 && !row.open) && Boolean(s.targets?.[item.project]);
    return { ...row, item, state, warn, nested, rollup, faded: Boolean(focus) && !focus.has(item.id) && !warn, bar: shape,
      grips: pulling ? (held ? whole.map((g) => ({ ...g, what: pulling.what })) : []) : !can ? [] : shape ? grips(shape) : whole.map((g) => ({ ...g, what: "create" })),
      ghost: held && row.item.end ? bar(row.item, range, box.chart) : null,
      typable, typing: s.typing?.id === item.id ? s.typing : null }; // typing は、いま打っている日付（View の type）
  });
  const waiting = s.projects.some((p) => !s.items[p.name] && s.loading.has(p.name));
  return {
    items, many, box, range, axis: scale(range, box.chart, s.daysOff),
    all, picked, columns, listRows,
    rows, parents, nested, allFolded: parents.every((k) => s.folded.has(k)),
    failed: s.projects.filter((p) => s.errors[p.name]).map((p) => ({ name: p.name, error: s.errors[p.name] })),
    blank: waiting && !items.length, // まだ何も無く、読んでいる最中（「読み込み中」だけを出す）
  };
}
