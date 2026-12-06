// ツールバー（HTML）と main プロセスの間の、小さな窓口。
// ツールバーの中からは Node や Electron の機能に直接触れさせない（sandbox / contextIsolation）。
// 代わりに、ここで用意した window.hb の 3 つの関数だけを使わせる。触れる範囲を最小にしておくと安全で、見通しもよい
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("hb", {
  send: (cmd, arg) => ipcRenderer.send("toolbar", cmd, arg),
  onState: (cb) => ipcRenderer.on("state", (_e, state) => cb(state)),
  onFocusAddress: (cb) => ipcRenderer.on("focus-address", () => cb()),
});
