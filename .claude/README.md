# .claude

Claude Code のユーザーレベル設定。`~/.claude/` にシンボリックリンクされる。

## ディレクトリ構成

```
.claude/
├── CLAUDE.md          # カスタム指示（プライベート）
├── settings.json      # Claude Code 設定
├── statusline.sh      # ステータスライン表示スクリプト
├── hooks/             # フック用スクリプト
│   ├── herdr-summary.py
│   └── artifact-open-in-herdr.py
├── output-styles/     # 出力スタイル
│   └── concise.md
└── skills/            # カスタムスキル
    ├── claude-md/
    ├── ctx-agent-history-search/
    ├── delegate/
    ├── eli/
    ├── git-cleanup/
    ├── grok-search/
    ├── herdr/
    └── synced/        # Claude Code が自動で同期するフォルダ（gitignore 対象）
```

## ファイル説明

### CLAUDE.md

Claude Code へのカスタム指示を記述するファイル。ユーザーの好みや作業ルールを定義する。

### settings.json

Claude Code の動作設定。主な項目：

| 項目 | 説明 |
|------|------|
| `permissions.allow` | 自動許可するコマンド |
| `permissions.deny` | 拒否するコマンド |
| `hooks` | イベント発生時に実行するコマンド |
| `statusLine` | ステータスライン表示の設定 |
| `outputStyle` | 出力スタイル（`concise`） |

### hooks/

`settings.json` の `hooks` から呼ばれるスクリプト。`setup.sh` がファイル単位で `~/.claude/hooks/` にリンクする（同じ場所に herdr が置く `herdr-agent-state.sh` と共存させるため。こちらは `herdr integration install claude` で入り、dotfiles では管理しない）。

| ファイル | いつ動くか | 何をするか |
|----------|------------|------------|
| `herdr-summary.py` | セッション開始・発言のたび・終了時 | 会話を Haiku で 1 行に要約し、herdr / Herdr アプリのタブ名に出す |
| `artifact-open-in-herdr.py` | アーティファクトを公開した直後 | 幅に合ったブラウザで開く。1000px 以下に収まるページは Herdr アプリ内のブラウザ（herdr-browser）、それより広いページとデザインのキャンバスは普段のブラウザ。Claude Code 自身が開くのは `env` の `CLAUDE_CODE_ARTIFACT_AUTO_OPEN=0` で止めてある |

### output-styles/

出力スタイル（Claude の応答の書き方の指定）。`settings.json` の `outputStyle` で `concise.md`（結論を先に、簡潔に答える）を既定にしている。

### skills/

カスタムスキル（`/スキル名` で呼び出せる拡張機能）を格納するディレクトリ。作成方法は[公式ドキュメント](https://code.claude.com/docs/en/skills)を参照。

| スキル | 説明 | 提供元 |
|--------|------|--------|
| claude-md | CLAUDE.md の作成・改善支援 | 自作 |
| ctx-agent-history-search | ctx で過去のエージェントの会話履歴を検索 | ctx（`ctx skill install` で生成） |
| delegate | 計画・レビューはメインで行い、実装をサブエージェントに委譲 | 自作 |
| eli | トピックを ELI5・ELI15・ELI25 の 3 段階で解説する HTML を生成 | 自作 |
| git-cleanup | マージ済みブランチの整理 | 自作 |
| [grok-search](skills/grok-search/README.md) | Grok API で X の投稿を検索・要約 | 自作 |
| herdr | herdr の中から CLI でワークスペース・タブ・ペイン・エージェントを操作 | herdr |

## カスタマイズ

### ステータスラインの変更

`statusline.sh` を編集する。スクリプトは標準入力から JSON を受け取り、標準出力に表示内容を出力する。

### コマンド許可の追加

`settings.json` の `permissions.allow` に追加：

```json
"Bash(コマンド:*)"
```
