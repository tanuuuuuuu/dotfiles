# .claude

Claude Code のユーザーレベル設定。`~/.claude/` にシンボリックリンクされる。

## ディレクトリ構成

```
.claude/
├── CLAUDE.md          # カスタム指示（プライベート）
├── settings.json      # Claude Code 設定
├── statusline.sh      # ステータスライン表示スクリプト
└── skills/            # カスタムスキル
    ├── claude-md/
    ├── git-cleanup/
    └── grok-search/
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

### skills/

カスタムスキル（`/スキル名` で呼び出せる拡張機能）を格納するディレクトリ。作成方法は[公式ドキュメント](https://code.claude.com/docs/en/skills)を参照。

| スキル | 説明 | 提供元 |
|--------|------|--------|
| claude-md | CLAUDE.md の作成・改善支援 | 自作 |
| git-cleanup | マージ済みブランチの整理 | 自作 |
| [grok-search](skills/grok-search/README.md) | Grok API で X の投稿を検索・要約 | 自作 |

## カスタマイズ

### ステータスラインの変更

`statusline.sh` を編集する。スクリプトは標準入力から JSON を受け取り、標準出力に表示内容を出力する。

### コマンド許可の追加

`settings.json` の `permissions.allow` に追加：

```json
"Bash(コマンド:*)"
```
