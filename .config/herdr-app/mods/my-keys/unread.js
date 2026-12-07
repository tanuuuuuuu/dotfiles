// 次に見に行くエージェントを選ぶ。Herdr の部品は使わないので、node --test unread.test.mjs で確かめられる。
//
// 対象は「入力待ち（blocked）」と「終わったがまだ見ていない（done）」。入力待ちを先に回る。
// いま見ているエージェントが対象なら、その次へ進む（入力待ちは見ても消えないので、同じ所に留まらないように）。
// 返すのは飛び先のエージェント。いま見ているもの以外に対象が無ければ null。
export function nextUnread(agents) {
  const waiting = [...agents.filter((a) => a.status === "blocked"), ...agents.filter((a) => a.status === "done")];
  const at = waiting.findIndex((a) => a.focused);
  const next = waiting[(at + 1) % (waiting.length || 1)];
  return next && !next.focused ? next : null;
}
