// keys.json の割り当てと、一覧の表（sheet.js）を突き合わせて「カテゴリ → 行」にまとめる。
// Herdr の部品は使わないので、node --test entries.test.mjs で確かめられる。

const MODS = { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘" };
const NAMES = {
  left: "←", right: "→", up: "↑", down: "↓", enter: "↵", backspace: "⌫", escape: "Esc",
  tab: "Tab", space: "Space", click: "クリック",
};

/** "cmd-alt-]" → "⌥⌘]"。修飾キーは Mac のメニューと同じ順（⌃⌥⇧⌘）に並べる。 */
export function keycap(spec) {
  return spec.split(" ").map((stroke) => {
    const held = new Set();
    let rest = stroke;
    for (let m; (m = /^(ctrl|alt|shift|cmd)-(?=.)/.exec(rest)); rest = rest.slice(m[0].length)) held.add(m[1]);
    const key = NAMES[rest] ?? (rest.length === 1 || /^\d–\d$/.test(rest) ? rest.toUpperCase() : rest[0].toUpperCase() + rest.slice(1));
    return Object.keys(MODS).filter((m) => held.has(m)).map((m) => MODS[m]).join("") + key;
  }).join(" ");
}

/**
 * 動作 → その動作を呼ぶキーの一覧。
 * - いまのレイアウト用の割り当て（layout:<名前>）が同じキーを使っていれば、全体用（global）のほうは出さない
 * - ほかのレイアウト用の割り当ては出さない
 * - "mod:x > Input"（入力欄の中）は "mod:x" と同じものとして重複を除く
 * - cmd-1 … cmd-9 のような並びは "tab.select:#" という 1 つの動作、キーは "cmd-1–9" にまとめる
 */
export function bindings(bound, layout) {
  const mine = `layout:${layout}`;
  const kept = bound
    .map((b) => ({ ...b, section: b.section.replace(/ > .*$/, "") }))
    .filter((b) => !b.section.startsWith("layout:") || b.section === mine);
  const taken = new Set(kept.filter((b) => b.section === mine).map((b) => b.keys));
  const live = kept.filter((b) => !(b.section === "global" && taken.has(b.keys)));

  const numbered = (b) => {
    const m = /^(.+):([1-9])$/.exec(b.action);
    return m && b.keys.endsWith(m[2]) ? { id: `${b.section}|${m[1]}|${b.keys.slice(0, -1)}`, base: m[1], digit: Number(m[2]) } : null;
  };
  const runs = new Map();
  for (const b of live) {
    const n = numbered(b);
    if (n) runs.set(n.id, [...(runs.get(n.id) ?? []), n.digit]);
  }

  const out = new Map(); // 動作 → { keys, section }
  const add = (action, keys, section) => {
    const e = out.get(action) ?? { keys: [], section };
    if (!e.keys.includes(keys)) e.keys.push(keys);
    out.set(action, e);
  };
  for (const b of live) {
    const n = numbered(b), run = n ? runs.get(n.id) : null;
    if (run && run.length >= 3) add(`${n.base}:#`, `${b.keys.slice(0, -1)}${Math.min(...run)}–${Math.max(...run)}`, b.section);
    else add(b.action, b.keys, b.section);
  }
  return out;
}

/**
 * 一覧に出す中身: [{ cat, rows: [{ label, keys, star? }] }]（star: 覚えたい行）。カテゴリも行も表（sheet）に書いた順。
 * 表の行は { label, actions }（キーは keys.json から引く）か { label, keys }（keys.json に無い固定のキー）。
 * - 表にあっても、キーが割り当てられていない動作の行は出さない
 * - キーが割り当てられているのに表に無い動作は、最後に「説明なし」として動作名のまま出す（書き忘れに気づくため）
 */
export function sheetRows(bound, sheet, layout) {
  const map = bindings(bound, layout);
  const used = new Set();
  const cats = sheet.map(([cat, rows]) => ({
    cat,
    rows: rows.map((r) => {
      const star = r.star ? { star: true } : {};
      if (r.keys) return { label: r.label, keys: r.keys, ...star };
      r.actions.forEach((a) => used.add(a));
      return { label: r.label, keys: r.actions.flatMap((a) => map.get(a)?.keys ?? []), ...star };
    }).filter((r) => r.keys.length > 0),
  }));
  const rest = new Map();
  for (const [action, e] of map) {
    if (used.has(action)) continue;
    const cat = e.section.startsWith("mod:") ? `${e.section.slice(4)} の中（説明なし）` : "説明なし";
    rest.set(cat, [...(rest.get(cat) ?? []), { label: action, keys: e.keys }]);
  }
  return [...cats, ...[...rest].map(([cat, rows]) => ({ cat, rows }))].filter((c) => c.rows.length > 0);
}

/** 絞り込み: カテゴリ名・説明・キー（"cmd-/" と "⌘/" のどちらでも）のどれかに含まれる行だけ残す。 */
export function narrow(cats, query) {
  const q = query.trim().toLowerCase();
  if (!q) return cats;
  return cats.map(({ cat, rows }) => ({
    cat,
    rows: cat.toLowerCase().includes(q) ? rows
      : rows.filter((r) => [r.label, ...r.keys, ...r.keys.map(keycap)].join(" ").toLowerCase().includes(q)),
  })).filter((c) => c.rows.length > 0);
}

/** カテゴリを、表の順のまま「いちばん短い列」へ順に積む。先頭のカテゴリほど上に来る。 */
export function columns(cats, count, height) {
  const cols = Array.from({ length: Math.max(1, count) }, () => ({ h: 0, cats: [] }));
  for (const c of cats) {
    const col = cols.reduce((a, b) => (b.h < a.h ? b : a));
    col.cats.push(c);
    col.h += height(c);
  }
  return cols.map((c) => c.cats);
}
