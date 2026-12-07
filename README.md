# dotfiles

macOS 用の個人設定ファイル管理リポジトリ。

シェル、エディタ、ターミナル等の設定をシンボリックリンクで管理する。`~/dotfiles/` に clone して使用。

## 技術スタック

| カテゴリ       | ツール                     | 説明                                  |
|----------------|----------------------------|---------------------------------------|
| OS             | macOS                      | Apple Silicon                         |
| パッケージ管理 | Homebrew                   | macOS 用パッケージマネージャ          |
|                | mise                       | ランタイムバージョン管理（Python 等） |
|                | uv                         | 高速な Python パッケージマネージャ    |
| シェル         | zsh                        | デフォルトシェル                      |
|                | Starship                   | カスタマイズ可能なプロンプト          |
|                | direnv                     | ディレクトリごとに環境変数を切り替え  |
|                | zoxide                     | ディレクトリ移動の簡略化（z / zi）    |
| ターミナル     | Ghostty                    | ターミナルエミュレータ                |
| 開発ツール     | Neovim（AstroNvim ベース） | エディタ                              |
|                | Claude Code                | コーディングエージェント              |
|                | herdr                      | AIエージェント用ターミナルマルチプレクサ |
|                | Herdr アプリ               | herdr のデスクトップアプリ版          |
|                | herdr-browser（自作）      | Herdr アプリ内で使うブラウザ          |
|                | git-delta                  | git diff の色付け（pager）            |
|                | Positron                   | データ分析向けの IDE（R / Python）    |
|                | R                          | 統計解析言語                          |
|                | Quarto                     | コードと文章を混ぜて書く文書ツール（.qmd） |
| ユーティリティ | Raycast                    | ランチャーアプリ                      |
|                | Karabiner-Elements         | キーボードのキー割り当て変更          |

## ディレクトリ構成

```
.
├── .zshenv                # 全シェル共通の設定（非対話シェルにも mise の PATH を通す）
├── .zprofile              # ログインシェル設定
├── .zshrc                 # インタラクティブシェル設定
├── .gitconfig             # Git のユーザー設定
├── .hushlogin             # ログイン時のメッセージを出さない
├── Brewfile               # Homebrew パッケージ
├── setup.sh               # セットアップスクリプト
├── macos.sh               # macOS 設定用スクリプト
├── herdr-browser/         # Herdr アプリの中に重ねて表示するブラウザ（Electron は npm で入れる。mod browser-pane / browser-link から使う）
├── bin/                   # 自作スクリプト（~/.local/bin にリンク）
├── tests/                 # bin/ のスクリプトと Herdr アプリの mod のテスト（python3 -m unittest discover tests）
│
├── .config/               # ~/.config/ にリンク
│   ├── ghostty/           # ターミナル設定
│   ├── git/               # Git グローバル ignore
│   ├── herdr/             # herdr 設定（キーバインド・プラグイン設定）
│   ├── herdr-app/         # Herdr アプリ設定（フォルダごとリンク。追跡は自分の設定のみ）
│   ├── karabiner/         # Karabiner-Elements 設定
│   ├── nvim/              # Neovim 設定
│   ├── mise/              # ランタイム管理設定
│   ├── positron/          # Positron 設定（macOS 固有パスへリンク）
│   ├── R/                 # R パッケージ導入スクリプト（リンクせず setup.sh が実行）
│   ├── raycast/           # Raycast スクリプト
│   ├── starship.toml      # プロンプト設定
│   └── uv/                # Python パッケージ管理設定
│
└── .claude/               # ~/.claude/ にリンク（ユーザーレベル設定）
    ├── CLAUDE.md          # カスタム指示
    ├── settings.json      # 設定
    ├── statusline.sh      # ステータスライン表示スクリプト
    ├── hooks/             # フック（イベント発生時に動くスクリプト）
    ├── output-styles/     # 出力スタイル（応答の書き方）
    └── skills/            # カスタムスキル
```

詳細は各ディレクトリの README を参照。

## セットアップ

### 前提条件

- macOS（Apple Silicon。setup.sh が `/opt/homebrew` を前提にしているため）
- zsh（macOS デフォルト）
- Git
- Xcode Command Line Tools

### インストール

```bash
git clone https://github.com/tanuuuuuuu/dotfiles.git ~/dotfiles
~/dotfiles/setup.sh
herdr plugin install ppggff/herdr-plugin/input-method-keeper  # herdr のプラグイン（手動）
herdr integration install claude                              # herdr と Claude Code の連携（手動）
source ~/.zshrc  # またはターミナル再起動
```

> [!WARNING]
> - 既存の設定ファイル（.zshrc, .zprofile, .config/nvim 等）は上書きされる。必要に応じて事前にバックアップを取ること
> - Homebrew のインストール時に sudo パスワードを求められる場合がある

### setup.sh の内容

1. Homebrew をインストール（未インストールの場合）
2. Brewfile のパッケージをインストール
3. mise の設定をリンクし、ランタイム（Python・Node.js・Go）と CLI（ctx・obsidian-headless）をインストール
4. uv をインストール（未インストールの場合）
5. uv-tools.txt に記載されたツールと、Playwright のブラウザ（Chromium）をインストール
6. R のグローバルパッケージをインストール（`.config/R/install-global-packages.R`）
7. Claude Code をインストール（未インストールの場合）
8. gh の拡張 gh-dash をインストール（未インストールの場合）
9. Google Cloud SDK をインストール（未インストールの場合）
10. シンボリックリンクを作成（あわせて herdr-browser の Electron を npm で入れる）
11. Positron の CLI（`positron` コマンド）と設定をリンク
12. 手動で行う手順（herdr のプラグインと Claude Code 連携）を表示

## macOS システム設定

`defaults` コマンドで macOS の設定を適用する。setup.sh とは独立しており、必要に応じて手動実行する。

### 使い方

```bash
~/dotfiles/macos.sh
```

> [!WARNING]
> - システムフォルダの英語表示に sudo パスワードが必要
> - 設定反映のため、実行後に再ログインまたは再起動を推奨

### macos.sh の内容

- **Dock**: 右側配置、自動非表示、アイコンサイズ、アニメーション速度、最近使ったアプリを非表示
- **外観**: ダークモード
- **Finder**: 隠しファイル表示、拡張子表示、パスバー、ステータスバー、カラム表示、フォルダ優先、新規ウィンドウで Downloads を開く
- **キーボード**: キーリピート速度（超速）、長押しでキーリピート、F1 などを標準のファンクションキーとして使う
- **ショートカット無効化**: Spotlight（Raycast に割り当てるため）、スクリーンショット（CleanShot X を使うため）
- **テキスト入力**: 自動大文字・スペル修正・スマート引用符などを無効化
- **トラックパッド**: トラッキング速度（最速）、タップでクリック、3本指ドラッグ、2本指で右クリック、ナチュラルスクロール
- **マウス**: スクロール速度
- **Hot Corners**: 左下でスクリーンセーバー
- **メニューバー**: バッテリー%表示、Bluetooth表示
- **スクリーンショット**: ~/Pictures/Screenshots に保存
- **TextEdit**: デフォルトをプレーンテキストに
- **ファイルの関連付け**: `.qmd`（Quarto）を Positron で開く
- **その他**: .DS_Store をネットワーク/USB に作成しない、フォルダ名を英語表示

## 手動インストールアプリ

Homebrew で管理できないアプリ。

| アプリ | 入手先                           | 説明                                                  |
|--------|----------------------------------|-------------------------------------------------------|
| Arc    | [arc.net](https://arc.net/)      | ブラウザ（開発終了のため Homebrew では入れられない）  |
