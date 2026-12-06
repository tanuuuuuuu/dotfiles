// 図の配置（どのタスクをどこに置くか）と、矢印の線の形。
import { PathBuilder } from "gpui-kit";

export const CARD_W = 232, CARD_H = 96;
const GAP_X = 72, GAP_Y = 16, PAD = 28;

// タスクの置き場所を決める。列 = layer（依存をたどった深さ。delegate-dag が計算済み）。
// 列の中の順番は、依存先（左の列）の平均の高さが近い順にして、線の交差を減らす。
// 短い列は縦の中央に寄せて、線の傾きを小さくする。
export function place(tasks) {
  const columns = [];
  for (const task of tasks) (columns[task.layer] ??= []).push(task);
  const row = {};
  columns.forEach((column, i) => {
    if (i > 0) {
      const lean = (task) => {
        const rows = task.needs.map((n) => row[n]).filter((r) => r !== undefined);
        return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Infinity;
      };
      const order = new Map(column.map((task, k) => [task.id, k]));
      column.sort((a, b) => lean(a) - lean(b) || order.get(a.id) - order.get(b.id));
    }
    column.forEach((task, k) => { row[task.id] = k; });
  });

  const tallest = Math.max(...columns.map((c) => c.length));
  const step = CARD_H + GAP_Y;
  const at = {};
  columns.forEach((column, i) => {
    const top = PAD + ((tallest - column.length) * step) / 2;
    column.forEach((task, k) => { at[task.id] = { x: PAD + i * (CARD_W + GAP_X), y: top + k * step }; });
  });
  return {
    at,
    width: PAD * 2 + columns.length * CARD_W + (columns.length - 1) * GAP_X,
    height: PAD * 2 + tallest * step - GAP_Y,
  };
}

const ARROW = 7; // 矢じりの長さ

// from のカードの右端から to のカードの左端へ、S 字の曲線を引く
export function edgePath(from, to) {
  const x0 = from.x + CARD_W, y0 = from.y + CARD_H / 2;
  const x1 = to.x - ARROW, y1 = to.y + CARD_H / 2;
  const bend = Math.max(24, (x1 - x0) / 2);
  return PathBuilder.stroke(1.5).move_to(x0, y0)
    .cubic_bezier_to(x1, y1, x0 + bend, y0, x1 - bend, y1).build();
}

export function arrowHead(to) {
  const x = to.x, y = to.y + CARD_H / 2;
  return PathBuilder.fill().add_polygon([[x, y], [x - ARROW, y - 4], [x - ARROW, y + 4]], true).build();
}
