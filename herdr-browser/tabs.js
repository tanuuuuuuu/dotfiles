// タブとツールバー。タブ 1 枚 = WebContentsView（ページを 1 つ表示する部品）1 つ。
// 全タブを窓に載せておき、表示中のタブ以外は見えなくしておく（切り替えが速く、裏のページも生きたまま）。
// タブは「セッション」（Herdr のタブ 1 枚）ごとに別の組として持ち、ツールバーに並べるのも画面に出すのも、
// 今見ているセッションの組（cur）だけ。どのセッションを見ているかは sessions.js が setScope で知らせてくる。
const { WebContentsView, ipcMain, shell } = require("electron");
const path = require("node:path");

const BAR = 64; // ツールバーの高さ（タブの段 30 + アドレスの段 34）。toolbar.css の 64px と揃える
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

// 入力された文字を URL にする。search が true（アドレス欄）のときは、URL らしくなければ Google 検索にする
function toUrl(text, search) {
  const t = text.trim();
  if (/^[a-z][\w+.-]*:\/\//i.test(t) || /^(about|data|mailto):/i.test(t)) return t;
  if (/^localhost(:\d+)?(\/|$)/.test(t)) return "http://" + t; // 手元の開発用サーバーはたいてい https ではない
  if (!search || (!/\s/.test(t) && t.includes("."))) return "https://" + t;
  return "https://www.google.com/search?q=" + encodeURIComponent(t);
}

// 2 つの URL が同じ場所を指すか。末尾の / の有無だけの違いは同じとみなす。# 以降（ページ内の位置）は区別する
function sameAddress(a, b) {
  const norm = (u) => {
    try { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, "") + x.search + x.hash; } catch { return null; }
  };
  const x = norm(a);
  return x !== null && x === norm(b);
}

// hidePane は Herdr の browser 列を畳む関数（最後のタブを閉じたときと、ツールバーの ⇥ で使う）。
// 列を出す方は main.js が open のたびに行うので、ここでは受け取らない
function createTabs({ win, hidePane, onChange }) {
  const scopes = new Map(); // セッションの id → { id, tabs: そのセッションのタブ, active: その中で表示中のタブ }
  const scopeOf = (id) => {
    if (!scopes.has(id)) scopes.set(id, { id, tabs: [], active: null });
    return scopes.get(id);
  };
  let cur = scopeOf(null); // 今見ているセッションの組（Herdr に尋ねられないうちは id が null の組）
  let nextId = 1, pending = false;
  let radius = 0;     // 角の丸み（ポイント）。Herdr のレイアウトの設定に合わせて、列の mod が知らせてくる
  let outside = null; // 角の外側の色（Herdr が塗っている色。dock.js が実測して知らせてくる）

  // ツールバーも 1 枚の WebContentsView。中身は普通の HTML なので、Node の機能は一切触れないように閉じ込め、
  // preload.js が用意した小さな窓口（window.hb）からだけ main とやり取りさせる
  const toolbar = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // 背景は透明にして、色は HTML 側（toolbar.css）で塗る。そうすると CSS で上の 2 つの角だけ丸められる
  toolbar.setBackgroundColor("#00000000");
  toolbar.webContents.loadFile(path.join(__dirname, "toolbar.html"));
  toolbar.webContents.on("did-finish-load", () => sync());
  toolbar.webContents.on("before-input-event", onKey);
  // 角丸の仕組み（窓は透明）:
  //   上の 2 つの角 … ツールバーの HTML が CSS で丸める（角の外側は透明なので、下の Herdr が見える）
  //   下の 2 つの角 … ページの表示部品は角ごとに丸められない（丸めると 4 つ全部が丸くなり、ツールバーとの境目まで丸くなる）。
  //                   そこで、角の形にくり抜いた小さな覆い（corner.html）を左下と右下に重ねる。覆いの色は outside。
  // 覆いは「作る」（ここ）、「置く」（layout）、「中身を変える」（setCorners）の 3 か所で扱う
  const corner = (side) => {
    const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    view.setBackgroundColor("#00000000");
    view.setVisible(false); // 丸みと色が分かるまでは出さない
    win.contentView.addChildView(view);
    return { side, view, loaded: "" };
  };
  const corners = [corner("left"), corner("right")];
  win.contentView.addChildView(toolbar);

  // 窓の大きさに合わせて、ツールバー・ページ・角の覆いを並べ直す（今のセッションで表示中のタブ以外は見えなくする）
  function layout() {
    const [width, height] = win.getContentSize();
    toolbar.setBounds({ x: 0, y: 0, width, height: BAR });
    for (const s of scopes.values()) {
      for (const t of s.tabs) {
        t.view.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) });
        t.view.setVisible(s === cur && t === s.active);
      }
    }
    for (const c of corners) c.view.setBounds({ x: c.side === "left" ? 0 : width - radius, y: height - radius, width: radius, height: radius });
  }

  // 覆いを、後から足したページより手前に戻す（同じ部品を足し直すと、いちばん手前に移る）
  const raiseCorners = () => { for (const c of corners) win.contentView.addChildView(c.view); };

  // 角の丸み（r）と外側の色（color）を受け取り、変わっていれば覆いを描き直す。dock.js が呼ぶ。
  // 色はまだ測れていないとき null で来るので、そのときは前の色を使い続ける
  function setCorners(r, color) {
    const next = Math.max(0, Math.round(r || 0));
    if (next === radius && (color || outside) === outside) return;
    radius = next;
    outside = color || outside;
    const on = radius > 0 && Boolean(outside);
    for (const c of corners) {
      c.view.setVisible(on);
      if (!on) continue;
      // 丸みと色は URL の # 以降で渡す（前と同じなら読み込み直さない）
      const hash = `${c.side},${radius},${outside.slice(1)}`;
      if (c.loaded !== hash) { c.loaded = hash; c.view.webContents.loadFile(path.join(__dirname, "corner.html"), { hash }).catch(() => {}); }
    }
    layout();
    sync(); // ツールバーにも radius を送る（上の 2 つの角を同じ丸みにするため）
  }

  // 状態が変わるたびにツールバーへ送る。1 回の操作で何度も変わることが多いので、まとめて 1 回にする
  function sync() {
    if (pending) return;
    pending = true;
    setImmediate(() => {
      pending = false;
      if (toolbar.webContents.isDestroyed()) return; // 終了の途中
      const wc = cur.active?.wc;
      toolbar.webContents.send("state", {
        tabs: cur.tabs.map((t) => ({ id: t.id, title: title(t), active: t === cur.active, loading: t.wc.isLoading() })),
        url: wc ? shownUrl(wc.getURL()) : "",
        radius,
        canBack: !!wc?.navigationHistory.canGoBack(),
        canForward: !!wc?.navigationHistory.canGoForward(),
      });
      onChange();
    });
  }
  const shownUrl = (u) => (u === "about:blank" ? "" : u);
  const title = (t) => t.wc.getTitle() || shownUrl(t.wc.getURL()) || "新しいタブ";

  // adopt: window.open で開かれたとき、Electron が用意した中身（webContents）をそのまま引き取る。
  // 自分で新しく作ると「開いた側のページ（opener）」とのつながりが切れ、
  // ポップアップでログインして結果を元のページへ返す方式（Google ログインなど）が動かなくなる
  // scope は、このタブを入れるセッションの組（指定が無ければ今見ているセッション）
  function add(url, adopt, scope = cur) {
    const view = adopt
      ? new WebContentsView({ webContents: adopt.webContents, webPreferences: adopt.webPreferences })
      : new WebContentsView();
    const tab = { id: nextId++, view, wc: view.webContents, requested: url, scope };
    const wc = view.webContents;
    // 背景を塗らないページは白で表示するのがブラウザの決まり。窓は透明なので、ここで白を敷いておかないと
    // 下の Herdr（暗い色）が透けて、黒い文字のページが読めなくなる
    view.setBackgroundColor("#ffffff");
    for (const ev of ["page-title-updated", "did-navigate", "did-navigate-in-page", "did-start-loading", "did-stop-loading"]) wc.on(ev, sync);
    wc.on("before-input-event", onKey);
    wc.setWindowOpenHandler(() => ({
      action: "allow",
      createWindow: (options) => { const t = add(null, options, scope); activate(t); return t.wc; }, // 開いた側と同じセッションに入れる
    }));
    // ページ自身が window.close() した（ログイン用のポップアップが用済みになった等）ときはタブを片付ける
    // （終了の途中で窓ごと壊されるときは、片付ける先がもう無いので何もしない）
    wc.on("destroyed", () => { if (!win.isDestroyed()) remove(tab); });
    scope.tabs.push(tab);
    win.contentView.addChildView(view);
    raiseCorners();
    if (url) wc.loadURL(url).catch(() => {}); // 読み込み失敗はページ側にエラー表示が出るので、ここでは握りつぶす
    layout();
    sync();
    return tab;
  }

  function activate(tab, focus) {
    if (!tab) return;
    tab.scope.active = tab;
    layout();
    sync();
    if (focus && tab.scope === cur) tab.wc.focus();
  }

  function remove(tab) {
    const s = tab.scope, i = s.tabs.indexOf(tab);
    if (i < 0) return;
    s.tabs.splice(i, 1);
    if (s.active === tab) s.active = s.tabs[Math.min(i, s.tabs.length - 1)] || null;
    // ページ側が先に壊れていると、窓から外す処理が例外を投げることがある。外せなくても困らないので無視する
    try { win.contentView.removeChildView(tab.view); } catch {}
    if (!tab.wc.isDestroyed()) tab.wc.close();
    layout();
    sync();
    // 今のセッションの最後のタブを閉じたら列ごと畳む（プロセスは残して次の open を速くする）
    if (s === cur && s.tabs.length === 0) hidePane();
  }

  function newTab() {
    activate(add(null));
    focusAddress();
  }

  function focusAddress() {
    toolbar.webContents.focus();
    toolbar.webContents.send("focus-address");
  }

  // セッション id で、そのページを開いているタブ（無ければ undefined）。add（同じページがあれば何もしない）用の、ゆるい探し方
  function find(text, id) {
    const url = toUrl(text, false);
    const norm = (u) => (u || "").replace(/#.*$/, "").replace(/\/$/, "");
    const want = norm(url);
    // サイトのトップ（パスが / だけ）は完全一致のときだけ同じとみなす。そうしないと
    // 「トップを開いて」と頼んだのに、同じサイトの別ページのタブが選ばれてしまう
    const isRoot = new URL(url).pathname === "/";
    const same = (u) => norm(u) === want || (!isRoot && norm(u).startsWith(want) && /^[/?]/.test(norm(u).slice(want.length)));
    return scopeOf(id).tabs.find((t) => same(t.requested) || same(t.wc.getURL()));
  }

  // herdr-browser open <url>: 新しいタブで開く。ただし、そのセッションのどれかのタブが「いま」ちょうどそのページを
  // 表示しているなら、タブは増やさずにそれを前に出す（同じリンクを続けて押しても増えない）。
  // find() では探さない。あちらは「頼まれたときの URL」や前方一致でも同じとみなすので、そのタブが別のページへ
  // 移ったあとや、同じページの別の位置（#…）を頼まれたときも「もう開いている」となり、押しても何も起きなかった
  function open(text, id) {
    const url = toUrl(text, false), scope = scopeOf(id);
    const showing = (t) => t.wc.getURL() || t.requested; // 読み込みが始まる前は、頼まれた URL で比べる
    activate(scope.tabs.find((t) => sameAddress(showing(t), url)) || add(url, null, scope));
  }

  // 見ているセッションが変わった: ツールバーとページを、そのセッションの組に入れ替える
  function setScope(id) {
    const next = scopeOf(id);
    if (next === cur) return;
    cur = next;
    layout();
    sync();
    // 入力先が、隠れた（前のセッションの）ページに残らないようにする
    if (win.isFocused()) (cur.active ? cur.active.wc : toolbar.webContents).focus();
  }

  // 閉じられたセッション（live に無い id）のタブを片付ける。live は、いま Herdr にあるタブの id の集まり
  function prune(live) {
    for (const s of [...scopes.values()]) {
      if (s === cur || s.id === null || live.has(s.id)) continue;
      for (const t of [...s.tabs]) remove(t);
      scopes.delete(s.id);
    }
  }

  function navigate(text) {
    if (!cur.active) activate(add(null));
    cur.active.wc.loadURL(toUrl(text, true)).catch(() => {});
    cur.active.wc.focus();
  }

  function step(delta) {
    const { tabs, active } = cur;
    if (tabs.length) activate(tabs[(tabs.indexOf(active) + delta + tabs.length) % tabs.length], true);
  }

  function zoom(dir) {
    const wc = cur.active?.wc;
    if (!wc) return;
    const cur = wc.getZoomFactor();
    const next = dir === 0 ? 1 : dir > 0 ? ZOOMS.find((z) => z > cur + 0.001) : [...ZOOMS].reverse().find((z) => z < cur - 0.001);
    if (next) wc.setZoomFactor(next);
  }

  const history = (fn) => { const h = cur.active?.wc.navigationHistory; if (h) fn(h); };

  // ショートカットキー。メニューに登録する方法もあるが、Dock に出ない補助アプリでは
  // メニューのキーが効く条件がややこしいので、各ページに届くキー入力を直接見て処理する。
  // preventDefault() すると、そのキーはページには届かない
  function onKey(event, input) {
    if (input.type !== "keyDown") return;
    const c = input.code, cmd = input.meta && !input.control && !input.alt, shift = input.shift;
    let act = null;
    if (cmd && !shift && c === "KeyT") act = newTab;
    else if (cmd && !shift && c === "KeyW") act = () => cur.active && remove(cur.active);
    else if (cmd && !shift && c === "KeyL") act = focusAddress;
    else if (cmd && !shift && c === "KeyR") act = () => cur.active?.wc.reload();
    else if (cmd && !shift && c === "BracketLeft") act = () => history((h) => h.goBack());
    else if (cmd && !shift && c === "BracketRight") act = () => history((h) => h.goForward());
    else if ((cmd && shift && c === "BracketRight") || (input.control && !shift && c === "Tab")) act = () => step(1);
    else if ((cmd && shift && c === "BracketLeft") || (input.control && shift && c === "Tab")) act = () => step(-1);
    else if (cmd && /^Digit[1-9]$/.test(c)) {
      const n = Number(c.slice(5));
      act = () => activate(n === 9 ? cur.tabs.at(-1) : cur.tabs[n - 1], true); // 9 は Chrome と同じく「最後のタブ」
    } else if (cmd && c === "Equal") act = () => zoom(1);
    else if (cmd && c === "Minus") act = () => zoom(-1);
    else if (cmd && c === "Digit0") act = () => zoom(0);
    if (act) { event.preventDefault(); act(); }
  }

  // ツールバーからの依頼。送り主がツールバー本人であることを確かめてから実行する
  ipcMain.on("toolbar", (e, cmd, arg) => {
    if (e.sender !== toolbar.webContents) return;
    const wc = cur.active?.wc;
    const byId = () => cur.tabs.find((t) => t.id === arg);
    const actions = {
      activate: () => activate(byId(), true),
      close: () => { const t = byId(); if (t) remove(t); },
      new: newTab,
      back: () => history((h) => h.goBack()),
      forward: () => history((h) => h.goForward()),
      reload: () => wc?.reload(),
      navigate: () => navigate(String(arg || "")),
      external: () => wc && /^https?:/.test(wc.getURL()) && shell.openExternal(wc.getURL()),
      hidePane,
      focusPage: () => wc?.focus(),
    };
    actions[cmd]?.();
  });

  return {
    open, find, layout, setCorners, setScope, prune,
    // URL なしで呼ばれたとき用: そのセッションにタブが 1 枚も無ければ空のタブを作る（列だけ出て中身が空、を避ける）
    ensureTab: (id) => { const s = scopeOf(id); if (!s.tabs.length) activate(add(null, null, s)); },
    count: (id) => scopes.get(id)?.tabs.length ?? 0,
    // 状態ファイル用: 今のセッションのタブと、セッションごとのタブの枚数
    list: () => cur.tabs.map((t) => ({ id: t.id, url: t.wc.getURL(), title: title(t), active: t === cur.active })),
    counts: () => Object.fromEntries([...scopes.values()].filter((s) => s.tabs.length).map((s) => [String(s.id), s.tabs.length])),
  };
}

module.exports = { createTabs, toUrl, sameAddress };
