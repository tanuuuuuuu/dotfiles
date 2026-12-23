// 「Herdr の窓の、ブラウザ用の列の真上に自分の窓を重ねる」ための見張り役。
// 判断そのものは decide() という「材料を受け取って、どうしたいかを返すだけ」の関数にまとめ、
// 実際に窓を動かす部分（startDock の中）と分けている。こうすると判断の筋道を追いやすく、試しやすい（test.js）。
// このファイルは Electron の部品を読み込まない（窓は引数で受け取る）ので、decide だけなら素の Node でも動かせる。
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { measure } = require("./calibrate");

const STABLE_MS = 250; // Herdr の窓が同じ場所にこれだけ留まってから表示する
const SETTLE_MS = 300; // 列の大きさがこれだけ変わらなければ「ドラッグが終わった」とみなし、位置を実測で確かめる
// 実測に失敗したときの再挑戦: はじめは RETRY_MS おきに MAX_TRIES 回まで。それでもだめなら、あきらめずに SLOW_RETRY_MS おきに続ける
// （あきらめてしまうと、原因が解消しても、計算で出した近似の位置のまま・隠れたままになる）
const RETRY_MS = 400, MAX_TRIES = 10, SLOW_RETRY_MS = 5000;
// 時間で動くものは 3 つ。どれも「出来事の知らせ」だけでは取りこぼすものを補う:
const TICK_MS = 100;       // 何も起きなくても判断し直す。上の「250 ms 留まったら」「300 ms 落ち着いたら」を時間で進めるため
const SLOT_POLL_MS = 500;  // slot.json を読み直す。fs.watch が変化を取りこぼしたときの保険
const HERDR_POLL_MS = 80;  // Herdr にモーダルの有無と「今見ているセッション」を尋ねる。知らせてもらう方法が無いので尋ね続ける
const IDLE_EVERY = 3;      // 列が出ていない間は、この回数に 1 回だけ尋ねる（セッションを切り替えて戻ったときに列を出し直すため）
// （tracker.swift も 80 ms ごとに Herdr の窓を調べるが、それは別のプログラムの中で回っていて、変化を 1 行ずつ知らせてくる）

// 判断の本体。材料（in）は次の 6 つで、どれも呼ぶ側が用意する:
//   host    … Herdr の窓（tracker が知らせる id, x, y, w, h）。画面に無ければ null
//   slot    … 列の様子（mod が書く slot.json: visible, size, shape, struct, px, rightPx）
//   covered … Herdr がアプリ内のモーダルを出しているか（herdr-app status の overlays）
//   blocked … 別のセッションに切り替わって列を畳んでいる途中か（sessions.js が知らせる）。その間は列が残っていても隠す
//   rects   … これまでに実測した位置（key → 画面上の四角）
//   now     … 今の時刻（ms）
// m は前回までの記憶で、呼ぶたびに更新して返す:
//   hostKey/since … Herdr の窓の位置と、そこに来た時刻      slotKey/slotSince … 列の形・大きさと、そうなった時刻
//   base          … 最後に実測した位置（計算で追うときの出発点）  failKey/fails/retryAt … 実測の失敗の記録
// 返す want は "hide"（隠す）/ "measure"（位置を実測したい）/ "show"（rect の位置に出す）のどれか。
// "show" に verify: true が付いているときは「出したまま、裏で実測して確かめてほしい」の意味。
function decide(m, { host, slot, now, rects, covered, blocked }) {
  const hostKey = host ? `${host.id}:${host.x}:${host.y}:${host.w}:${host.h}` : null;
  // 画面の切り替え（デスクトップが横にすべるアニメーション）の間、Herdr の窓は移動中の位置
  // （x = 2001, 836, 268 …）として報告される。位置が変わったら即座に隠し、落ち着くまで待つ
  if (hostKey !== m.hostKey) m = { ...m, hostKey, since: now };
  if (!host || !slot || !slot.visible || !slot.size || blocked) return { m, want: "hide", key: null };
  if (now - m.since < STABLE_MS) return { m, want: "hide", key: null };
  // Herdr がアプリ内のモーダル（GitHub の一覧、Agent Usage、コマンドパレットなど）を出している間は隠す。
  // 自分は Herdr とは別の窓で、その上に重なっているので、出したままだとモーダルの上にかぶさってしまう
  // covered は true / false のほかに null（まだ尋ねていないので分からない）がある。分からない間も隠しておく。
  // 出してから「実はモーダルが開いていた」と分かって引っ込めるより、ほんの一瞬待つほうがよい
  if (covered !== false) return { m, want: "hide", key: null };
  // 実測の結果は「窓の位置・大きさ」「レイアウトの形」「列の大きさ」が同じ間だけ使い回せる
  const slotKey = `${slot.shape}|${slot.size.width}x${slot.size.height}`;
  if (slotKey !== m.slotKey) m = { ...m, slotKey, slotSince: now };
  const key = `${hostKey}|${slotKey}`;
  const failing = m.failKey === key && now < m.retryAt; // 直前の実測に失敗して、次の再挑戦の時刻を待っている
  if (rects.has(key)) {
    // 実測した位置を「基準」として覚えておく（下の、計算で追うときの出発点）。
    // zoom はレイアウトの長さ 1 が画面の何ポイントにあたるか（アプリの拡大率）
    const rect = rects.get(key);
    m = { ...m, base: { hostKey, struct: slot.struct, rect, rightPx: slot.rightPx || 0, zoom: slot.px ? slot.size.width / slot.px : 0 } };
    return { m, want: "show", key, rect };
  }
  // 列の幅だけが変わったとき（端をドラッグしている最中など）は、隠して撮り直す代わりに、基準から計算で位置を追う。
  // 計算はあくまで近似なので、ドラッグが終わったら（SETTLE_MS）出したまま裏で実測して、ずれていれば直す
  const base = m.base;
  if (base && base.zoom && base.hostKey === hostKey && base.struct !== undefined && base.struct === slot.struct) {
    return { m, want: "show", key, rect: predict(base, slot), verify: !failing && now - m.slotSince >= SETTLE_MS };
  }
  if (failing) return { m, want: "hide", key };
  return { m, want: "measure", key };
}

// Herdr が出しているオーバーレイ（herdr-app status の overlays。出している mod の名前が並ぶ）のうち、
// ブラウザを隠す理由にならないもの。左下に出る通知（~/.config/herdr-app/mods/my-toast）は、ブラウザと重ならない。
// 以前は通知も数えていたので、ほかのエージェントが終わるたびに、読んでいる最中のブラウザが 5 秒ほど消えていた
const PASSIVE = new Set(["my-toast"]);
// overlays の中に、ブラウザにかぶさりうるもの（モーダルなど）があるか
const coveredBy = (overlays) => (overlays || []).some((name) => !PASSIVE.has(name));

// 基準（最後に実測した位置）から、いまの列の位置を計算する。
// 出ている列の顔ぶれ（struct）が同じなら、列の右端は「右隣の列たちの幅が変わったぶん」しか動かない。
// だから 新しい右端 = 基準の右端 −（右隣の幅の増えたぶん × 拡大率）、新しい左端 = 新しい右端 − 新しい幅
function predict(base, slot) {
  const right = base.rect.x + base.rect.width - ((slot.rightPx || 0) - base.rightPx) * base.zoom;
  return { x: right - slot.size.width, y: base.rect.y, width: slot.size.width, height: slot.size.height };
}

// slot.json は Herdr の mod が書く。書きかけの瞬間に読むと JSON が壊れているので、
// 読めなかったときは null を返し、前回の値を使い続ける（次の機会にまた読む）
function readSlot(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

// tracker.swift を必要なときだけコンパイルする（実行ファイルが無い、またはソースの方が新しいとき）
function ensureTracker(src, bin) {
  const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  if (mtime(bin) > mtime(src)) return Promise.resolve(bin);
  return new Promise((ok, ng) => execFile("/usr/bin/swiftc", ["-O", src, "-o", bin], { timeout: 120000 },
    (e, _out, err) => (e ? ng(new Error(`swiftc: ${err || e.message}`)) : ok(bin))));
}

// 見張りを始める。win は自分の窓、layout は窓の大きさが変わったときに中身を並べ直す関数、
// setCorners は角の丸みと外側の色を tabs.js に知らせる関数、onChange は状態が変わったときに main.js へ知らせる関数。
// セッションまわり（sessions.js とのやり取り）: onScope は「今見ているセッション（Herdr のタブの id）」を、
// onPane は「列が出た／畳まれた」を知らせる関数。watching は、列が出ていない間も見張りを続けるべきかを返す関数。
// onWidth は「列の今の幅（レイアウト上の長さ）と、出ているか」を知らせる関数（widths.js がセッションごとの幅を覚えるのに使う）。
// ready は、出すべきページが描けた状態で出ているかを返す関数（tabs.js）。false の間は、隠している窓を出さない
function startDock({ win, stateDir, herdrApp, layout, setCorners, log, onChange, onScope, onPane, onWidth, watching, ready }) {
  const slotFile = path.join(stateDir, "slot.json");
  const shotFile = path.join(stateDir, "shot.png");
  const rects = new Map();
  let m = { hostKey: null, since: 0 }, reading = { host: null, above: [] }, readingSeq = 0, glueSeq = -1;
  let slot = readSlot(slotFile), measuring = false, shown = false, child = null, stopped = false;
  let outside = null; // 列の角の外側の色（最後に実測したもの）
  let covered = null, asking = false; // Herdr がモーダルを出しているか（null は「尋ねていないので分からない」）／問い合わせ中か
  let blocked = false, idle = 0;      // 列を畳んでいる途中か（setBlocked）／列が出ていない間に見送った問い合わせの回数
  const status = { shown: false, rect: null, host: null, calibrated: false };
  const inputs = () => ({ host: reading.host, slot, now: Date.now(), rects, covered, blocked });
  // 角の丸みは列の mod がレイアウトの設定から求めて slot.json で知らせてくる。外側の色は実測で分かる。
  // どちらかが変わったとき（slot.json を読み直したとき・実測できたとき）にだけ呼ぶ
  const updateCorners = () => setCorners(slot?.radius, outside);

  // ---- 窓を出す・隠す ----
  // 隠す・出すは、窓を本当に閉じたり開いたりせず、「透明にしてクリックも素通しにする」で行う。理由は 2 つ:
  //   - macOS は窓を開くたびに、中央から広がるようなアニメーションを付ける。透明度の切り替えなら一瞬で終わる
  //   - 窓を閉じると Chromium が描いた絵を捨てるので、開き直した瞬間に白い画面が見える。開いたままなら絵が残る
  function conceal() {
    win.setOpacity(0);
    win.setIgnoreMouseEvents(true);
    if (win.isFocused()) win.blur(); // 見えない窓がキー入力を受け取り続けないようにする
  }
  function reveal() {
    win.setIgnoreMouseEvents(false);
    win.setOpacity(1);
  }

  function show(rect) {
    // ポイントは整数にしか置けない。端をそれぞれ丸めて、幅の誤差が積み重ならないようにする
    const x = Math.round(rect.x), y = Math.round(rect.y);
    const bounds = { x, y, width: Math.round(rect.x + rect.width) - x, height: Math.round(rect.y + rect.height) - y };
    const cur = win.getBounds();
    if (cur.x !== bounds.x || cur.y !== bounds.y || cur.width !== bounds.width || cur.height !== bounds.height) {
      win.setBounds(bounds);
      layout(); // resize の知らせを待たずに並べ直す（ドラッグ中、中身が一瞬遅れて付いてくるのを防ぐ）
    }
    // 隠している間にページを入れ替えたとき（別のセッションに移ったとき）は、新しいページが描けるまで出すのを待つ。
    // 待たずに出すと、前のセッションのページや、描く前の白い下地が一瞬見える。描けたら tabs.js が poke で知らせてくる
    if (!shown && !ready()) return;
    if (!shown) {
      // 見えるようにするだけで、キーボードの入力先（フォーカス）は奪わない。Herdr で打っている最中に出ても邪魔しない
      reveal();
      shown = true;
      glueSeq = -1;
      log({ event: "show", bounds });
    }
    // 自分の窓が Herdr の窓の「すぐ上」に居るかを確かめる。間に挟まってよいのは Herdr 自身の窓
    // （全画面時のツールバーの帯など）だけ。毎回 moveAbove を呼ぶと無駄なので、窓の並びが変わったときだけ調べる
    if (glueSeq !== readingSeq) {
      glueSeq = readingSeq;
      const { host, above } = reading;
      const mine = above.findIndex((w) => w.pid === process.pid);
      const glued = mine >= 0 && above.slice(mine + 1).every((w) => w.pid === host.pid);
      // 「常に最前面」にはしない。Herdr のすぐ上に置くだけなので、他のアプリの窓が来ればちゃんと隠れる
      if (!glued) win.moveAbove(`window:${host.id}:0`);
    }
  }

  function hide() {
    if (!shown) return;
    conceal();
    shown = false;
    log({ event: "hide" });
  }

  // 最初に 1 回だけ、透明なまま窓を開いておく（開くときのアニメーションは、見えない状態で済ませる）
  conceal();
  win.showInactive();

  // ---- 判断して、その通りに動かす ----
  function tick() {
    if (stopped) return;
    const d = decide(m, inputs());
    m = d.m;
    if (d.want === "show") show(d.rect);
    else hide();
    // 位置が分からなければ測る。計算で追って出しているときは、落ち着いたら出したまま裏で測って確かめる
    if ((d.want === "measure" || d.verify) && !measuring) calibrate(d.key, reading.host, slot);
    Object.assign(status, { shown, rect: shown ? win.getBounds() : null, host: reading.host, calibrated: d.want === "show" && rects.has(d.key) });
    onChange();
  }

  async function calibrate(key, host, slotNow) {
    measuring = true;
    let r;
    try { r = await measure({ herdrApp: herdrApp(), file: shotFile, host, slot: slotNow }); }
    catch (e) { r = { ok: false, reason: String(e.message || e) }; }
    measuring = false;
    // 撮っている間にレイアウトや窓の位置が変わっていたら、この結果は古いので捨てる（次の tick で撮り直す）。
    // モーダルの有無は「列がどこにあるか」とは関係ないので、ここでは無視する（測れた位置はモーダルが開いても正しい）
    const fresh = decide(m, { ...inputs(), covered: false }).key === key;
    if (r.ok && fresh) {
      rects.set(key, r.rect);
      outside = r.outside;
      updateCorners();
    } else if (!r.ok && fresh && covered === false) {
      // 失敗を数えるのは、モーダルが開いていないと分かっているときだけ（モーダルの幕が列にかかると目印が見えず、測れなくて当然なので）
      const fails = m.failKey === key ? m.fails + 1 : 1;
      m = { ...m, failKey: key, fails, retryAt: Date.now() + (fails >= MAX_TRIES ? SLOW_RETRY_MS : RETRY_MS) };
    }
    log({ event: "calibrate", ok: r.ok, fresh, reason: r.reason, rect: r.rect, mark: r.mark, outside: r.outside, want: r.want, scale: r.scale, timing: r.timing, tries: r.ok ? undefined : m.fails });
    tick();
  }

  // ---- 材料を集める ----
  // Herdr の窓の位置と重なり順: tracker が変化のたびに 1 行の JSON で知らせてくる
  function runTracker(bin) {
    if (stopped) return;
    child = spawn(bin, [], { stdio: ["ignore", "pipe", "ignore"] });
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      try { reading = JSON.parse(line); readingSeq++; tick(); } catch { /* 壊れた行は無視 */ }
    });
    child.on("exit", (code) => {
      child = null;
      if (stopped) return;
      log({ event: "tracker-exit", code });
      setTimeout(() => runTracker(bin), 1000); // 予期せず落ちたら 1 秒後に起動し直す
    });
  }

  // 列の様子: slot.json の変化を拾う。fs.watch はファイルを「書き換え」でなく「置き換え」られると見失うことがあるので、
  // ファイルではなくフォルダを見張る（取りこぼしに備えて SLOT_POLL_MS ごとにも読み直す）
  const reloadSlot = () => {
    const s = readSlot(slotFile);
    if (!s || JSON.stringify(s) === JSON.stringify(slot)) return;
    const was = Boolean(slot?.visible);
    slot = s;
    if (Boolean(s.visible) !== was) onPane(Boolean(s.visible));
    onWidth(s.px, Boolean(s.visible));
    updateCorners();
    tick();
    pollHerdr(); // 列が出た直後は、定期の問い合わせを待たずに尋ねる
  };

  // モーダルの有無と、今見ているセッション: Herdr 自身に尋ねる（herdr-app status の overlays と tab）。
  // 間隔が長いと、モーダルが開いてから隠れるまで・別のセッションに切り替えてから隠れるまでの間、
  // ブラウザが上に見えてしまうので短く（HERDR_POLL_MS）する。1 回 0.01 秒ほどで終わる軽い問い合わせ（CPU は 1 コアの数 % 程度）。
  // 列が出ていない間は、戻ったら出すブラウザがほかのセッションに残っているとき（watching）だけ、間引いて尋ねる
  function pollHerdr() {
    if (stopped || asking) return;
    const visible = Boolean(slot?.visible);
    // モーダルの有無を尋ねていない間（列が出ていない・Herdr が画面に無い）の答えは古くなるので、「分からない」に戻しておく
    if (!reading.host || !visible) covered = null;
    if (!reading.host) return;
    if (!visible && !(watching() && ++idle % IDLE_EVERY === 0)) return;
    asking = true;
    execFile(herdrApp(), ["status"], { timeout: 2000 }, (e, out) => {
      asking = false;
      let st = null;
      try { st = e ? null : JSON.parse(out); } catch { /* 読めなければ「モーダルは出ていない・セッションは変わっていない」とみなす */ }
      if (st?.tab) onScope(st.tab);
      if (!slot?.visible) return; // モーダルの有無が要るのは、列が出ている間だけ
      const next = coveredBy(st?.overlays);
      if (next === covered) return;
      if (next || covered) log({ event: next ? "covered" : "uncovered" }); // 「分からない → 出ていない」は記録するほどではない
      covered = next;
      tick();
    });
  }
  // 自分の窓から入力先が離れた瞬間（＝Herdr 側を押した瞬間）は、モーダルが開いた可能性が高いので、待たずにすぐ尋ねる
  win.on("blur", pollHerdr);
  // 隠している窓には入力先を持たせない。窓を開いた瞬間（上の showInactive）は、隠したままでも入力先が回ってくる。
  // そのままにすると、Herdr で打ったキーが見えない窓に吸われ、Herdr に戻る最初のクリックも効かない
  // 記録は調査用: 「ブラウザから戻るクリックがすぐ効かない」が起きたとき、入力先がいつ移ったかを後から読めるようにする
  win.on("focus", () => { log({ event: "focus", shown }); if (!shown) win.blur(); });
  win.on("blur", () => log({ event: "blur" }));

  updateCorners();
  const watcher = fs.watch(stateDir, (_ev, name) => { if (!name || name === "slot.json") reloadSlot(); });
  const timers = [setInterval(tick, TICK_MS), setInterval(reloadSlot, SLOT_POLL_MS), setInterval(pollHerdr, HERDR_POLL_MS)];

  const src = path.join(__dirname, "tracker.swift"), bin = path.join(stateDir, "tracker");
  ensureTracker(src, bin).then(runTracker, (e) => log({ event: "error", where: "tracker-build", message: e.message }));

  // 起動した時点で列が出ているか・幅はいくつかを知らせる
  setImmediate(() => { onPane(Boolean(slot?.visible)); if (slot) onWidth(slot.px, Boolean(slot.visible)); });

  return {
    status,
    // 列を畳んでいる途中（true）は、列がまだ出ていても窓を隠しておく
    setBlocked(b) { if (blocked !== b) { blocked = b; tick(); } },
    // 判断の材料が変わったので、次の定期の判断を待たずに、いま判断し直す
    poke: tick,
    stop() {
      stopped = true;
      watcher.close();
      timers.forEach(clearInterval);
      if (child) child.kill();
    },
  };
}

module.exports = { startDock, decide, coveredBy };
