// 見た目の決まり: 書体、文字の大きさ、寸法（何も import しない。node --test で試せる）。
// 寸法や文字の大きさを変えるときは、ここだけを直す。色はテーマの色の名前で、部品の中から指す。

// 文章の書体。アプリの既定の書体は日本語を持たず、日本語の太字が太く描かれないので、太字のある書体を先に指定する
export const PROSE = "Hiragino Sans";
// 文字の大きさ
export const FONT = {
  title: 15,     // 画面の題名、メッセージの題名
  body: 13,      // 発言・コメント・入力欄の文字
  cell: 12,      // 表のセルの文字（表が場所を取りすぎないよう、本文より少し小さくする）
  label: 12,     // ボタン・件数・知らせ・題名の横の説明
  medium: 11.5,  // 画像の置き場の文字
  small: 11,     // 札の見出し・引用の 1 行・画像を外す ×
};

// 寸法（px）
export const PAD = 20;        // 上の題名の行と、下に固定する行の、左右の空き
export const HEAD_H = 48;     // 上の題名の行の高さ
export const PAGE_PAD = 24;   // 会話の欄の左右の空き
export const TALK_GAP = 14;   // 会話の欄の中の、発言の間
export const CHAIN_GAP = 10;  // 同じ話し手の発言が続くときの、吹き出しの間（ひとまとまりに見えるよう、TALK_GAP より少し詰める）
export const BUTTON_H = 28;   // ボタンの高さ
export const SEND_W = 140;    // 「まとめて送信」ボタンの幅
export const SEND_H = 32;     // 「まとめて送信」ボタンの高さ
export const BOX_W = 560;     // 確定したコメントの札の幅（入力欄は画面の幅いっぱい）
export const CARD_HEAD_H = 30; // 札の見出しの高さ
export const ICON = 22;       // 札の見出しに置く、印のボタンの大きさ
export const THUMB = 64;      // 付けた画像の表示の大きさ
// 画像の置き場の高さ。全体へのコメントの欄では、付けた画像もこの大きさにする（画像を付けても欄の高さが変わらないよう、そろえる）
export const DROP_H = 40;
// 表のセル。本文より行が間延びしないよう、余白は狭くしてある
export const CELL_PX = 8;     // 左右の余白
export const CELL_PY = 4;     // 上下の余白
export const CELL_H = 27;     // 高さ（1 行ぶん。上下の余白と、行を区切る線を含む。FONT.cell を変えたら直す）
// 吹き出しの内側の余白（左右, 上下）。返事は長い文章や表が入るので、自分の発言より少し広くする
export const MINE_PAD = [14, 10];
export const REPLY_PAD = [16, 14];
// 吹き出しの幅（px）。画面の幅（mod.json の overlay.width）を広げても、文章の 1 行が長くなりすぎないよう、割合ではなく px で決める。
// 画面の幅が 1080 だったころの幅（自分 722・返事 774）の 1.2 倍（本人の指定）
export const MINE_W = 866;    // 自分の発言の吹き出しの、いちばん広いときの幅
export const REPLY_W = 929;   // エージェントの返事の吹き出しの幅（広い表があるときだけ、これより広がる: ui/talk.js の reply）
// 吹き出しのしっぽ（マンガの吹き出しと同じく、下の辺から下へ出す小さな三角。本人が 5 案から選んだ形）。
// 大きさは tail-left.svg / tail-right.svg の形と同じ比にする
export const TAIL_W = 12;
export const TAIL_H = 9;
export const TAIL_IN = 16;    // 話し手の側の端から、どれだけ内側に付けるか（角の丸みより内側の、下の辺が真っ直ぐなところ）
export const TAIL_GAP = 8;    // しっぽを付けた吹き出しの下に足す空き（しっぽが次の発言に近づきすぎないように）
// 角の丸み
export const RADIUS = {
  box: 8,     // 札・入力欄
  button: 6,  // ボタン・画像・画像の置き場・表
  icon: 4,    // 札の見出しの印のボタン
  bubble: 14, // 吹き出し
};
