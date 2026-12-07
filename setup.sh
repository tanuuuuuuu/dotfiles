#!/bin/bash
set -e

DOTFILES_DIR="$(cd "$(dirname "$0")" && pwd)"

# ==================================================
# Homebrew
# ==================================================
if ! command -v brew &> /dev/null; then
    echo "Installing Homebrew..."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    # アーキテクチャに応じてパスを設定
    if [[ -f /opt/homebrew/bin/brew ]]; then
        # Apple Silicon
        eval "$(/opt/homebrew/bin/brew shellenv)"
    elif [[ -f /usr/local/bin/brew ]]; then
        # Intel Mac
        eval "$(/usr/local/bin/brew shellenv)"
    fi
fi

brew bundle --file="$DOTFILES_DIR/Brewfile"

# ==================================================
# mise（Python・Node.js・Go などのランタイム）
# ==================================================
# 先に設定ファイルをリンクする（リンク前に mise install すると、何もインストールされない）
mkdir -p ~/.config/mise
ln -sf "$DOTFILES_DIR/.config/mise/config.toml" ~/.config/mise/config.toml
mise trust "$DOTFILES_DIR/.config/mise/config.toml"
eval "$(mise activate bash)"
mise install

# ==================================================
# uv（グローバル CLI ツール）
# ==================================================
if ! command -v uv &> /dev/null; then
    echo "Installing uv..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
fi

if [ -f "$DOTFILES_DIR/.config/uv/uv-tools.txt" ]; then
    while IFS= read -r tool || [ -n "$tool" ]; do
        [[ "$tool" =~ ^#.*$ || -z "$tool" ]] && continue
        echo "Installing $tool..."
        uv tool install "$tool"
    done < "$DOTFILES_DIR/.config/uv/uv-tools.txt"
fi

# Playwright ブラウザのインストール
if command -v playwright &> /dev/null; then
    echo "Installing Playwright browsers..."
    playwright install chromium
fi

# ==================================================
# R グローバルパッケージ
# ==================================================
if command -v R &> /dev/null; then
    Rscript "$DOTFILES_DIR/.config/R/install-global-packages.R"
fi

# ==================================================
# Claude Code
# ==================================================
if ! command -v claude &> /dev/null; then
    echo "Installing Claude Code..."
    curl -fsSL https://claude.ai/install.sh | bash
fi

# ==================================================
# gh 拡張
# ==================================================
if command -v gh &> /dev/null && ! gh extension list 2>/dev/null | grep -q gh-dash; then
    echo "Installing gh-dash..."
    gh extension install dlvhdr/gh-dash
fi

# ==================================================
# Google Cloud SDK
# ==================================================
if ! command -v gcloud &> /dev/null && [ ! -d "$HOME/google-cloud-sdk" ]; then
    echo "Installing Google Cloud SDK..."
    export CLOUDSDK_CORE_DISABLE_PROMPTS=1
    curl https://sdk.cloud.google.com | bash
fi

# ==================================================
# 設定ファイル（シンボリックリンク）
# ==================================================
ln -sf "$DOTFILES_DIR/.hushlogin" ~/.hushlogin
ln -sf "$DOTFILES_DIR/.gitconfig" ~/.gitconfig
ln -sf "$DOTFILES_DIR/.zshenv" ~/.zshenv
ln -sf "$DOTFILES_DIR/.zprofile" ~/.zprofile
ln -sf "$DOTFILES_DIR/.zshrc" ~/.zshrc

mkdir -p ~/.config/uv
ln -sf "$DOTFILES_DIR/.config/uv/uv.toml" ~/.config/uv/uv.toml

mkdir -p ~/.config/ghostty
ln -sf "$DOTFILES_DIR/.config/ghostty/config" ~/.config/ghostty/config

# Karabiner-Elements はディレクトリ全体でシンボリックリンク
# （公式の推奨。karabiner.json だけをリンクすると、設定の変更が検知されない）
# 反映されないときは Karabiner-Elements を再起動する
if [ -d ~/.config/karabiner ] && [ ! -L ~/.config/karabiner ]; then
    rm -rf ~/.config/karabiner
fi
ln -sfn "$DOTFILES_DIR/.config/karabiner" ~/.config/karabiner

ln -sf "$DOTFILES_DIR/.config/starship.toml" ~/.config/starship.toml

mkdir -p ~/.config/git
ln -sf "$DOTFILES_DIR/.config/git/ignore" ~/.config/git/ignore

mkdir -p ~/.config/herdr
ln -sf "$DOTFILES_DIR/.config/herdr/config.toml" ~/.config/herdr/config.toml

# herdr input-method-keeper プラグイン設定（プラグイン本体は herdr plugin install ppggff/herdr-plugin/input-method-keeper）
mkdir -p ~/.config/herdr/plugins/config/ppggff.input-method-keeper
ln -sf "$DOTFILES_DIR/.config/herdr/plugins/config/ppggff.input-method-keeper/config.json" ~/.config/herdr/plugins/config/ppggff.input-method-keeper/config.json

# Herdr アプリはホームをディレクトリ全体でシンボリックリンク
# （アプリ自身が settings.json などを書き換えるので、ファイル単位ではなくフォルダ単位でリンクする）
# 追跡するのは .gitignore で許可した自分の設定だけ。同梱ファイルと状態はアプリが起動時に作る
if [ -d ~/.config/herdr-app ] && [ ! -L ~/.config/herdr-app ]; then
    rm -rf ~/.config/herdr-app
fi
ln -sfn "$DOTFILES_DIR/.config/herdr-app" ~/.config/herdr-app

# herdr-browser（Herdr アプリの中に重ねて表示するブラウザ）が使う Electron を入れる。
# npm install は部品の一覧を入れるだけなので、Electron 本体（実行ファイル、約 250MB）は install.js で別に取ってくる
(cd "$DOTFILES_DIR/herdr-browser" && npm install && node node_modules/electron/install.js)

# raycast script-commandsはディレクトリ全体をシンボリックリンク
if [ -d ~/.config/raycast/script-commands ] && [ ! -L ~/.config/raycast/script-commands ]; then
    rm -rf ~/.config/raycast/script-commands
fi
mkdir -p ~/.config/raycast
ln -sfn "$DOTFILES_DIR/.config/raycast/script-commands" ~/.config/raycast/script-commands

# nvimはディレクトリ全体をシンボリックリンク
if [ -d ~/.config/nvim ] && [ ! -L ~/.config/nvim ]; then
    rm -rf ~/.config/nvim
fi
ln -sfn "$DOTFILES_DIR/.config/nvim" ~/.config/nvim

# Claude Code設定（ファイル単位でリンク、他のファイルは残す）
ln -sf "$DOTFILES_DIR/.claude/CLAUDE.md" ~/.claude/CLAUDE.md
ln -sf "$DOTFILES_DIR/.claude/settings.json" ~/.claude/settings.json
ln -sf "$DOTFILES_DIR/.claude/statusline.sh" ~/.claude/statusline.sh

# hooks はファイル単位でリンク（herdr 管理の herdr-agent-state.sh と共存させるため）
mkdir -p ~/.claude/hooks
ln -sf "$DOTFILES_DIR/.claude/hooks/herdr-summary.py" ~/.claude/hooks/herdr-summary.py
ln -sf "$DOTFILES_DIR/.claude/hooks/artifact-open-in-herdr.py" ~/.claude/hooks/artifact-open-in-herdr.py

# skillsはディレクトリ全体をシンボリックリンク
if [ -d ~/.claude/skills ] && [ ! -L ~/.claude/skills ]; then
    rm -rf ~/.claude/skills
fi
ln -sfn "$DOTFILES_DIR/.claude/skills" ~/.claude/skills

# output-stylesはディレクトリ全体をシンボリックリンク
if [ -d ~/.claude/output-styles ] && [ ! -L ~/.claude/output-styles ]; then
    rm -rf ~/.claude/output-styles
fi
ln -sfn "$DOTFILES_DIR/.claude/output-styles" ~/.claude/output-styles

# 自作スクリプト（bin/）をシンボリックリンク
mkdir -p ~/.local/bin
for script in "$DOTFILES_DIR"/bin/*; do
    [ -f "$script" ] && ln -sf "$script" ~/.local/bin/
done

# ==================================================
# Positron
# ==================================================
# Positron に同梱されている VS Code スタイルの CLI を PATH に通す
# `positron <file>` / `positron <project-dir>` で起動できるようにする
if [ -d "/Applications/Positron.app" ]; then
    ln -sf "/Applications/Positron.app/Contents/Resources/app/bin/code" /opt/homebrew/bin/positron
fi

# ユーザー設定・キーバインド（VS Code ベースなので JSONC 形式）
POSITRON_USER_DIR="$HOME/Library/Application Support/Positron/User"
mkdir -p "$POSITRON_USER_DIR"
ln -sf "$DOTFILES_DIR/.config/positron/settings.json" "$POSITRON_USER_DIR/settings.json"
ln -sf "$DOTFILES_DIR/.config/positron/keybindings.json" "$POSITRON_USER_DIR/keybindings.json"

echo "手動の手順: herdr plugin install ppggff/herdr-plugin/input-method-keeper"
echo "手動の手順: herdr integration install claude"
echo "Setup complete! Run 'source ~/.zshrc' to apply changes."
