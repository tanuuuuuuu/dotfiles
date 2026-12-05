#!/bin/bash
input=$(cat)

MODEL=$(echo "$input" | jq -r '.model.display_name')
CURRENT_DIR=$(echo "$input" | jq -r '.workspace.current_dir')
DISPLAY_DIR=$(echo "$CURRENT_DIR" | sed "s|^$HOME|~|")

# 色の定義 (GitHub Dark テーマ)
BLUE=$'\033[38;2;88;166;255m'
GREEN=$'\033[38;2;63;185;80m'
YELLOW=$'\033[38;2;210;153;34m'
MAGENTA=$'\033[38;2;188;140;255m'
RED=$'\033[38;2;248;81;85m'
DIM=$'\033[38;2;74;88;92m'
RESET=$'\033[0m'

# 使用率に応じた色を返す (0-49:緑, 50-79:黄, 80-100:赤)
color_for_pct() {
    local pct=$1
    if [ "$pct" -ge 80 ]; then echo "$RED"
    elif [ "$pct" -ge 50 ]; then echo "$YELLOW"
    else echo "$GREEN"
    fi
}

# プログレスバーを生成 (10セグメント, █░)
# 引数: $1=パーセント $2=バーの色
make_bar() {
    local pct=$1
    local color=$2
    local filled=$((pct * 10 / 100))
    [ "$filled" -gt 10 ] && filled=10
    local empty=$((10 - filled))
    local bar=""

    [ "$filled" -gt 0 ] && bar="${color}$(printf "%${filled}s" | tr ' ' '█')"

    if [ "$empty" -gt 0 ]; then
        bar="${bar}${DIM}$(printf "%${empty}s" | tr ' ' '░')${RESET}"
    fi

    echo "$bar"
}

# epoch → JST のリセット時刻文字列 (5h用: H:MM)
format_reset_hm() {
    local epoch=$1
    if [ -z "$epoch" ] || [ "$epoch" = "0" ] || [ "$epoch" = "null" ]; then echo ""; return; fi
    TZ=Asia/Tokyo date -j -f "%s" "$epoch" "+%-H:%M" 2>/dev/null || echo ""
}

# epoch → JST のリセット時刻文字列 (7d用: 24 時間以内なら H:MM、それより先は m/d)
format_reset_7d() {
    local epoch=$1
    if [ -z "$epoch" ] || [ "$epoch" = "0" ] || [ "$epoch" = "null" ]; then echo ""; return; fi
    if [ $((epoch - $(date +%s))) -lt 86400 ]; then
        format_reset_hm "$epoch"
    else
        TZ=Asia/Tokyo date -j -f "%s" "$epoch" "+%-m/%-d" 2>/dev/null || echo ""
    fi
}

# --- 1行目: ディレクトリ (ブランチ) ---
GIT_INFO=""
if git -C "$CURRENT_DIR" rev-parse --git-dir > /dev/null 2>&1; then
    BRANCH=$(git -C "$CURRENT_DIR" branch --show-current 2>/dev/null)
    if [ -n "$BRANCH" ]; then
        DIRTY=""
        if [ -n "$(git -C "$CURRENT_DIR" status --porcelain 2>/dev/null)" ]; then
            DIRTY="${YELLOW}*${RESET}"
        fi
        GIT_INFO=" [${BRANCH}${DIRTY}]"
    fi
fi

echo -e "${DISPLAY_DIR}${GIT_INFO}"

# --- 2行目: コンテキストウィンドウ ---
PCT=$(echo "$input" | jq -r '.context_window.used_percentage // 0' | cut -d. -f1)
[ -z "$PCT" ] || [ "$PCT" = "null" ] && PCT=0
CTX_COLOR=$(color_for_pct "$PCT")
CTX_PCT="${PCT}"
TRANSCRIPT=$(echo "$input" | jq -r '.transcript_path // empty')
COMPACTIONS=0
if [ -n "$TRANSCRIPT" ] && [ -f "$TRANSCRIPT" ]; then
    COMPACTIONS=$(grep '"compactMetadata"' "$TRANSCRIPT" 2>/dev/null | grep -c '"trigger"')
    [ -z "$COMPACTIONS" ] && COMPACTIONS=0
fi
[ "$COMPACTIONS" -ge 1 ] 2>/dev/null && CTX_COLOR="$RED"
CTX_BAR=$(make_bar "$PCT" "$CTX_COLOR")
CTX_PART="ctx ${CTX_BAR} ${CTX_COLOR}${CTX_PCT}%${RESET}"

# --- 2行目: コンテキスト | 5h | 7d を1行で表示 ---
FIVE_H=$(echo "$input" | jq -r '.rate_limits.five_hour.used_percentage // empty' | cut -d. -f1)
SEVEN_D=$(echo "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty' | cut -d. -f1)

FIVE_H_RESETS=$(echo "$input" | jq -r '.rate_limits.five_hour.resets_at // empty')
SEVEN_D_RESETS=$(echo "$input" | jq -r '.rate_limits.seven_day.resets_at // empty')

# 5h と 7d は届いたものだけ出す（5h 制限が無いプランでは 7d だけが届く）
LIMIT_PARTS=""
if [ -n "$FIVE_H" ]; then
    FIVE_COLOR=$(color_for_pct "$FIVE_H")
    FIVE_BAR=$(make_bar "$FIVE_H" "$FIVE_COLOR")
    FIVE_RESET=$(format_reset_hm "$FIVE_H_RESETS")
    FIVE_RESET_PART=""
    [ -n "$FIVE_RESET" ] && FIVE_RESET_PART=" ${DIM}↻${FIVE_RESET}${RESET}"
    LIMIT_PARTS="${LIMIT_PARTS} ${DIM}|${RESET} 5h ${FIVE_BAR} ${FIVE_COLOR}${FIVE_H}%${RESET}${FIVE_RESET_PART}"
fi
# --- モデル別の週次制限（Fable など）---
# statusLine の入力には全体の 7d しか来ない。モデル別の枠は claude CLI への内部問い合わせ
# (get_usage) でしか取れないので、結果を 5 分おきにバックグラウンドで取得してキャッシュから表示する。
# 内部インターフェースのため Claude Code の更新で取れなくなることがある（その場合は表示が消えるだけ）。
USAGE_DIR="$HOME/.cache/claude-statusline"
USAGE_CACHE="$USAGE_DIR/usage.json"
USAGE_STAMP="$USAGE_DIR/last-attempt"

file_mtime() { stat -f %m "$1" 2>/dev/null || echo 0; }

# プロンプトは送らないのでモデルの使用量は消費しない。応答が来たら終了させる（最長 15 秒）
refresh_model_usage() {
    local req="$USAGE_DIR/request.json" out="$USAGE_DIR/response.jsonl" pid
    printf '%s\n' '{"type":"control_request","request_id":"statusline","request":{"subtype":"get_usage","skip_behaviors":true}}' > "$req"
    : > "$out"
    claude -p --safe-mode --no-session-persistence \
        --input-format stream-json --output-format stream-json --verbose \
        < "$req" > "$out" 2>/dev/null &
    pid=$!
    for _ in $(seq 1 75); do
        grep -q '"control_response"' "$out" 2>/dev/null && break
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
    done
    kill "$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
    grep -m1 '"control_response"' "$out" 2>/dev/null \
        | jq -c '.response.response.rate_limits // empty' > "$USAGE_CACHE.new" 2>/dev/null
    [ -s "$USAGE_CACHE.new" ] && mv "$USAGE_CACHE.new" "$USAGE_CACHE" || return

    # Herdr アプリの Agent Usage mod 用: 週次枠を mod が読む形式で書き出す。
    # - sevenDay: 最も消費が進んでいる枠（Fable しか使わなければ Fable の枠）。予測はこの枠で行われる
    # - label: その枠の名前。other: もう一方の枠（全モデル合計）で、ウィジェットの 2 行目に出る
    # リセット時刻は取得のたびに 1 秒未満ずれるので、別の週と誤認されないよう分単位に丸める
    local side="$HOME/.claude/statusline"
    mkdir -p "$side" || return
    jq -c '
        def reset_ms: try ((.resets_at | sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdateiso8601) / 60 | round * 60000) catch null;
        def pct: .percent_precise // .percent;
        def name: .scope.model.display_name // "All";
        [.limits[]? | select(.group == "weekly" and pct != null)] as $all
        | ($all | max_by(pct)) as $top
        | select($top != null)
        | ([$all[] | select(. != $top)] | max_by(pct)) as $second
        | {sevenDay: ($top | pct), sevenDayResets: ($top | reset_ms), label: ($top | name)}
          + (if $second != null and ($second | reset_ms) != null
             then {other: {label: ($second | name), pct: ($second | pct), resets: ($second | reset_ms)}} else {} end)
        | select(.sevenDayResets != null)' "$USAGE_CACHE" > "$side/.usage-cache.json.new" 2>/dev/null
    [ -s "$side/.usage-cache.json.new" ] && mv "$side/.usage-cache.json.new" "$side/.usage-cache.json"
}

NOW=$(date +%s)
if [ $((NOW - $(file_mtime "$USAGE_STAMP"))) -ge 300 ]; then
    mkdir -p "$USAGE_DIR" && touch "$USAGE_STAMP"
    ( refresh_model_usage < /dev/null > /dev/null 2>&1 & )
fi

# 1 時間以上更新できていないキャッシュは古い数字を見せないよう出さない
MODEL_PARTS=""
if [ -f "$USAGE_CACHE" ] && [ $((NOW - $(file_mtime "$USAGE_CACHE"))) -lt 3600 ]; then
    while IFS=$'\t' read -r M_NAME M_PCT; do
        [ -z "$M_NAME" ] && continue
        M_COLOR=$(color_for_pct "$M_PCT")
        M_BAR=$(make_bar "$M_PCT" "$M_COLOR")
        MODEL_PARTS="${MODEL_PARTS} ${M_NAME} ${M_BAR} ${M_COLOR}${M_PCT}%${RESET}"
    done < <(jq -r '.limits[]? | select(.kind == "weekly_scoped" and .scope.model.display_name != null)
                    | [.scope.model.display_name, (.percent | floor)] | @tsv' "$USAGE_CACHE" 2>/dev/null)
fi

# 7d は全体とモデル別を 1 グループにまとめ、リセット時刻は最後に 1 回だけ出す
# モデル別（今効いている枠）を先、全体を後に置く
# 例: 7d Fable ███░ 37% All █░ 19% ↻3:00（モデル別が無いときは 7d █░ 19% ↻3:00）
if [ -n "$SEVEN_D" ] || [ -n "$MODEL_PARTS" ]; then
    SEVEN_PART=" ${DIM}|${RESET} 7d${MODEL_PARTS}"
    if [ -n "$SEVEN_D" ]; then
        SEVEN_COLOR=$(color_for_pct "$SEVEN_D")
        SEVEN_BAR=$(make_bar "$SEVEN_D" "$SEVEN_COLOR")
        [ -n "$MODEL_PARTS" ] && SEVEN_PART="${SEVEN_PART} All"
        SEVEN_PART="${SEVEN_PART} ${SEVEN_BAR} ${SEVEN_COLOR}${SEVEN_D}%${RESET}"
    fi
    SEVEN_RESET=$(format_reset_7d "$SEVEN_D_RESETS")
    [ -n "$SEVEN_RESET" ] && SEVEN_PART="${SEVEN_PART} ${DIM}↻${SEVEN_RESET}${RESET}"
    LIMIT_PARTS="${LIMIT_PARTS}${SEVEN_PART}"
fi

echo -e "${CTX_PART}${LIMIT_PARTS}"
