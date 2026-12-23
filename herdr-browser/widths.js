// 列の幅を「セッションごと」に覚える係。セッション = Herdr のタブ 1 枚（sessions.js と同じ単位）。
// Herdr の列の幅はレイアウトに 1 つしか無いので、何もしなければ、あるセッションで広げた幅がほかのセッションにも付いて回る。
// ここではセッションごとに幅を覚えておき、見ているセッションが変わったら、その幅に直すよう Herdr に頼む。
//   - 幅を覚えるのは、人が列の端をドラッグしたとき（＝覚えた幅に合っていた列が、出ている間に変わったとき）
//   - まだ幅を覚えていないセッションは、初めて列を出したときの幅をそのまま覚える（直前に見ていたセッションの幅を引き継ぐ）
// sessions.js は「列を出しておくか」、ここは「出すときの幅」。どちらもセッションごとだが、役目が違うので別の係にしてある。
// このファイルは Electron の部品を読み込まないので、素の Node で試せる（test.js）。
//   resize … Herdr に列の幅を頼む関数。px はレイアウト上の長さ（slot.json の px と同じ単位。画面上の長さではない）
//   saved  … 前回までに覚えた幅（{ セッションの id: px }）
//   save   … 覚えた幅が変わるたびに、全部を渡して呼ぶ関数（main.js がファイルに書く）
const SETTLE_MS = 2000; // 頼んだ幅が、これだけ待っても反映されなければ、頼みは通らなかったとみなす
const same = (a, b) => Math.abs(a - b) < 1; // Herdr が端数を丸めても「同じ幅」と見る

function createWidths({ resize, saved = {}, save = () => {}, now = Date.now }) {
  const widths = new Map(Object.entries(saved));
  let current = null;  // 今見ているセッション（Herdr に尋ねられないうちは null）
  let slot = null;     // 列の今の様子 { px, visible }（dock.js が seen で知らせてくる）
  let synced = false;  // 今のセッションに入ってから、列の幅が「覚えた幅」に合ったか
  let askedUntil = 0;  // 幅を頼んだときの、返事を待つ期限（0 は、今のセッションではまだ頼んでいない）
  let leaving = false; // 今のセッションに入ったとき列が出ていて、これから畳まれると決まっている（畳まれたと知らされるまで true）

  function remember(px) {
    widths.set(current, px);
    save(Object.fromEntries(widths));
  }

  // 列の幅と、今のセッションの覚えた幅を比べて、覚えるか・直すよう頼むかを決める
  function reconcile() {
    if (current === null || !slot?.px) return;
    const want = widths.get(current);
    if (want === undefined) {
      // 幅を覚えていないセッション: 列が出ていれば、その幅を覚える（出ていない列の幅は、人が見て決めた幅ではないので覚えない）。
      // これから畳まれる列（leaving）も同じ。まだ出ているように見えるだけで、その幅は前のセッションのもの
      if (slot.visible && !leaving) { remember(slot.px); synced = true; }
      return;
    }
    if (same(slot.px, want)) { synced = true; return; }
    // 合っていた幅が、出ている間に変わった = 人が端をドラッグした
    if (synced) { if (slot.visible) remember(slot.px); return; }
    // まだ合っていない = セッションを切り替えた直後。覚えた幅を頼む。頼むのは 1 回だけ（幅の上限・下限に引っかかる値を
    // 頼み続けないため）。通らなかったら、あきらめて今の幅のまま使う（覚えた幅は消さない）
    if (!askedUntil) { askedUntil = now() + SETTLE_MS; resize(want); }
    else if (now() >= askedUntil) synced = true;
  }

  return {
    // 見ているセッションが id になった。shows は、そのセッションで列を出しておくか（false なら、出ている列はこのあと畳まれる）
    enter(id, shows = true) {
      if (id === current) return;
      current = id; synced = false; askedUntil = 0;
      leaving = !shows && Boolean(slot?.visible);
      reconcile();
    },
    // 列の今の幅（px）と、出ているか（visible）
    seen(px, visible) {
      // 列が出た瞬間は、覚えた幅と比べ直す。出ていない間に頼んだ幅が通っていなかったとき、ここで頼み直せる
      // （比べ直さないと、通らなかった幅のままの列を「人がドラッグした」と取り違えて、覚えた幅を上書きしてしまう）
      if (visible && !slot?.visible) { synced = false; askedUntil = 0; }
      if (!visible) leaving = false;
      slot = { px, visible };
      reconcile();
    },
    // 閉じられたセッションの幅を捨てる。live は、いま Herdr にあるタブの id の集まり
    forget(live) {
      const gone = [...widths.keys()].filter((id) => id !== current && !live.has(id));
      if (!gone.length) return;
      for (const id of gone) widths.delete(id);
      save(Object.fromEntries(widths));
    },
  };
}

module.exports = { createWidths };
