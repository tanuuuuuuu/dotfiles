// どのプロジェクトを出すか、その呼び名（画面の部品もアプリの機能も使わない。node --test で試せる）。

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
