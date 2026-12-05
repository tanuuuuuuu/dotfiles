# ==================================================
# mise（グローバル Python）
# ==================================================
eval "$(mise activate zsh)"

# ==================================================
# Google Cloud SDK（補完）
# ==================================================
if [ -f "$HOME/google-cloud-sdk/completion.zsh.inc" ]; then
  . "$HOME/google-cloud-sdk/completion.zsh.inc"
fi

# ==================================================
# プラグイン
# ==================================================
# コマンド入力時に履歴から補完候補を表示
source $HOMEBREW_PREFIX/share/zsh-autosuggestions/zsh-autosuggestions.zsh
# ファジーファインダー（Ctrl+Rで履歴検索など）
source $HOMEBREW_PREFIX/opt/fzf/shell/completion.zsh
source $HOMEBREW_PREFIX/opt/fzf/shell/key-bindings.zsh
# ターミナル起動時に入力メソッドを英数に切り替え
macism com.apple.keylayout.ABC

# ==================================================
# プロンプト（Starship）
# ==================================================
eval "$(starship init zsh)"

# ==================================================
# direnv（ディレクトリごとの環境変数管理）
# NOTE: 他のシェル拡張（starship等）の後に置くこと
#       https://direnv.net/docs/hook.html
# ==================================================
eval "$(direnv hook zsh)"

# ==================================================
# zoxide（ディレクトリジャンプ）
# z <keyword> で頻度の高いディレクトリへジャンプ
# zi で fzf によるインタラクティブ選択
# ==================================================
eval "$(zoxide init zsh)"

# ==================================================
# herdr（サイドバー Spaces 行に組織アイコンとホームからの相対パスを表示）
# プロンプト表示ごとに、カスタムトークン $path を workspace に報告する。中身は
#   「リポジトリの owner に対応する絵文字」+「現在のリポジトリルート（git 外なら cwd）」
# 例: 🏠 ~/dotfiles。対応表に無い owner・remote なしは絵文字なしでパスだけになる。
# 絵文字を別トークンに分けないのは、herdr がトークン間に区切りの「·」を必ず挟み、
# それを消す設定が無いため（0.9.5 時点）。
# Agents 行にも同じ絵文字を出すため、ペイン単位のトークン $repo も併せて報告する。
# 表示側は ~/.config/herdr/config.toml の [ui.sidebar.spaces] / [ui.sidebar.agents] の rows を参照
#
# 絵文字の対応表は ~/.config/herdr/org-icons に置く。所属組織・案件名が入るので、
# 公開リポジトリである dotfiles では管理しない（ファイルが無ければ絵文字なしで動く）。
# 書式は1行に「owner/リポジトリ名のパターン 絵文字」。小文字で書き、上の行が優先される。
#   my-account/client-repo 👟   ← リポジトリ単位の例外は owner 全体の行より上に書く
#   my-account/* 🏠
#   my-org/* 🏢
# ==================================================
if [[ "$HERDR_ENV" == "1" && -n "$HERDR_WORKSPACE_ID" ]]; then
  autoload -Uz add-zsh-hook
  _herdr_last_path=""
  # 対応表はシェル起動時に1回だけ読む（空行と # で始まる行は読み飛ばす）
  _herdr_org_icons=()
  [[ -r ~/.config/herdr/org-icons ]] &&
    _herdr_org_icons=(${(f)"$(grep -Ev '^[[:space:]]*(#|$)' ~/.config/herdr/org-icons)"})
  _herdr_report_path() {
    local root url owner slug line pattern org
    root="$(git rev-parse --show-toplevel 2>/dev/null)" || root="$PWD"
    root="${root/#$HOME/~}"
    [[ "$root" == "$_herdr_last_path" ]] && return
    _herdr_last_path="$root"

    # origin の URL から「owner/リポジトリ名」を小文字で取り出す。owner は URL の
    # 「最後から2番目の要素」で、https（.../owner/repo.git）と ssh（git@host:owner/repo.git）の両方に対応する
    url="$(git remote get-url origin 2>/dev/null)"
    owner="${${url%/*}##*[:/]}"
    slug="${owner:l}/${${${url:t}%.git}:l}"
    # 対応表を上から順に照合し、最初に一致した行の絵文字を使う
    for line in "${_herdr_org_icons[@]}"; do
      pattern="${line%% *}"
      if [[ "$slug" == ${~pattern} ]]; then org="${line##* }"; break; fi
    done

    herdr workspace report-metadata "$HERDR_WORKSPACE_ID" \
      --source zsh-path-hook --token path="${org:+$org }$root" >/dev/null 2>&1 &!

    # Agents 行用。workspace のトークンは Agents 行から参照できないため、同じ絵文字を
    # ペイン単位のトークン $repo（絵文字 + リポジトリのフォルダ名。例: 🏠 dotfiles）でも報告する
    [[ -n "$HERDR_PANE_ID" ]] && herdr pane report-metadata "$HERDR_PANE_ID" \
      --source zsh-path-hook --token repo="${org:+$org }${root:t}" >/dev/null 2>&1 &!
  }
  add-zsh-hook precmd _herdr_report_path
fi

# ==================================================
# その他の設定
# ==================================================
HISTFILE=~/.zsh_history
HISTSIZE=100000
SAVEHIST=100000
setopt share_history
setopt hist_ignore_all_dups
setopt hist_reduce_blanks
setopt correct

# ==================================================
# エイリアス
# ==================================================
alias vim='nvim'
alias lg='lazygit'   # git 操作 TUI

# yazi: 終了時に最後のディレクトリへ cd する公式ラッパー（`y` で起動）
function y() {
	local tmp="$(mktemp -t "yazi-cwd.XXXXXX")" cwd
	yazi "$@" --cwd-file="$tmp"
	if cwd="$(command cat -- "$tmp")" && [ -n "$cwd" ] && [ "$cwd" != "$PWD" ]; then
		builtin cd -- "$cwd"
	fi
	rm -f -- "$tmp"
}

# ==================================================
# gcloud プロファイル
# ==================================================
## ~/.config/gcloud-profiles/<name>/ に分離し、各リポジトリの .envrc で
## CLOUDSDK_CONFIG を export して direnv で自動切り替え（コマンドは不要）

