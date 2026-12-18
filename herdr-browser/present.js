// 「どのページを画面に出すか」を入れ替える係。タブを切り替えたとき・セッションを切り替えたときに、白く光らせないためにある。
//
// なぜ光るのか: 表示中のページ以外は「非表示」にしてある（非表示のページは描くのをやめるので、裏のタブが電力を食わない）。
// ところが、非表示から表示に戻したページは、最初の絵が届くまでの一瞬、下地の白しか見えない。
// そこで、切り替えるときは次の順にする:
//   1. 次のページを、今のページの「下」で表示にする（今のページが上にかぶさっているので、白い間は見えない）
//   2. 次のページが描けたら（painted）、次のページを上に出して、前のページを非表示にする
// このファイルは Electron の部品を読み込まない（実際にページを動かす関数は引数で受け取る）ので、素の Node で試せる（test.js）。
//   show / hide … ページを表示にする／非表示にする      raise … ページをいちばん手前に出す
//   painted     … ページが描けたときに果たされる Promise を返す
//   onSettled   … 入れ替えが済んで、出すべきページがちゃんと出た（または、出すページが無くなった）ときに呼ばれる
function createPresenter({ show, hide, raise, painted, onSettled }) {
  let front = null;    // いま画面に出ているページ（いちばん手前）
  let incoming = null; // 入れ替えの準備中のページ（front の下で表示にして、描けるのを待っている）
  let wanted = null;   // 出したいページ
  let turn = 0;        // 入れ替えの通し番号。待っている間に別の入れ替えが始まったら、古い方の「描けた」は無視する

  // 準備中の入れ替えをやめる（そのページは非表示に戻す）
  function cancel() {
    turn++;
    if (incoming) hide(incoming);
    incoming = null;
  }

  return {
    // page を出す（null なら何も出さない）。何度呼んでもよく、同じページなら何もしない
    want(page) {
      wanted = page;
      if (page && page === incoming) return;
      if (page === front) { if (incoming) { cancel(); onSettled(); } return; }
      cancel();
      if (!page) { hide(front); front = null; onSettled(); return; } // ここに来るのは front があるときだけ（無ければ上の行で終わる）
      incoming = page;
      show(page);
      if (front) raise(front); // 表示にしたページが上に来ないよう、今のページを手前に出し直す
      const mine = turn;
      painted(page).then(() => {
        if (mine !== turn) return;
        const old = front;
        front = page;
        incoming = null;
        raise(page);
        if (old) hide(old);
        onSettled();
      });
    },
    // page はもう無い（閉じられた）。show / hide / raise は呼ばない
    drop(page) {
      if (page === incoming) { turn++; incoming = null; }
      if (page === front) front = null;
    },
    front: () => front,
    // 出したいページが、描けた状態で出ているか。入れ替えの途中は false
    // （窓を隠している間に入れ替えが始まったら、これが true になるまで窓を出さない: dock.js）
    settled: () => incoming === null && front === wanted,
  };
}

module.exports = { createPresenter };
