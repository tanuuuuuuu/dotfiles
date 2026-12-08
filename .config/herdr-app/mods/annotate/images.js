// 付ける画像の置き場。アプリのフォルダの中に写しを置く（画面に出せるのはアプリのフォルダの中の画像だけ。
// 元の場所のファイルが消えても、送った先のエージェントが読める）。
// 置き場への写しと、クリップボードからの書き出しはアプリの機能（exec）を使うので、node --test では試せない
import { appHome, exec, notify } from "herdr";

export const IMAGES = "annotate-images"; // アプリのフォルダからの場所（画面に出すときは、この下のファイル名で指す）
const IMAGE_DIR = () => `${appHome()}/${IMAGES}`;
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|heic|bmp|tiff?)$/i;

// 置き場の中のファイル名 name の、ファイルの場所（送る文章に書く）
export const imagePath = (name) => `${IMAGE_DIR()}/${name}`;

// 画像を置き場に写す。写せたものから順に add(写しのファイル名) を呼ぶ。画像が 1 つも無ければ知らせる
export async function copyIn(paths, add) {
  const dir = IMAGE_DIR();
  await exec("mkdir", ["-p", dir]);
  let n = 0;
  for (const path of paths.filter((p) => IMAGE_FILE.test(p))) {
    const name = `${Date.now()}-${n++}${path.slice(path.lastIndexOf(".")).toLowerCase()}`;
    const r = await exec("cp", [path, `${dir}/${name}`]).catch(() => null);
    if (r?.code === 0) add(name);
  }
  if (!n) notify({ title: "画像ではありません", body: "png・jpg などの画像を選んでください", level: "warning", timeout: 4000 });
}

// クリップボードの中身を、付けられる形で取り出す（スクリーンショットを貼る場合）。返すのは
//   { name }  画像そのものだった: 置き場に書き出したファイル名
//   { file }  ファイルがコピーされていた（Finder でのコピーなど）: そのファイルの場所（写すのは copyIn）
//   null      どちらでもない（知らせを出してある）
export async function fromClipboard() {
  const dir = IMAGE_DIR(), name = `${Date.now()}.png`, file = `${dir}/${name}`;
  await exec("mkdir", ["-p", dir]);
  await exec("osascript", [
    "-e", `set f to open for access POSIX file "${file}" with write permission`,
    "-e", "write (the clipboard as «class PNGf») to f",
    "-e", "close access f",
  ]).catch(() => null);
  const saved = await exec("test", ["-s", file]).then((r) => r.code === 0, () => false);
  if (saved) return { name };
  await exec("rm", ["-f", file]).catch(() => null); // 中身の無いファイルが残ったときの後始末
  const copied = await exec("osascript", ["-e", "POSIX path of (the clipboard as «class furl»)"]).catch(() => null);
  if (copied?.code === 0 && copied.stdout.trim()) return { file: copied.stdout.trim() };
  notify({ title: "画像を貼れませんでした", body: "クリップボードに画像がありません", level: "warning", timeout: 4000 });
  return null;
}
