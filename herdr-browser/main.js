// herdr-browser: Herdr の窓の「browser」列の真上に、本物の Chromium の窓をぴったり重ねて表示する。
// Herdr の mod は Web ページを埋め込めないので、別の窓を重ねて「埋め込まれているように見せる」作戦。
// このファイルは起動・二重起動の防止・状態ファイルの書き出しだけを受け持ち、あとは次の部品に任せる:
//   - dock.js       … Herdr の窓を見張り、列の位置に窓を置く／隠す（tracker.swift が Herdr の窓の位置を知らせる）
//   - calibrate.js  … Herdr の画面写真から列の位置を実測する
//   - tabs.js       … タブ、ツールバー（toolbar.html/.js/.css と preload.js）、下の角の覆い（corner.html/.js/.css）
//   - Herdr の mod（~/.config/herdr-app/mods/browser-pane）… 列を目印の色で塗り、列の様子を slot.json に書く
// 使い方は同じフォルダの herdr-browser（シェルスクリプト）を参照。
const { app, BaseWindow, Menu } = require("electron");
const { execFile, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createTabs } = require("./tabs");
const { startDock } = require("./dock");

// 状態のフォルダ。同じ場所を herdr-browser（シェルスクリプト）・browser-pane の mod・Claude のフック
// （~/.claude/hooks/artifact-open-in-herdr.py）も使うので、変えるときは揃える
const STATE_DIR = path.join(os.homedir(), ".local/state/herdr-browser");
const STATE = path.join(STATE_DIR, "state.json");
const LOG = path.join(STATE_DIR, "log.jsonl");

// コマンドライン（例: <electron> /path/main.js open https://…）から「動詞」と「引数」を取り出す。
// Electron/Chromium は自分用の --xxx を混ぜることがあるので、-- で始まるものは除く
function parseArgs(argv) {
  const i = argv.findIndex((a) => a.endsWith("main.js"));
  const [verb = "", arg] = argv.slice(i + 1).filter((a) => !a.startsWith("--"));
  return { verb, arg };
}

fs.mkdirSync(STATE_DIR, { recursive: true });
app.setName("herdr-browser");
// Cookie やログイン状態の保存先。ここを固定しておくと、再起動してもログインが残る
app.setPath("userData", path.join(STATE_DIR, "profile"));

// 同時に 2 つ動かさない。2 つ目に起動されたプロセスは、自分の引数を 1 つ目に渡して（second-instance）すぐ終わる。
// こうすると `herdr-browser open …` を何度呼んでも、既に開いている窓にタブが増えるだけになる
const request = parseArgs(process.argv);
if (!app.requestSingleInstanceLock(request) || request.verb === "quit") {
  app.quit();
} else {
  start();
}

function start() {
  fs.writeFileSync(LOG, ""); // ログは起動のたびに空にする（調べたいのはたいてい直近の出来事なので）
  const log = (o) => fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), ...o }) + "\n");
  // main プロセスで例外が起きると Electron は画面にエラーの窓を出す。作業中の画面を邪魔しないよう記録だけにする
  process.on("uncaughtException", (e) => log({ event: "error", where: "uncaught", message: String(e.stack || e) }));
  process.on("SIGTERM", () => app.quit());

  // Dock にアイコンを出さない。Herdr の一部のように振る舞う補助アプリなので
  app.dock?.hide();

  let quitting = false, tabs = null, dock = null, lastState = "", herdrPath = null;

  // Finder や launchd から起動されると PATH が最小限で herdr-app が見つからないことがある。
  // そのときは、ログインシェルに一度だけ場所を尋ねて覚えておく
  function herdrApp() {
    if (herdrPath) return herdrPath;
    herdrPath = (process.env.PATH || "").split(":").map((d) => path.join(d, "herdr-app"))
      .find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } });
    if (!herdrPath) {
      try { herdrPath = execFileSync("/bin/zsh", ["-lc", "command -v herdr-app"], { encoding: "utf8", timeout: 5000 }).trim(); }
      catch { log({ event: "error", where: "herdr-app", message: "herdr-app が見つからない" }); }
    }
    return herdrPath || "herdr-app";
  }

  // Herdr の browser 列を出す／畳む。列が畳まれると mod が slot.json を書き換え、dock.js がそれを見て窓を隠す。
  // "browser" はレイアウト（~/.config/herdr-app/layouts/mine.json）での列の名前。mod の NODE と同じ
  function pane(show) {
    if (quitting && show) return;
    log({ event: show ? "pane-show" : "pane-hide" });
    execFile(herdrApp(), ["do", show ? "layout.show" : "layout.hide", "--id", "browser"], { timeout: 5000 },
      (e) => e && log({ event: "error", where: "pane", message: e.message }));
  }

  // 外から様子を確かめるための状態ファイル。書きかけを読まれないよう、別名で書いてから名前を付け替える
  function writeState(obj) {
    const s = JSON.stringify(obj);
    if (s === lastState) return;
    lastState = s;
    fs.writeFileSync(STATE + ".tmp", s + "\n");
    fs.renameSync(STATE + ".tmp", STATE);
  }
  const onChange = () => {
    if (!quitting && tabs && dock) writeState({ running: true, pid: process.pid, ...dock.status, tabs: tabs.list() });
  };

  function handle({ verb, arg }) {
    try {
      // open はどちらの形でも列を出す（既に出ていれば何も変わらない）
      if (verb === "open" && arg) { tabs.open(arg); pane(true); }
      else if (verb === "open") { tabs.ensureTab(); pane(true); }
      else if (verb === "quit") app.quit();
      log({ event: "command", verb, arg });
    } catch (e) {
      log({ event: "error", where: "command", verb, arg, message: e.message });
    }
  }

  app.on("second-instance", (_e, argv, _cwd, data) => handle(data && data.verb !== undefined ? data : parseArgs(argv)));

  app.on("before-quit", () => {
    if (quitting) return;
    quitting = true;
    dock?.stop(); // tracker の子プロセスもここで止める
    pane(false);
    writeState({ running: false });
    log({ event: "quit" });
  });
  app.on("window-all-closed", () => {}); // 窓が無くなっても勝手に終わらない（終わるのは quit のときだけ）

  app.whenReady().then(() => {
    // Electron の既定の User-Agent には「Electron/45.5.0」やアプリ名が入っている。Google のログインなどは
    // それを見て「普通のブラウザではない」と判断し断ってくるので、普通の Chrome と同じ形に整える
    app.userAgentFallback = app.userAgentFallback
      .replace(/\s(?!(?:Mozilla|AppleWebKit|Chrome|Safari)\/)[^\s/()]+\/\S+/g, "")
      .replace(/Chrome\/(\d+)[\d.]*/, "Chrome/$1.0.0.0");
    log({ event: "start", pid: process.pid, ua: app.userAgentFallback });

    // macOS では、コピー・貼り付けなどの ⌘C / ⌘V は「メニューの項目」が実行している。
    // Electron はメニューが無いとこれらのキーが効かないので、Dock に出ないアプリでも編集メニューだけは用意する
    Menu.setApplicationMenu(Menu.buildFromTemplate([{
      label: "Edit",
      submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
    }]));

    // type: "panel" は macOS の NSPanel（補助パネル）になる。クリックしても自分のアプリが前面に出てこない
    // （Herdr が「使用中のアプリ」のまま）ので、Herdr の全画面表示が崩れない
    const win = new BaseWindow({
      type: "panel", frame: false, show: false, hasShadow: false, acceptFirstMouse: true,
      // 角を丸く見せるため、窓そのものは透明にする。丸めた角の外側には、下にある Herdr の画面がそのまま見える
      roundedCorners: false, transparent: true, backgroundColor: "#00000000", width: 600, height: 800,
    });
    // panel は既定で「常に最前面」になるので、普通の高さに戻す。重なり順は dock.js が moveAbove で決める
    win.setAlwaysOnTop(false);
    // 全画面表示のアプリ（＝専用のデスクトップ）の上にも出られるようにする。
    // skipTransformProcessType: Dock に隠したアプリの種類を勝手に変えさせない（変わると Dock にアイコンが出る）
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });

    tabs = createTabs({ win, hidePane: () => pane(false), onChange });
    win.on("resize", tabs.layout); // dock.js も位置を変えた直後に layout を呼ぶ（こちらは、それ以外の理由で大きさが変わったとき用）
    dock = startDock({ win, stateDir: STATE_DIR, herdrApp, layout: tabs.layout, setCorners: tabs.setCorners, log, onChange });
    handle(request);
  });
}
