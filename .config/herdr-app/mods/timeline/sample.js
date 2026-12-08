// herdr-app check のときだけ使う見本（GitHub へは問い合わせない。データがある状態の描画まで検査させるため）。
// 期限あり・開始日なし・期限なし、閉じた担当外の親、子を持つ行（たたんだ行の描き方も検査させる）がそろうようにしてある
export const SAMPLE = {
  projects: [{ name: "見本", owner: "example", number: 1, folders: ["見本のフォルダ"] }, { name: "見本 2", owner: "example", number: 2 }],
  items: [
    { id: "1", project: "見本", title: "期限のある項目", ref: "repo#1", url: null, pr: false, status: "進行中", doing: true, start: "2000-01-01", end: "2999-01-01",
      issue: "I1", parents: [{ issue: "I0", title: "担当外の親", ref: "repo#0", url: null, closed: true }],
      progress: 0, entered: false, sub: { total: 2, done: 2 }, moved: "2000-01-01", blockers: [{ ref: "repo#9", title: "先にやるもの" }] },
    { id: "2", project: "見本 2", title: "開始日のない項目", ref: "repo#2", url: null, pr: false, status: "未着手", doing: false, start: null, end: "2000-01-01",
      progress: null, entered: false, sub: null, moved: null, blockers: [] },
    { id: "3", project: "見本", title: "期限のない項目", ref: "repo#3", url: null, pr: true, status: "進行中", doing: true, start: null, end: null,
      issue: "I3", parents: [{ issue: "I1" }],
      progress: null, entered: false, sub: null, moved: null, blockers: [] },
  ],
};
