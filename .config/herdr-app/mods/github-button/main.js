// タブバーの右隣に置く GitHub ボタン。クリックで issues mod のダイアログ（イシュー / PR / Projects）を開く。
// Files / Changes ボタンは同梱のタブバー（sheet-tabs）の内部にあり、そこへ足すにはタブバーを複製する必要がある。
// 複製するとアプリ更新に追従しなくなるので、別のブロックとして並べている。見た目は Files / Changes に合わせた。
import { View, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, theme } from "herdr";

// sheet-tabs と同じ: タブの高さ（ボタンはこの高さの帯の中で縦中央に置かれる）
const TAB_HEIGHT = 35;

export default class GithubButton extends View {
  render() {
    const t = theme();
    return v_flex().size_full().justify_end().items_end().pr(12)
      .child(h_flex().h(TAB_HEIGHT).flex_none().items_center()
        .child(h_flex().id("open-github").h(28).px(9).gap(6).flex_none().items_center().rounded(7)
          .accessibility_label("GitHub").text_size(12.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover)).cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => run("mod.open", { name: "issues" }))
          // アイコンは mods/new-worktree/icons のコピー（そちらの mod のファイルに依存しないため）
          .child(svg("mods/github-button/github.svg").size(14))
          .child("GitHub")));
  }
}
