// 親子の木（親イシューの下に子を並べる。画面の部品もアプリの機能も使わない。node --test で試せる）。

// 親子の木を、上から描く順の行にする: [{ item, depth, key, kids, open, hidden, inside }]。
//   key     その行を指す名前（イシューの ID。たたんだ行を覚えるのに使う）
//   kids    すぐ下の子の数（0 なら開閉できない）
//   open    開いているか（folded に key が入っていれば、たたんでいる）
//   hidden  たたんで隠している行の項目の id（子・孫ぜんぶ。開いていれば空）
//   inside  たたんで隠しているタスク（子を持たない行）の項目。並びの順（開いていれば空）。たたんだ親の行に、棒を重ねて出すのに使う
//   - 親が自分の担当分にあればその下へ。無ければ、その親を「つなぎの行」（outside: true）として入れる。
//     つなぎの行は、閉じた親（closed）と、開いているが自分の担当ではない親。プロジェクトでの日付と、進行中か（doing）、担当者（who。読んでいない控えなら null）を持たせる
//   - 兄弟の順は、期限の早い順。実際に動くのはタスク（子を持たない行）なので、親の位置は、下にあるタスクの
//     いちばん早い期限で決める（期限の近いタスクを含む枝が上に来る）。親自身の期限は使わない
//     （親の期限が古いまま残っていても、枝が上に来ないように）。
//     ただし、下のタスクに期限が 1 つも無い親だけは、自身の期限で代える（期限を入れた親が、下のタスクが
//     期限なしというだけで最後に沈まないように）。つなぎの行は代えない（閉じた親の古い期限で、枝が上に来てしまうため）。
//     期限が決まらない枝は最後。同じ期限なら題名の順
export function tree(items, folded = new Set()) {
  const mine = new Map(items.filter((i) => i.issue).map((i) => [i.issue, i]));
  const nodes = new Map();
  const get = (key, make) => { if (!nodes.has(key)) nodes.set(key, { key, item: make(), kids: [], child: false }); return nodes.get(key); };
  for (const item of items) {
    let below = get(item.issue ?? item.id, () => item);
    for (const p of item.parents ?? []) {
      const above = get(p.issue, () => mine.get(p.issue)
        ?? { id: `outside:${p.issue}`, outside: true, project: item.project, title: p.title, ref: p.ref, url: p.url, closed: p.closed, doing: Boolean(p.doing), who: p.who ?? null, start: p.start ?? null, end: p.end ?? null });
      if (!above.kids.includes(below)) above.kids.push(below);
      below.child = true;
      below = above;
    }
  }
  const NONE = "9999"; // 期限が決まらない（最後に並べる）
  // その枝を並べるときの期限（"2026-12-08" か NONE）。一度決めたら n.soon に覚えておく（同じ枝を何度もたどらない）
  const soonest = (n) => {
    if (n.soon === undefined) {
      // 子の枝ごとに決めた期限のうち、いちばん早いもの（決まらない枝は除く）。タスクには子が無いので、いつも無し
      const below = n.kids.map(soonest).filter((d) => d !== NONE).sort()[0];
      // 下で決まらないとき（タスク、または下のタスクに期限が 1 つも無い親）は、自身の期限で代える。つなぎの行は代えない
      const own = (!n.item.outside && n.item.end) || NONE;
      n.soon = below ?? own;
    }
    return n.soon;
  };
  const order = (list) => list.sort((a, b) => soonest(a).localeCompare(soonest(b)) || a.item.title.localeCompare(b.item.title));
  const out = [];
  const under = (n) => n.kids.flatMap((k) => [k.item.id, ...under(k)]);
  const tasks = (n) => order(n.kids).flatMap((k) => (k.kids.length ? tasks(k) : [k.item]));
  const walk = (list, depth) => {
    for (const n of order(list)) {
      const open = !folded.has(n.key);
      out.push({ item: n.item, depth, key: n.key, kids: n.kids.length, open, hidden: open ? [] : under(n), inside: open ? [] : tasks(n) });
      if (open) walk(n.kids, depth + 1);
    }
  };
  walk([...nodes.values()].filter((n) => !n.child), 0);
  return out;
}
