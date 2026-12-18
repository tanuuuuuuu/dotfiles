// 見た目の決まり: 色の意味、書体、文字の大きさ、寸法（何も import しない。node --test で試せる）。
// 色や寸法を変えるときは、ここだけを直す（部品の中に数字や色を直に書かない）。

// 色の意味（1 色 1 意味）: 青 = 進行中 / 灰 = まだ始めていない / 緑 = 完了（閉じた親）/ 赤 = 期限切れ / 黄 = 注意（入れ忘れ・理由・件数）/ 紫 = 今日。
// レビューのモードでも、同じ色を近い意味に当てる: 青 = レビューが進んでいる（レビューする・返事待ち）/ 緑 = 良い（承認・CI の通過・足した行）/
// 赤 = 悪い（修正依頼・CI の失敗・消した行）/ 黄 = 注意（待ちが長い・件数・CI が実行中）。
// 紫はテーマに無いので、GitHub の紫を直に書く。ほかはテーマの色の名前で指す
const TODAY = "#a371f7";
// 色 a を、下地 b に k（0〜1）だけ混ぜた、透けない色。a は "#rrggbb" か "#rrggbbaa"（透明度があれば、そのぶん薄く混ぜる）。
// 読めない形の色なら、a をそのまま返す
export function blend(a, b, k) {
  const hex = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
  if (!hex.test(a) || !hex.test(b)) return a;
  const part = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const share = k * (a.length === 9 ? part(a, 3) / 255 : 1);
  return "#" + [0, 1, 2].map((i) => Math.round(part(a, i) * share + part(b, i) * (1 - share)).toString(16).padStart(2, "0")).join("");
}

// t は theme()。どの色の意味かは、model.js の stateOf が決める（棒の色は state.bar、印は state.kind）
export function colors(t) {
  const c = {
    doing: t.ansi4,         // 進行中
    todo: t.muted + "b3",   // まだ始めていない（棒）
    done: t.ansi2,          // 完了（閉じた親）
    late: t.ansi1,          // 期限切れ
    warn: t.ansi3,          // 注意（入っていない日付・注意の理由・件数）
    today: TODAY,           // 今日（見出しの数字・線・点）
    off: t.muted + "1a",    // 休みの日の帯
    edge: t.foreground + "40", // 横棒の縁の線（控えめに輪郭を出す。どの色の棒にも同じ線）
    error: t.ansi1,         // 読めなかった・保存できなかったときの知らせ（赤だが、項目の状態ではない）
    ghost: t.foreground + "8c", // 棒を引いている間、元の位置に残す点線の枠
    review: t.ansi4,        // レビューのモード: レビューが進んでいる（レビューする・返事待ち）
    good: t.ansi2,          // レビューのモード: 承認・CI の通過・足した行
    bad: t.ansi1,           // レビューのモード: 修正依頼・CI の失敗・消した行
  };
  // 開いている担当外の親: 自分の担当分と同じ色を、下地に混ぜて薄くする（透明にはしない。後ろの帯や線が透けると、場所で色が変わるため）
  return {
    ...c,
    away: (name) => blend(c[name], t.popover, FAINT),  // 棒と、塗った印。name は doing / todo / late
    awayRing: blend(t.dim, t.popover, FAINT_RING),      // 枠だけの印（まだ始めていない）
    awayEdge: t.foreground + "16",                      // 横棒の縁の線（edge を同じ割合で薄く）
  };
}

export const PROSE = "Hiragino Sans"; // 既定の UI 書体は日本語を持たない
// 文字の大きさ
export const FONT = {
  title: 15,     // 画面の題名、メッセージの題名
  body: 12.5,    // 全体の既定
  label: 12,     // 小さな見出し・ボタンの組の名前・知らせ
  medium: 11.5,  // 文字のボタン・注意の件数・期間の欄
  small: 11,     // 添える文字（リポジトリと番号・理由・横軸の見出し）
  tiny: 10.5,    // 「担当外」「PR」
};

// 寸法（px）
export const PAD = 20;        // 画面の縁の空き
export const ROW = 26;        // 1 行の高さ（タイムラインと、注意の一覧）
export const GAP = 12;        // 注意の一覧の、列の間の半分
export const HEAD_H = 30;     // 題名・注意のボタン・表示する期間の、各行の高さ
export const HEAD_GAP = 10;   // その行の中の、ものの間
export const DATE_W = 132;    // 「26/12/01 – 26/12/19」の欄
export const END_W = 58;      // 期間の欄のうち、終わりの日の幅（右端をそろえる）
export const DATE_GAP = 4;    // 期間の欄の中の、日付と「–」の間
export const CHART_GAP = 12;  // 期間の欄と、棒の場所の間
export const COL_MIN = 460;   // 「注意」の一覧の、列の最小幅
export const LIST_MAX = 8;    // 「注意」の一覧の高さの上限（行数）。超えたら、その中でスクロールする
export const INFO_PAD = 6;    // 題名の欄の左右の空き（行と、列の見出しで同じにして、左をそろえる）
export const INFO_GAP = 8;    // 題名の欄の中の、ものの間
export const PROJECT_W = 84;  // 題名の欄の右の、プロジェクト名の列
export const INDENT = 18;     // 子 1 段ぶんの字下げ
export const FOLD_W = 14, FOLD_H = 16, FOLD_GAP = 3; // 開閉の三角の場所の幅と高さと、その右の印までのすき間
export const ARROW = 11;      // 開閉の三角の絵の大きさ
export const MARK = 8;        // 状態の印（丸）の直径
export const RING = 1.5;      // 枠だけの印・枠だけの棒の、線の太さ
export const EDGE = 1;        // 横棒の縁の線の太さ
export const FAINT = 0.35;    // 開いている担当外の親の、棒と印の濃さ（自分の担当分の色を、下地にこの割合で混ぜる）
export const FAINT_RING = 0.6; // 同じく、枠だけの印の濃さ（細い線なので、棒より濃くしないと消える）
export const FADED = 0.3;     // 注意のボタンを押している間、当たらない行の濃さ（行ごと薄くする）
export const FACE = 18;       // 担当者の丸アイコンの直径
export const FACE_RING = 1.5; // 丸アイコンのまわりの、下地の色の縁（重ねたときの境目）
export const FACE_LAP = 5;    // 丸アイコンを重ねる幅
export const FACE_MAX = 3;    // 丸アイコンを並べる人数の上限（超えた分は「+2」）
export const FACE_MORE_GAP = 3; // 丸アイコンと「+2」の間
export const WHO_W = 64;      // 題名の欄の中の、「担当」の列（丸アイコン 3 つと「+2」が入る幅）
export const BAR_INSET = 7;   // 横棒の上と下の空き（棒の高さは ROW から両側を引いたもの）
export const THIN = 4;        // 親（子を持つ行）の細い棒の高さ。太い棒はタスク（子を持たない行）だけ
export const GRIP_OUT = 4;   // 棒の端を掴む場所を、棒の外側へ広げる幅（短い棒でも端を掴めるように）
export const GRIP_MIN = 3, GRIP_MAX = 7; // 棒の端を掴む場所の、棒の内側の幅（棒の幅の 3 分の 1 を、この間に収める）
export const PULL_MIN = 4;   // これより小さな動きは、引いたことにしない（行を押そうとして手がぶれたときに、日付を変えないため）
export const NOTE_H = 30;    // 保存できなかったときの知らせ（画面の下の中央）の高さ
export const NOTE_TITLE_W = 280; // その知らせの、題名の幅の上限
export const FIELD_H = 18;   // 期間の欄で日付を打つ入力欄の高さ
export const FIELD_HINT = "yy/mm/dd"; // その入力欄が空のときに出す、書き方の見本
export const CARET_ROOM = 3; // 開始日の入力欄で、文字の右に足すカーソルのぶんの幅
export const SCROLL_W = 12;   // 縦のスクロールバーの通り道の幅（棒に被らないよう、行の右の外側に取る）
export const ROWS_PB = 8;     // タイムラインの行の並びの、いちばん下の空き
export const CORNER = 16;     // 右上の角に置く更新の表示の、上と右の空き
export const AXIS_H = 42;     // 横軸の見出しの高さ（月の名前と日の数字の 2 段）
export const GRID = 1;        // 目盛りの線（月の頭・週の頭）と、横軸の見出しの下の線の太さ
export const LABEL_PB = 5;    // 列の見出し（タイトル・担当・プロジェクト・期間）の下の空き（日の数字と同じ段にそろえる）
export const MONTH_LINE_TOP = 2; // 月の頭の線を、見出しの上の端から少し下げて始める
export const MONTH_X = 6;     // 年月の文字の、月の頭の線からの空き
export const MONTH_TOP = 4;   // 年月の文字（上の段）の、見出しの上の端からの位置
export const DAY_TOP = 23;    // 日の数字（下の段）の、見出しの上の端からの位置
export const DAY_W = 28;      // 日の数字を入れる箱の幅（数字はその中央に置く）
export const DAY_PAD = 2;     // 日の数字の後ろを塗る、左右の幅（線の上に載せる）
export const TODAY_LINE = 1.5, TODAY_DOT = 7; // 今日の線の太さと、見出しの下の線に載せる点の直径
export const TODAY_DOT_TOP = -4; // 今日の点の、行の並びの上の端からの位置（上にはみ出して、見出しの下の線に載せる）
// レビューの一覧（ui/reviews.js）
export const DO_W = 128;      // 「やること」の列（印・言葉・「チーム」）
export const REPO_W = 160;    // リポジトリと番号の列
export const FLOW_W = 172;    // 「作成者 → レビュアー」の列（顔・矢印・顔と判定の印が FACE_MAX 人ぶん）
export const CI_W = 72;       // CI の列
export const DIFF_W = 88;     // 差分の列（「+1771 −2349」）
export const WAIT_W = 44;     // 待ちの日数の列
export const COLS_H = 24;     // 列の見出しの行の高さ
export const SECTION_GAP = 14; // To do と Waiting の間
export const FLOW_GAP = 5;    // 「作成者 → レビュアー」の列の中の、ものの間
export const VERDICT = 10;    // レビュアーの判定の印と、CI の印の大きさ
export const VERDICT_GAP = 2; // 顔と、その人の判定の印の間
export const PENDING = 7;     // 返事待ちの輪と、コメントだけの点の直径
export const ARROW_W = 12;    // 作成者とレビュアーの間の矢印の大きさ
// 角の丸み
export const RADIUS = {
  group: 8,   // ボタンの組の枠
  button: 6,  // 組の中のボタン・右上の更新のボタン
  row: 5,     // 押せる行（注意の一覧・タイムライン）
  fold: 4,    // 開閉の三角のボタン
  bar: 3,     // 横棒
  thin: 2,    // 親の細い棒
  today: 4,   // 今日の点
};
