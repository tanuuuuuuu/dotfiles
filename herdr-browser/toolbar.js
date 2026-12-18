// ツールバーの画面。main から届く状態（タブの一覧・URL など）を描き、押されたボタンを main へ伝えるだけ。
// 実際の処理（ページ移動やタブの開閉）はすべて main 側（tabs.js）が行う
const $ = (id) => document.getElementById(id);
const address = $("address");
let current = "";

hb.onState((s) => {
  document.documentElement.style.setProperty("--radius", `${s.radius || 0}px`);
  current = s.url;
  // 入力中のアドレス欄を上書きすると、打っている文字が消えてしまうので、触っていないときだけ書き換える。
  // 「入力中」は、欄が選ばれていて、かつツールバーに入力先があるとき。欄を使ったあとページ側を押すと、入力先は移っても
  // 「選ばれている」は残るので、そこだけ見ていると、以後ずっと書き換わらなくなる
  if (!(document.activeElement === address && document.hasFocus())) address.value = s.url;
  $("back").disabled = !s.canBack;
  $("forward").disabled = !s.canForward;
  $("tabs").replaceChildren(...s.tabs.map((t) => {
    const el = document.createElement("div");
    el.className = "tab" + (t.active ? " active" : "") + (t.loading ? " loading" : "");
    el.setAttribute("role", "tab");
    el.title = t.title;
    el.dataset.id = t.id;
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = t.title; // textContent なら、ページの題名に HTML が含まれていても文字として表示されるだけで安全
    const close = document.createElement("button");
    close.className = "icon close";
    close.textContent = "×";
    close.title = "タブを閉じる (⌘W)";
    close.setAttribute("aria-label", "タブを閉じる");
    el.append(title, close);
    return el;
  }));
});

// 調査用: 押した操作がツールバーの中まで届いたかを main へ知らせる（tabs.js が記録する）。どの部品の上で押して、どこで離したか
for (const type of ["mousedown", "mouseup", "click", "focusin", "focusout"]) {
  document.addEventListener(type, (e) => hb.send("probe", `${type} ${e.target.id || e.target.className || e.target.tagName}`), true);
}

// タブは描き直すたびに作り直すので、クリックは親（#tabs）でまとめて受け取る
$("tabs").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (tab) hb.send(e.target.closest(".close") ? "close" : "activate", Number(tab.dataset.id));
});
// 中ボタン（ホイール）クリックでタブを閉じる（一般的なブラウザと同じ）
$("tabs").addEventListener("auxclick", (e) => {
  const tab = e.target.closest(".tab");
  if (tab && e.button === 1) hb.send("close", Number(tab.dataset.id));
});

for (const id of ["new", "back", "forward", "reload", "external"]) $(id).addEventListener("click", () => hb.send(id));
$("hide").addEventListener("click", () => hb.send("hidePane"));

address.addEventListener("focus", () => address.select());
address.addEventListener("keydown", (e) => {
  if (e.isComposing) return; // 日本語の変換中の Enter / Esc は確定・取り消しのためのもの。ここでは扱わない
  if (e.key === "Enter" && address.value.trim()) hb.send("navigate", address.value);
  else if (e.key === "Escape") { address.value = current; hb.send("focusPage"); }
});
address.addEventListener("blur", () => { address.value = current; });

hb.onFocusAddress(() => { address.focus(); address.select(); });
