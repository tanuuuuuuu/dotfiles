// URL の # 以降で「どちらの角か, 丸み, 外側の色」を受け取る（例: #left,13,0b0c10）。
// 円の中心は、左下の角なら箱の右上、右下の角なら箱の左上。円の内側は透明（ページが見える）、外側だけ色を塗る
function paint() {
  const [side, radius, color] = decodeURIComponent(location.hash.slice(1)).split(",");
  const r = Number(radius) || 0;
  document.body.style.background =
    `radial-gradient(circle at ${side === "left" ? "100% 0" : "0 0"}, transparent ${r - 0.5}px, #${color} ${r + 0.5}px)`;
}
paint();
// 丸みや色が変わると # 以降だけが変わる。そのときページは読み込み直されないので、自分で塗り直す
addEventListener("hashchange", paint);
