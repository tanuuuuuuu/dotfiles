// ブラウザを「セッション限定」にする係。セッション = Herdr のタブ 1 枚（Claude Code が 1 つ動いている場所）。
// あるセッションで開いたブラウザは、別のセッションに切り替えると列ごと消え、戻ると元どおりに出る。
// ここが受け持つのは「今のセッションで列を出しておくか」の記憶と、切り替えのときの出し入れだけ。
//   - ページそのもの（セッションごとのタブの組）は tabs.js が持つ
//   - 「今どのセッションを見ているか」は dock.js が Herdr に尋ねて enter() で知らせてくる
// このファイルは Electron の部品を読み込まない（使う相手は引数で受け取る）ので、素の Node で試せる（test.js）。
//   tabs       … tabs.js（setScope / count / prune を使う）
//   pane       … Herdr の browser 列を出す（true）／畳む（false）関数
//   setBlocked … true の間、列がまだ出ていてもブラウザの窓を隠しておく（dock.js）
const SETTLE_MS = 2000; // 自分が頼んだ出し入れが、これだけ待っても反映されなければ、頼みは通らなかったとみなす

function createSessions({ tabs, pane, setBlocked, now = Date.now }) {
  const wanted = new Set(); // 列を出しておくセッションの id
  let current = null;       // 今見ているセッション（Herdr に尋ねられないうちは null）
  let visible = false;      // 列が実際に出ているか（dock.js が paneChanged で知らせてくる）
  let settling = null;      // 自分が頼んだ出し入れの途中なら { want, until }

  // セッション id では列を出しておくべきか（出しておく希望があって、ページが 1 枚でも残っている）
  const wants = (id) => wanted.has(id) && tabs.count(id) > 0;

  // 今のセッションで列を出しておくべきかを決め、実際と違えば出し入れを頼む
  function reconcile() {
    const want = wants(current);
    const expected = settling && now() < settling.until ? settling.want : visible;
    if (want === expected) return;
    settling = { want, until: now() + SETTLE_MS };
    // 畳むとき: 列が実際に消えるまで一瞬かかる。その間、前のセッションのページが見えたままにならないよう、窓を先に隠す
    setBlocked(!want);
    pane(want);
  }

  return {
    // 見ているセッションが id になった（同じなら並べ替えはしない）。変わったら true を返す
    enter(id) {
      const changed = id !== current;
      if (changed) { current = id; tabs.setScope(id); }
      reconcile();
      return changed;
    },
    // セッション id にページが開かれた。そのセッションでは列を出しておく（今見ていなければ、戻ったときに出る）
    want(id) { wanted.add(id); },
    // 列が出た／畳まれた。自分が頼んだ変化でなければ、人がキーやボタンで出し入れしたということなので、今のセッションの希望として覚える
    paneChanged(v) {
      visible = v;
      const mine = settling && now() < settling.until;
      if (mine && v !== settling.want) return; // 頼んだ変化がまだ届いていない
      settling = null;
      setBlocked(false);
      if (mine) return;
      if (v) wanted.add(current); else wanted.delete(current);
    },
    // 閉じられたセッションを片付ける。live は、いま Herdr にあるタブの id の集まり
    forget(live) {
      for (const id of [...wanted]) if (id !== current && !live.has(id)) wanted.delete(id);
      tabs.prune(live);
    },
    current: () => current,
    wants,
    // 今は出ていないが、戻ったら出すブラウザが残っているか（残っている間だけ、dock.js はセッションの切り替えを見張り続ける）
    waiting: () => [...wanted].some(wants),
  };
}

module.exports = { createSessions };
