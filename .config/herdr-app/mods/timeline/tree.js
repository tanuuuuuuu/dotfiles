// 親子の木（親イシューの下に子を並べる。画面の部品もアプリの機能も使わない。node --test で試せる）。

// 親子の木を、上から描く順の行にする: [{ item, depth, key, kids, open, hidden }]。
//   key     その行を指す名前（イシューの ID。たたんだ行を覚えるのに使う）
//   kids    すぐ下の子の数（0 なら開閉できない）
//   open    開いているか（folded に key が入っていれば、たたんでいる）
//   hidden  たたんで隠している行の項目の id（子・孫ぜんぶ。開いていれば空）
//   - 親が自分の担当分にあればその下へ。無ければ、その親を「つなぎの行」（outside: true）として入れる。
//     つなぎの行は、閉じた親（closed）と、開いているが自分の担当ではない親。プロジェクトでの日付と、進行中か（doing）、担当者（who。読んでいない控えなら null）を持たせる
//   - 兄弟の順は「その枝でいちばん早い期限」の早い順（期限の近い仕事を含む枝が上に来る）。期限が 1 つも無い枝は最後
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
  // つなぎの行そのものの期限は順番に使わない（閉じた親の古い期限で、枝が上に来てしまうため）
  const soonest = (n) => (n.soon ??= [(!n.item.outside && n.item.end) || "9999", ...n.kids.map(soonest)].sort()[0]);
  const order = (list) => list.sort((a, b) => soonest(a).localeCompare(soonest(b)) || a.item.title.localeCompare(b.item.title));
  const out = [];
  const under = (n) => n.kids.flatMap((k) => [k.item.id, ...under(k)]);
  const walk = (list, depth) => {
    for (const n of order(list)) {
      const open = !folded.has(n.key);
      out.push({ item: n.item, depth, key: n.key, kids: n.kids.length, open, hidden: open ? [] : under(n) });
      if (open) walk(n.kids, depth + 1);
    }
  };
  walk([...nodes.values()].filter((n) => !n.child), 0);
  return out;
}
