# .config

各種アプリケーションの設定ファイル。`~/.config/` にシンボリックリンクされる。

セットアップ方法は [親ディレクトリの README](../README.md) を参照。

## ディレクトリ構成

```
.config/
├── ghostty/           # ターミナルエミュレータ
├── git/               # Git グローバル設定
├── herdr/             # ターミナルマルチプレクサ
├── herdr-app/         # herdr のデスクトップアプリ
├── karabiner/         # キー割り当て変更
├── mise/              # ランタイムバージョン管理
├── nvim/              # エディタ（詳細は nvim/README.md）
├── positron/          # データ分析向け IDE
├── R/                 # R パッケージ導入スクリプト
├── raycast/           # ランチャー
├── starship.toml      # シェルプロンプト
└── uv/                # Python パッケージ管理
```

## [Ghostty](https://ghostty.org/)

GPU ベースの高速ターミナルエミュレータ。macOS / Linux 対応。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `config` | 設定ファイル |

### 主な設定

| カテゴリ | 設定内容 |
|----------|----------|
| テーマ | GitHub Dark |
| フォント | HackGen35 Console（14pt） |
| ウィンドウ | フルスクリーン起動、パディング 16px |
| カーソル | ブロック型、点滅なし |
| キーバインド | 左 Option キーを Alt として使用 |

## Git

グローバル gitignore の設定。全リポジトリ共通で機密情報の誤コミット防止、OS/エディタの不要ファイル除外をガードレールとして提供する。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `ignore` | グローバル gitignore（`~/.config/git/ignore` に配置すると Git が自動認識） |

### 除外対象

| カテゴリ | パターン例 |
|----------|------------|
| 機密情報 | `.env`, `*.pem`, `*.key`, `credentials.json`, `service-account*.json` |
| OS 生成ファイル | `.DS_Store`, `Thumbs.db` |
| エディタ | `*.swp`, `*.swo`, `*~` |
| 一時ファイル | `tmp/` |

## [herdr](https://herdr.dev/)

AI エージェント用のターミナルマルチプレクサ（1 つのターミナルを複数のペインに分け、各エージェントの状態をサイドバーに出す）。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `config.toml` | 本体の設定（キーバインド等。プレフィックスキーは `ctrl+q`） |
| `plugins/config/ppggff.input-method-keeper/config.json` | プラグイン input-method-keeper の設定（macism で入力ソースを切り替える） |

プラグイン本体は `herdr plugin install ppggff/herdr-plugin/input-method-keeper` で手動インストールする。

## Herdr アプリ

herdr の公式デスクトップアプリ。`~/.config/herdr-app` をディレクトリごとリンクする（アプリ自身が設定ファイルを書き換えるため）。中身の大半はアプリが作る同梱ファイルと状態なので、`.gitignore` で自分の設定だけを追跡する。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `settings.json` | アプリの設定 |
| `keys.json` | キーバインド |
| `layouts/mine.json` | 自分用のレイアウト |
| `themes/github-dark.json` | テーマ |
| `mods/` | mod（アプリの拡張機能）。自作のものと、他のリポジトリからコピーしたもの（出どころは各 mod の `UPSTREAM`） |

## [Karabiner-Elements](https://karabiner-elements.pqrs.org/)

キーボードのキー割り当てを変更するアプリ。`~/.config/karabiner` をディレクトリごとリンクする（公式の推奨。`karabiner.json` だけをリンクすると設定の変更が検知されない）。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `karabiner.json` | 設定（ESC を押したとき入力ソースを半角英数に切り替える） |

## [mise](https://mise.jdx.dev/)

プログラミング言語のバージョン管理ツール。asdf の Rust 製代替で高速。グローバルにインストールする言語と一部の CLI を管理する（プロジェクト単位の Python 管理は uv を使用）。

### 設定内容

| 項目 | 値 |
|------|-----|
| Python | 3.13 |
| Node.js | lts |
| Go | 1.24 |
| ctx（`github:ctxrs/ctx`） | latest（エージェントの会話履歴の検索） |
| obsidian-headless（`npm:obsidian-headless`） | latest |

## [Neovim](https://neovim.io/)

Vim ベースの高機能テキストエディタ。[AstroNvim](https://astronvim.com/) をベースにカスタマイズ。

詳細は [nvim/README.md](nvim/README.md) を参照。

## [Positron](https://positron.posit.co/)

Posit 社のデータ分析向け IDE（VS Code ベース）。`~/.config/` ではなく `~/Library/Application Support/Positron/User/` にファイル単位でリンクする。`setup.sh` は同梱の CLI も `positron` コマンドとしてリンクする。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `settings.json` | ユーザー設定（テーマ、フォント HackGen Console） |
| `keybindings.json` | キーバインド（`cmd+alt+l` でレイアウトを戻す） |

## R

R のグローバルパッケージを入れるスクリプト。リンクはせず、`setup.sh` が `Rscript` で実行する（入っていないパッケージだけ入れる）。

### ファイル構成

| ファイル | 説明 |
|----------|------|
| `install-global-packages.R` | pak を入れ、pak で renv・knitr・rmarkdown・yaml・languageserver を入れる |

## [Raycast](https://www.raycast.com/)

macOS 用ランチャーアプリ。Spotlight の高機能版で、カスタムスクリプトやワークフローを実行できる。

> [!NOTE]
> このディレクトリには個人用のスクリプトコマンドのみ格納しており、他の人には不要な場合が多い。

### スクリプトコマンド

| ファイル | 説明 |
|----------|------|
| `open-marimo.sh` | marimo（Python ノートブック）を起動 |
| `zettel-id.sh` | Zettelkasten 用の ID を生成 |

## [Starship](https://starship.rs/)

シェルプロンプトのカスタマイズツール。Rust 製で高速。Git ブランチ、言語バージョンなどをプロンプトに表示できる。

### 設定内容

デフォルト設定を使用。カスタマイズする場合は [公式ドキュメント](https://starship.rs/config/) を参照。

## [uv](https://docs.astral.sh/uv/)

高速な Python パッケージマネージャ。pip / venv の代替として使用。Rust 製で pip より 10〜100 倍速い。

### 設定内容

| 項目 | 値 | 説明 |
|------|-----|------|
| `python-preference` | `only-managed` | uv が自分でインストールした Python だけを使う（mise や macOS の Python は使わない） |

`uv-tools.txt` には `setup.sh` が `uv tool install` で入れる CLI（`playwright`、`pre-commit`）を書く。

