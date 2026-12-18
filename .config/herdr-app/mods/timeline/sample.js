// herdr-app check のときだけ使う見本（GitHub へは問い合わせない。データがある状態の描画まで検査させるため）。
// 期限あり・開始日なし・期限なし、閉じた担当外の親、開いている担当外の親、担当者（1 人・上限より多い・いない・読んでいない）、子を持つ行（たたんだ行の描き方も検査させる）がそろうようにしてある
// reviews はレビューのモードの見本: やることの 6 種類、チーム宛て、レビュアーの判定の 4 種類と上限より多い人数、CI の 4 種類がそろうようにしてある
const who = (login, verdict, team) => ({ login, avatar: null, verdict, ...(team ? { team } : {}) });
const pull = (id, kind, mine, more = {}) => ({ id, kind, mine, team: null, title: `見本の PR ${id}`, url: null, ref: `repo#${id}`,
  author: { login: mine ? "me" : "kana", avatar: null }, reviewers: mine ? [] : [who("me", "pending")], ci: "pass", add: 10, del: 2, since: "2000-01-01", ...more });
export const SAMPLE = {
  reviews: {
    me: { login: "me", avatar: null }, cut: true,
    items: [
      pull("r1", "review", false),
      pull("r2", "review", false, { team: "data-eng", ci: "fail" }),
      pull("r3", "fix", true, { reviewers: [who("a", "changes"), who("b", "commented"), who("c", "approved"), who("d", "pending"), who("team", "pending", true)] }),
      pull("r4", "merge", true, { reviewers: [who("a", "approved")], ci: "running" }),
      pull("r5", "ask", true, { ci: null }),
      pull("r6", "finish", true, { since: null, author: null }),
      pull("r7", "wait", true, { reviewers: [who("a", "pending")], since: "2999-01-01" }),
    ],
  },
  projects: [{ name: "見本", owner: "example", number: 1, folders: ["見本のフォルダ"] }, { name: "見本 2", owner: "example", number: 2 }],
  items: [
    { id: "1", project: "見本", title: "期限のある項目", ref: "repo#1", who: [{ login: "me", avatar: null }], url: null, pr: false, status: "進行中", doing: true, start: "2000-01-01", end: "2999-01-01",
      issue: "I1", parents: [{ issue: "I0", title: "担当外の親", ref: "repo#0", url: null, closed: true }],
      progress: 0, entered: false, sub: { total: 2, done: 2 }, moved: "2000-01-01", blockers: [{ ref: "repo#9", title: "先にやるもの" }] },
    { id: "2", project: "見本 2", title: "開始日のない項目", ref: "repo#2", url: null, pr: false, status: "未着手", doing: false, start: null, end: "2000-01-01",
      issue: "I2", parents: [{ issue: "I4", title: "開いている担当外の親", ref: "repo#4", url: null, closed: false, doing: true, start: "2000-01-01", end: "2999-01-01",
        who: ["a", "b", "c", "d"].map((login) => ({ login, avatar: null })) },
        { issue: "I5", title: "担当者のいない親", ref: "repo#5", url: null, closed: false, doing: false, start: null, end: "2000-01-01", who: [] }],
      progress: null, entered: false, sub: null, moved: null, blockers: [] },
    { id: "3", project: "見本", title: "期限のない項目", ref: "repo#3", who: [], url: null, pr: true, status: "進行中", doing: true, start: null, end: null,
      issue: "I3", parents: [{ issue: "I1" }],
      progress: null, entered: false, sub: null, moved: null, blockers: [] },
  ],
};
