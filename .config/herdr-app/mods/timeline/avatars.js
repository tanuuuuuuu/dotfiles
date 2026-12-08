// 担当者のアバター画像（タイムラインの「担当」の列の丸アイコン）。GitHub から 1 人につき 1 回だけ取ってきて、
// アプリの data フォルダに置く（mod のフォルダは公開している dotfiles の中なので、そこには置かない）。
// 一度取った画像は取り直さない（変えた人の画像を新しくしたいときは、data/timeline/avatars を消す）。
// いま取ってきたばかりの画像は、この画面を開いている間は描けない（image() が空白になる。待っても描き直しても
// 変わらず、画面を開き直すと出る、と実測）。なので、取ってきた回は頭文字の丸のままにして、次に開いたときから画像を出す
import * as fs from "fs/promises";
import { appHome, exec } from "herdr";

const DIR = "data/timeline/avatars";

export function avatars() {
  const state = {}; // login → "loading" | "ready"（前から置いてあった）| "fresh"（いま取ってきた）| "missing"
  const file = (login) => `${DIR}/${login.replace(/[^\w-]/g, "_")}.png`;
  return {
    // 描ける画像の場所（image() に渡す形）。まだ無ければ null
    path: (login) => (state[login] === "ready" ? file(login) : null),
    // people（[{ login, avatar }]）のうち、まだ調べていない人の画像を用意する。描ける画像が 1 つでも増えたら true
    async load(people) {
      const unseen = [...new Map(people.map((p) => [p.login, p])).values()].filter((p) => state[p.login] === undefined);
      for (const p of unseen) state[p.login] = "loading";
      const got = await Promise.all(unseen.map(async (p) => {
        try {
          const path = `${appHome()}/${file(p.login)}`;
          if (await fs.exists(path)) { state[p.login] = "ready"; return true; }
          await fs.mkdir(`${appHome()}/${DIR}`, { recursive: true });
          const r = await exec("curl", ["-sfL", "--max-time", "10", "-o", path, p.avatar ?? `https://github.com/${p.login}.png?size=64`]);
          state[p.login] = r.code === 0 ? "fresh" : "missing";
        } catch {
          state[p.login] = "missing";
        }
        return false; // 頭文字の丸のままにする
      }));
      return got.some(Boolean);
    },
  };
}
