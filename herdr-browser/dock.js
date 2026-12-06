// 「Herdr の窓の、ブラウザ用の列の真上に自分の窓を重ねる」ための見張り役。
// 材料は 3 つ: tracker（Herdr の窓の位置と重なり順）、slot.json（列が出ているか・大きさ）、時刻。
// 判断そのものは decide() という「材料を受け取って、どうしたいかを返すだけ」の関数にまとめ、
// 実際に窓を動かす部分（driver）と分けている。こうすると判断の筋道を追いやすく、試しやすい。
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { measure } = require("./calibrate");

const STABLE_MS = 250; // Herdr の窓が同じ場所にこれだけ留まってから表示する
const RETRY_MS = 400, MAX_TRIES = 10; // 実測に失敗したときの再挑戦の間隔と回数
const SETTLE_MS = 300; // 列の大きさがこれだけ変わらなければ「ドラッグが終わった」とみなし、位置を実測で確かめる

// 判断の本体。m は前回までの記憶（呼ぶたびに更新して返す）。
// 返す want は "hide"（隠す）/ "measure"（位置を実測したい）/ "show"（rect の位置に出す）のどれか。
// "show" に verify: true が付いているときは「出したまま、裏で実測して確かめてほしい」の意味。
function decide(m, { host, slot, now, rects }) {
  const hostKey = host ? `${host.id}:${host.x}:${host.y}:${host.w}:${host.h}` : null;
  // 画面の切り替え（デスクトップが横にすべるアニメーション）の間、Herdr の窓は移動中の位置
  // （x = 2001, 836, 268 …）として報告される。位置が変わったら即座に隠し、落ち着くまで待つ
  if (hostKey !== m.hostKey) m = { ...m, hostKey, since: now };
  if (!host || !slot || !slot.visible || !slot.size) return { m, want: "hide", key: null };
  if (now - m.since < STABLE_MS) return { m, want: "hide", key: null };
  // 実測の結果は「窓の位置・大きさ」「レイアウトの形」「列の大きさ」が同じ間だけ使い回せる
  const slotKey = `${slot.shape}|${slot.size.width}x${slot.size.height}`;
  if (slotKey !== m.slotKey) m = { ...m, slotKey, slotSince: now };
  const key = `${hostKey}|${slotKey}`;
  const failing = m.failKey === key && (m.fails >= MAX_TRIES || now < m.retryAt);
  if (rects.has(key)) {
    // 実測した位置を「基準」として覚えておく（下の、計算で追うときの出発点）。
    // zoom はレイアウトの長さ 1 が画面の何ポイントにあたるか（アプリの拡大率）
    const rect = rects.get(key);
    m = { ...m, base: { hostKey, struct: slot.struct, rect, rightPx: slot.rightPx || 0, zoom: slot.px ? slot.size.width / slot.px : 0 } };
    return { m, want: "show", key, rect };
  }
  // 列の幅だけが変わったとき（端をドラッグしている最中など）は、隠して撮り直す代わりに、基準から計算で位置を追う。
  // 出ている列の顔ぶれ（struct）が同じなら、列の右端は「右隣の列たちの幅が変わったぶん」しか動かない。
  // だから 新しい右端 = 基準の右端 −（右隣の幅の増えたぶん）、新しい左端 = 新しい右端 − 新しい幅。
  // 計算はあくまで近似なので、ドラッグが終わったら（SETTLE_MS）出したまま裏で実測して、ずれていれば直す
  const base = m.base;
  if (base && base.zoom && base.hostKey === hostKey && base.struct !== undefined && base.struct === slot.struct) {
    const right = base.rect.x + base.rect.width - ((slot.rightPx || 0) - base.rightPx) * base.zoom;
    const rect = { x: right - slot.size.width, y: base.rect.y, width: slot.size.width, height: slot.size.height };
    return { m, want: "show", key, rect, verify: !failing && now - m.slotSince >= SETTLE_MS };
  }
  if (failing) return { m, want: "hide", key };
  return { m, want: "measure", key };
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

// 見張りを始める。win は自分の窓、onChange は状態が変わったときに main.js へ知らせる関数
function startDock({ win, stateDir, herdrApp, layout, setCorners, log, onChange }) {
  const slotFile = path.join(stateDir, "slot.json");
  const shotFile = path.join(stateDir, "shot.png");
  const rects = new Map();
  let m = { hostKey: null, since: 0 }, reading = { host: null, above: [] }, readingSeq = 0, glueSeq = -1;
  let slot = readSlot(slotFile), measuring = false, shown = false, child = null, stopped = false;
  let outside = null; // 列の角の外側の色（最後に実測したもの）
  const status = { shown: false, rect: null, host: null, calibrated: false };

  function tick() {
    if (stopped) return;
    setCorners(slot?.radius, outside); // 角の丸み（列の mod がレイアウトの設定から求めて知らせてくる）と、角の外側の色（実測で分かる）
    const d = decide(m, { host: reading.host, slot, now: Date.now(), rects });
    m = d.m;
    if (d.want === "measure" && !measuring) calibrate(d.key, reading.host, slot);
    if (d.want === "show") {
      show(d.rect);
      if (d.verify && !measuring) calibrate(d.key, reading.host, slot); // 出したまま、裏で実測して確かめる
    } else if (shown) { win.hide(); shown = false; log({ event: "hide" }); }
    Object.assign(status, { shown, rect: shown ? win.getBounds() : null, host: reading.host, calibrated: d.want === "show" && rects.has(d.key) });
    onChange();
  }

  async function calibrate(key, host, slotNow) {
    measuring = true;
    let r;
    try { r = await measure({ herdrApp: herdrApp(), file: shotFile, host, slot: slotNow }); }
    catch (e) { r = { ok: false, reason: String(e.message || e) }; }
    measuring = false;
    // 撮っている間にレイアウトや窓の位置が変わっていたら、この結果は古いので捨てる（次の tick で撮り直す）
    const fresh = decide(m, { host: reading.host, slot, now: Date.now(), rects }).key === key;
    if (r.ok && fresh) { rects.set(key, r.rect); outside = r.outside; }
    else if (!r.ok && fresh) {
      m = m.failKey === key ? { ...m, fails: m.fails + 1 } : { ...m, failKey: key, fails: 1 };
      m.retryAt = Date.now() + RETRY_MS;
    }
    log({ event: "calibrate", ok: r.ok, fresh, reason: r.reason, rect: r.rect, mark: r.mark, outside: r.outside, want: r.want, scale: r.scale, timing: r.timing, tries: r.ok ? undefined : m.fails });
    tick();
  }

  function show(rect) {
    // ポイントは整数にしか置けない。端をそれぞれ丸めて、幅の誤差が積み重ならないようにする
    const x = Math.round(rect.x), y = Math.round(rect.y);
    const bounds = { x, y, width: Math.round(rect.x + rect.width) - x, height: Math.round(rect.y + rect.height) - y };
    const cur = win.getBounds();
    if (cur.x !== bounds.x || cur.y !== bounds.y || cur.width !== bounds.width || cur.height !== bounds.height) {
      win.setBounds(bounds);
      layout();
    }
    if (!shown) {
      // showInactive: 表示はするが、キーボードの入力先（フォーカス）は奪わない。Herdr で打っている最中に出ても邪魔しない
      win.showInactive();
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

  // slot.json の変化を拾う。fs.watch はファイルを「書き換え」でなく「置き換え」られると見失うことがあるので、
  // ファイルではなくフォルダを見張る。それでも取りこぼしに備えて 500 ms ごとにも読み直す
  const reloadSlot = () => {
    const s = readSlot(slotFile);
    if (s && JSON.stringify(s) !== JSON.stringify(slot)) { slot = s; tick(); }
  };
  const watcher = fs.watch(stateDir, (_ev, name) => { if (!name || name === "slot.json") reloadSlot(); });
  const timers = [setInterval(reloadSlot, 500), setInterval(tick, 100)]; // 100 ms ごとの tick は「250 ms 待つ」を進めるため

  const src = path.join(__dirname, "tracker.swift"), bin = path.join(stateDir, "tracker");
  ensureTracker(src, bin).then(runTracker, (e) => log({ event: "error", where: "tracker-build", message: e.message }));

  return {
    status,
    stop() {
      stopped = true;
      watcher.close();
      timers.forEach(clearInterval);
      if (child) child.kill();
    },
  };
}

module.exports = { startDock, decide };
