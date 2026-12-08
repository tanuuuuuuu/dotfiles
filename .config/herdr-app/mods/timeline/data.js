// タイムラインの中身を決める計算だけを集めたもの（画面の部品もアプリの機能も使わない。node --test で試せる）。
//   - GitHub への問い合わせ文と、その答えを 1 件ずつの形に直す処理
//   - どのプロジェクトを出すか（開いたスペースのフォルダで決める）
//   - 期限のある・なしの仕分けと並べ替え
//   - 「注意」の判定（期限なし・期限切れ・動きなし・遅れ気味・ブロック中・閉じ忘れ）
//   - 親子の木（親イシューの下に子を並べる。自分の担当ではない親も、つなぎとして入れる）
//   - 休みの日（土日と日本の祝日）。週の目盛りのとき、背景に帯を引くのに使う
//   - 横軸（いつからいつまでを描くか、月の区切り）
// 日付は "2026-12-08" の文字列で持ち、計算するときだけ「1970-01-01 からの日数」に直す。

const DAY = 86400000;
export const day = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
const parts = (n) => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
// 期間の列に出す文字: { start, end }（無い日付は null）。日付は「26/12/01」の形（年は下 2 桁。いつも年を付ける）
export function period(item) {
  const show = (iso) => (iso ? iso.slice(2).replaceAll("-", "/") : null);
  return { start: show(item.start), end: show(item.end) };
}

// 今日の日付。その人の時計（日本時間）での年月日を使う
export const today = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

// プロジェクトの項目のうち、絞り込み（$q）に当たるものを 100 件ずつ読む。
// 日付と進捗率のフィールドの名前はプロジェクトごとに違うので、変数（$s / $e / $p）で渡す
// （進捗率のフィールドが無いプロジェクトは空の名前を渡す。答えは null になる）。
// 子イシューの更新日も読む: 親のイシュー自体は動いていなくても、子が動いていれば「動きなし」ではないため。
// 親は 3 つ上まで読む（実際の深さは最大 4 階層だった。それより上があっても、読んだところを根として出すだけ）。
// 親については、同じプロジェクトでの日付も読む（閉じた親を、期間つきで出すため）。
export const QUERY = `query($o:String!,$n:Int!,$q:String!,$s:String!,$e:String!,$p:String!,$after:String){
  repositoryOwner(login:$o){ ... on ProjectV2Owner{ projectV2(number:$n){ id
    items(first:100, after:$after, query:$q){ pageInfo{ hasNextPage endCursor } nodes{ id updatedAt
      status: fieldValueByName(name:"Status"){ ... on ProjectV2ItemFieldSingleSelectValue{ name } }
      start: fieldValueByName(name:$s){ ... on ProjectV2ItemFieldDateValue{ date } }
      end: fieldValueByName(name:$e){ ... on ProjectV2ItemFieldDateValue{ date } }
      progress: fieldValueByName(name:$p){ ... on ProjectV2ItemFieldNumberValue{ number } }
      content{ __typename
        ... on Issue{ id number title url updatedAt repository{ name }
          parent{ ...P parent{ ...P parent{ ...P } } }
          subIssuesSummary{ total completed }
          subIssues(first:100){ nodes{ updatedAt } }
          blockedBy(first:10){ nodes{ number title state repository{ name } } } }
        ... on PullRequest{ id number title url updatedAt repository{ name } }
        ... on DraftIssue{ title updatedAt } } } } } } } }
fragment P on Issue{ id number title url state repository{ name }
  projectItems(first:10){ nodes{ project{ id }
    start: fieldValueByName(name:$s){ ... on ProjectV2ItemFieldDateValue{ date } }
    end: fieldValueByName(name:$e){ ... on ProjectV2ItemFieldDateValue{ date } } } } }`;

// gh に渡す引数。after は 2 ページ目以降の続きの位置
export function args(project, after) {
  return ["api", "graphql", "-f", `query=${QUERY}`, "-f", `o=${project.owner}`, "-F", `n=${project.number}`,
    "-f", `q=${project.filter ?? "assignee:@me is:open"}`, "-f", `s=${project.start}`, "-f", `e=${project.end}`, "-f", `p=${project.progress ?? ""}`,
    ...(after ? ["-f", `after=${after}`] : [])];
}

// 答えの 1 ページ分。project はプロジェクトの ID（親イシューの日付を、同じプロジェクトのものから拾うのに使う）。
// プロジェクトが見つからない（番号ちがい・権限なし）ときは理由を投げる
export function page(json) {
  const items = json?.data?.repositoryOwner?.projectV2?.items;
  if (!items) throw new Error(json?.errors?.[0]?.message ?? "プロジェクトが見つかりません");
  return { nodes: items.nodes ?? [], next: items.pageInfo?.hasNextPage ? items.pageInfo.endCursor : null, project: json.data.repositoryOwner.projectV2.id ?? null };
}

const refOf = (c) => (c.number ? `${c.repository?.name ?? ""}#${c.number}` : "下書き");

export function shape(project, node, projectId = null) {
  const c = node.content ?? {};
  const status = node.status?.name ?? null;
  const sub = c.subIssuesSummary?.total ? { total: c.subIssuesSummary.total, done: c.subIssuesSummary.completed } : null;
  // 進み具合（0〜1）。本人が入れた進捗率（0〜100 の数）があればそれ、無ければ子イシューの完了の割合。
  // 両方あると大きく食い違うことがある（子は数で数えるだけなので）。本人の見立てを優先する
  const entered = node.progress?.number;
  const progress = entered != null ? Math.min(1, Math.max(0, entered / 100)) : sub ? sub.done / sub.total : null;
  // 最後に動いた日: イシュー本体・プロジェクトの項目（日付や Status の変更）・子イシューのうち、いちばん新しいもの
  // 親をたどった並び（近い順）。自分の担当でない親も入る
  const parents = [];
  for (let up = c.parent; up; up = up.parent) {
    const on = (up.projectItems?.nodes ?? []).find((x) => x.project?.id === projectId); // 同じプロジェクトでの、その親の項目
    parents.push({ issue: up.id, title: up.title, ref: refOf(up), url: up.url, closed: up.state === "CLOSED",
      start: on?.start?.date ?? null, end: on?.end?.date ?? null });
  }
  const stamps = [c.updatedAt, node.updatedAt, ...(c.subIssues?.nodes ?? []).map((k) => k.updatedAt)].filter(Boolean).sort();
  return {
    id: node.id, project: project.name,
    issue: c.id ?? null, parents,
    title: c.title ?? "(題名なし)", url: c.url ?? null,
    ref: refOf(c),
    pr: c.__typename === "PullRequest",
    status, doing: (project.doing ?? []).includes(status),
    start: node.start?.date ?? null, end: node.end?.date ?? null,
    progress, entered: entered != null, sub,
    moved: stamps.length ? today(new Date(stamps[stamps.length - 1])) : null,
    // まだ開いているブロック元だけ（閉じたものは、もうブロックしていない）
    blockers: (c.blockedBy?.nodes ?? []).filter((b) => b.state === "OPEN").map((b) => ({ ref: refOf(b), title: b.title })),
  };
}

// 出すプロジェクト。開いたスペースのフォルダを名指ししているプロジェクトがあればそれだけ、
// 無ければ（Private など、どのプロジェクトのものでもないフォルダ）全部。
export function scope(projects, folder) {
  const own = folder ? projects.filter((p) => (p.folders ?? []).includes(folder)) : [];
  return own.length ? own : projects;
}

// 見出しに出すプロジェクトの呼び名: 「フォルダ名 (プロジェクト名)」。名指ししているフォルダが無ければプロジェクト名だけ
export const label = (project) => (project.folders?.[0] ? `${project.folders[0]} (${project.name})` : project.name);

// スペースが入っているフォルダの名前。space-folders が共有している一覧（このコンピュータの分）から引く。
// 手で入れたスペースだけが分かる（場所の規則で入るフォルダは使っていないので、見ていない）。
export function folderName(folders, space) {
  const id = folders?.of?.[space];
  return folders?.list?.find((f) => f.id === id)?.name ?? null;
}

// 期限（完了の予定日）が無いものと有るものに分ける。有るものは期限の早い順、同じなら始まりの早い順。
// 無いものは、イシューを先・PR を後にする（PR には日付を入れないことが多いので、下にまとめる）。
export function split(items) {
  const dated = items.filter((i) => i.end).sort((a, b) =>
    a.end.localeCompare(b.end) || (a.start ?? "").localeCompare(b.start ?? "") || a.title.localeCompare(b.title));
  const undated = items.filter((i) => !i.end).sort((a, b) => a.pr - b.pr || a.project.localeCompare(b.project));
  return { dated, undated };
}

const monthStart = (n) => { const [y, m] = parts(n); return Math.round(Date.UTC(y, m, 1) / DAY); };
const addMonths = (n, k) => { const [y, m] = parts(n); return Math.round(Date.UTC(y, m + k, 1) / DAY); };

const weekStart = (n) => n - ((new Date(n * DAY).getUTCDay() + 6) % 7); // その日を含む週の月曜

// 横軸に描く期間。過ぎた分は少しだけ見せる。
//   1m / 3m  1 週間前（3m は 2 週間前）の週の月曜から、1 か月（3 か月）先を含む週の終わりまで
//   6m / 1y  2 週間前が入る月の頭から、6 か月（1 年）先の月末まで
//   all      いちばん早い開始日（無ければ期限）が入る月の頭から、いちばん遅い期限が入る月の末まで（最低 3 か月先まで）
export const SPANS = ["1m", "3m", "6m", "1y", "all"];
export function span(dated, now, key) {
  const t = day(now);
  if (key === "1m" || key === "3m") {
    const [back, ahead] = key === "1m" ? [7, 31] : [14, 92];
    return { from: weekStart(t - back), to: weekStart(t + ahead + 6), today: t };
  }
  if (key === "all") {
    const first = dated.reduce((n, i) => Math.min(n, day(i.start ?? i.end)), t - 14);
    const last = dated.reduce((n, i) => Math.max(n, day(i.end)), t);
    return { from: monthStart(first), to: Math.max(addMonths(last, 1), addMonths(t, 4)), today: t };
  }
  return { from: monthStart(t - 14), to: addMonths(t, (key === "1y" ? 12 : 6) + 1), today: t };
}

// 横軸の見出しと背景に描くものを、px の位置で返す（width は棒を描く場所の幅）。GitHub のロードマップと同じ 2 段の見出し。
//   months  上の段。年月（「2026/12」）を、その月の頭の位置に。左端で切れた月は左端に出す（次の月と重なるなら出さない）
//   days    下の段。日の数字。1 日が広ければ毎日、狭くなるにつれ毎週の月曜、隔週、4 週ごと（step）。
//           x は数字の中心（その日の真ん中）。today は今日、off は休みの日
//   lines   行の後ろに引く縦の線。月の頭と、毎日の数字を出しているときは週の頭（月曜）も
//   starts  月の頭の線の位置。この線だけは見出しの中まで伸ばして、年月の文字の左に付ける
//   bands   休みの日（土日・祝日・設定に書いた休み）の帯。1 日が 8px より狭いと細かすぎるので出さない
//   today   今日の線と点の位置（今日の真ん中）
const NUMBER_W = 26; // 日の数字 1 つに欲しい幅
export function scale(range, width, daysOff = []) {
  const per = width / (range.to - range.from), x = (n) => (n - range.from) * per;
  const step = [1, 7, 14, 28].find((k) => k * per >= NUMBER_W) ?? 28;
  const starts = [];
  for (let n = addMonths(monthStart(range.from), 1); n < range.to; n = addMonths(n, 1)) starts.push(n);
  const name = (n) => { const [y, m] = parts(n); return `${y}/${String(m + 1).padStart(2, "0")}`; };
  const wide = (label) => [...label].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 11 : 6.5), 0); // 文字の幅の見積もり（11px の書体）
  const months = starts.map((n) => ({ x: x(n), label: name(n) }));
  const head = { x: 0, label: name(range.from) };
  if (monthStart(range.from) === range.from || !months.length || months[0].x >= wide(head.label) + 16) months.unshift(head);
  const days = [];
  // 週ごとより粗いときは、1970 年からの週の番号で決める（期間を変えても、数字の出る週が入れ替わらない）
  const shown = (n) => step === 1 || (weekday(n) === 1 && ((Math.floor(n / 7) + 1) % (step / 7)) === 0);
  for (let n = range.from; n < range.to; n++) {
    if (shown(n)) days.push({ x: x(n) + per / 2, label: String(parts(n)[2]), today: n === range.today, off: isOff(n, daysOff) });
  }
  const weeks = step === 1
    ? Array.from({ length: Math.ceil((range.to - range.from) / 7) + 1 }, (_, i) => weekStart(range.from + 6) + i * 7).filter((n) => n < range.to)
    : [];
  const lines = [...new Set([...starts, ...weeks])].sort((a, b) => a - b).map(x);
  return { per, step, months, days, lines, starts: starts.map(x), bands: per >= 8 ? offDays(range, daysOff).map((b) => ({ x: x(b.from), width: x(b.to) - x(b.from) })) : [], today: x(range.today) + per / 2 };
}

// 1 件の横棒の位置（px）。期間の外にはみ出す分は端で切る。
//   left / width: 棒。開始日が無いものは期限の日だけの短い棒にする（noStart）
//   cutLeft / cutRight: 端で切ったか（切った側は角を丸めない）
//   late: 期限を過ぎている
export function bar(item, range, width) {
  const per = width / (range.to - range.from), x = (n) => (n - range.from) * per;
  const end = day(item.end) + 1, start = item.start ? day(item.start) : end - 1; // 期限の日の終わりまでを塗る
  const a = Math.max(0, x(start)), b = Math.min(width, x(end));
  const min = 4;
  const left = Math.min(Math.max(0, width - min), b - a < min ? Math.max(0, b - min) : a);
  return {
    left, width: Math.max(min, b - a), noStart: !item.start,
    cutLeft: x(start) < 0, cutRight: x(end) > width,
    late: day(item.end) < range.today,
  };
}

// 「注意」の判定。決まった順に、当たった項目と、その理由（一覧に添える短い言葉）を返す。
//   期限なし  完了の予定日が入っていない
//   期限切れ  完了の予定日を過ぎている
//   動きなし  進行中なのに、staleDays 日以上どこも更新されていない（子イシューの更新も数える）
//   遅れ気味  期間の経過に、進み具合が lagPoints ポイント以上追いついていない（進み具合が分かるものだけ）
//   ブロック中 先に終わるべきイシューが、まだ開いている
//   閉じ忘れ  子イシューが全部終わっているのに開いている（進捗率を 100 未満で入れているものは、まだ続くとみなす）
// 控えに残っている古い形の項目（moved などが無い）は、分かる判定だけ当てる。
export const LIMITS = { staleDays: 14, lagPoints: 20 };
export function checks(items, now, limits = {}) {
  const { staleDays, lagPoints } = { ...LIMITS, ...limits };
  const t = day(now), pct = (x) => `${Math.round(x * 100)}%`;
  const elapsed = (i) => Math.min(1, Math.max(0, (t - day(i.start)) / Math.max(1, day(i.end) - day(i.start) + 1)));
  const rules = [
    ["undated", "期限なし", "完了の予定日が入っていません",
      (i) => (i.end ? null : "")],
    ["late", "期限切れ", "完了の予定日を過ぎています",
      (i) => i.end && day(i.end) < t && `${t - day(i.end)}日超過`],
    ["stale", "動きなし", `進行中なのに ${staleDays} 日以上、本体も子イシューも更新されていません`,
      (i) => i.doing && i.moved && t - day(i.moved) >= staleDays && `${t - day(i.moved)}日動きなし`],
    ["lag", "遅れ気味", `期間の経過に、進み具合が ${lagPoints} ポイント以上追いついていません`,
      (i) => i.start && i.end && i.progress != null && elapsed(i) - i.progress >= lagPoints / 100
        && `経過 ${pct(elapsed(i))} · 進み ${pct(i.progress)}`],
    ["blocked", "ブロック中", "先に終わるべきイシューが、まだ開いています",
      (i) => i.blockers?.length > 0 && `← ${i.blockers[0].ref}${i.blockers.length > 1 ? ` ほか${i.blockers.length - 1}件` : ""}`],
    ["done", "閉じ忘れ", "子イシューが全部終わっているのに、開いたままです",
      (i) => i.sub && i.sub.done === i.sub.total && !(i.entered && i.progress < 1) && `子 ${i.sub.done}/${i.sub.total} 完了`],
  ];
  return rules.map(([key, label, note, test]) => ({
    key, label, note,
    hits: items.map((item) => ({ item, why: test(item) })).filter((h) => typeof h.why === "string"), // 当たらないときは文字列以外が返る
  }));
}

// 親子の木を、上から描く順の行にする: [{ item, depth, key, kids, open, hidden }]。
//   key     その行を指す名前（イシューの ID。たたんだ行を覚えるのに使う）
//   kids    すぐ下の子の数（0 なら開閉できない）
//   open    開いているか（folded に key が入っていれば、たたんでいる）
//   hidden  たたんで隠している行の項目の id（子・孫ぜんぶ。開いていれば空）
//   - 親が自分の担当分にあればその下へ。無ければ、その親を「つなぎの行」（outside: true）として入れる。
//     つなぎの行は、閉じた親（closed）と、開いているが自分の担当ではない親。プロジェクトでの日付があれば持たせる
//   - 兄弟の順は「その枝でいちばん早い期限」の早い順（期限の近い仕事を含む枝が上に来る）。期限が 1 つも無い枝は最後
export function tree(items, folded = new Set()) {
  const mine = new Map(items.filter((i) => i.issue).map((i) => [i.issue, i]));
  const nodes = new Map();
  const get = (key, make) => { if (!nodes.has(key)) nodes.set(key, { key, item: make(), kids: [], child: false }); return nodes.get(key); };
  for (const item of items) {
    let below = get(item.issue ?? item.id, () => item);
    for (const p of item.parents ?? []) {
      const above = get(p.issue, () => mine.get(p.issue)
        ?? { id: `outside:${p.issue}`, outside: true, project: item.project, title: p.title, ref: p.ref, url: p.url, closed: p.closed, start: p.start ?? null, end: p.end ?? null });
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

// 日本の祝日（その年の "YYYY-MM-DD" の集まり）。今の法律の決まりから計算する（問い合わせはしない）:
// 日付が決まっている祝日、月曜に寄せた祝日（第 n 月曜）、春分・秋分（計算式。1980〜2099 年で合う）、
// 振替休日（祝日が日曜なら、その後の最初の祝日でない日）、国民の休日（祝日に挟まれた平日）。
// 法律の変更や、その年かぎりの祝日の移動は入らない（そのときはここを直す）。
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const weekday = (n) => new Date(n * DAY).getUTCDay(); // 0 が日曜
const back = (n) => new Date(n * DAY).toISOString().slice(0, 10); // 日数を "YYYY-MM-DD" に戻す
const nthMonday = (y, m, nth) => { const first = weekday(day(iso(y, m, 1))); return 1 + ((8 - first) % 7) + (nth - 1) * 7; };
const years = new Map();
export function holidays(year) {
  if (years.has(year)) return years.get(year);
  const spring = Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  const autumn = Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  const set = new Set([
    [1, 1], [1, nthMonday(year, 1, 2)], [2, 11], [2, 23], [3, spring], [4, 29], [5, 3], [5, 4], [5, 5],
    [7, nthMonday(year, 7, 3)], [8, 11], [9, nthMonday(year, 9, 3)], [9, autumn], [10, nthMonday(year, 10, 2)], [11, 3], [11, 23],
  ].map(([m, d]) => iso(year, m, d)));
  const named = [...set].sort();
  for (const h of named) { // 振替休日
    if (weekday(day(h)) !== 0) continue;
    let n = day(h) + 1;
    while (set.has(back(n))) n++;
    set.add(back(n));
  }
  for (const h of named) { // 国民の休日: 祝日の 2 日後も祝日で、間の日が日曜でも祝日でもない
    const mid = day(h) + 1;
    if (named.includes(back(mid + 1)) && !set.has(back(mid)) && weekday(mid) !== 0) set.add(back(mid));
  }
  years.set(year, set);
  return set;
}

// 休みの日か: 土日、祝日、または設定に書いた休み（daysOff）。
// daysOff の書き方は 2 つ: "12-29"（毎年その日。年末年始など）か、"2027-08-13"（その年のその日だけ）
export function isOff(n, daysOff = []) {
  const w = weekday(n), d = back(n);
  return w === 0 || w === 6 || holidays(Number(d.slice(0, 4))).has(d) || daysOff.includes(d) || daysOff.includes(d.slice(5));
}

// 期間の中の休みの日を、続いた日をまとめた帯にして返す: [{ from, to }]（to はその帯の次の日）
export function offDays({ from, to }, daysOff = []) {
  const out = [];
  for (let n = from; n < to; n++) {
    if (!isOff(n, daysOff)) continue;
    const last = out[out.length - 1];
    if (last && last.to === n) last.to = n + 1; else out.push({ from: n, to: n + 1 });
  }
  return out;
}
