#!/bin/bash
# data-viz スキルが準拠する 2 つの指針を、手元に落として読める形にする。
#   デジタル庁「ダッシュボードデザインの実践ガイドブック」: PDF、全ページの文字、ページごとの画像
#   英国政府 Analysis Function「Data visualisation: charts」: 全文の文字
# 取得の道具（WebFetch など）は、大きい PDF を取れず、長いページを途中で切る。それを避けるために curl で取る。
# 落とす先は ~/.cache/data-viz-guides（リポジトリの外）。
set -euo pipefail

CACHE="${DATA_VIZ_GUIDES_DIR:-$HOME/.cache/data-viz-guides}"
UA="Mozilla/5.0"
DIGITAL_PAGE="https://www.digital.go.jp/resources/dashboard-guidebook"
UK_PAGE="https://analysisfunction.civilservice.gov.uk/policy-store/data-visualisation-charts"

for cmd in curl python3 pdftotext pdftoppm; do
  command -v "$cmd" >/dev/null || { echo "足りないコマンド: $cmd（pdftotext と pdftoppm は brew install poppler）" >&2; exit 1; }
done
mkdir -p "$CACHE/digital" "$CACHE/uk"

# --- デジタル庁: 配布ページから本体の PDF を探して落とす ---
curl -fsSL -A "$UA" -o "$CACHE/digital/page.html" "$DIGITAL_PAGE"
PDF_URL=$(python3 -I - "$CACHE/digital/page.html" <<'PY'
import re, sys, urllib.parse
html = open(sys.argv[1], encoding="utf-8", errors="replace").read()
links = re.findall(r'<a[^>]+href="([^"]+\.pdf)"[^>]*>(.*?)</a>', html, re.S)
main = [h for h, t in links if "本体" in re.sub(r"<[^>]+>", "", t)] or [h for h, _ in links if "guidebook_guidebook" in h]
if not main:
    sys.exit("配布ページに、ガイドブック本体の PDF が見つからない")
print(urllib.parse.urljoin("https://www.digital.go.jp/", main[0]))
PY
)
STEM=$(basename "$PDF_URL" .pdf)
DIR="$CACHE/digital/$STEM"
if [ ! -s "$DIR/guidebook.txt" ] || [ -z "$(ls "$DIR/pages" 2>/dev/null)" ]; then
  mkdir -p "$DIR/pages"
  curl -fsSL -A "$UA" -o "$DIR/guidebook.pdf" "$PDF_URL"
  pdftotext -layout "$DIR/guidebook.pdf" "$DIR/guidebook.txt"
  pdftoppm -r 70 -png "$DIR/guidebook.pdf" "$DIR/pages/p"
fi
PAGES=$(ls "$DIR/pages" | wc -l | tr -d ' ')

# --- 英国政府: ページ全文を文字にする ---
curl -fsSL -A "$UA" -o "$CACHE/uk/charts.html" "$UK_PAGE"
python3 -I - "$CACHE/uk/charts.html" "$CACHE/uk/charts.txt" <<'PY'
import html, re, sys
src = open(sys.argv[1], encoding="utf-8", errors="replace").read()
m = re.search(r"<main.*?</main>", src, re.S)
t = m.group(0) if m else src
t = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", t, flags=re.S)
t = re.sub(r'<img[^>]*alt="([^"]*)"[^>]*>', r"\n[図: \1]\n", t)
t = re.sub(r"<h([1-6])[^>]*>", lambda m: "\n\n" + "#" * int(m.group(1)) + " ", t)
t = re.sub(r"<li[^>]*>", "\n- ", t)
t = re.sub(r"<(td|th)[^>]*>", " | ", t)
t = re.sub(r"<(p|div|tr|br|/h[1-6])[^>]*>", "\n", t)
t = html.unescape(re.sub(r"<[^>]+>", "", t))
t = re.sub(r"[ \t]+", " ", t)
t = re.sub(r"\n\s*\n+", "\n\n", t).strip() + "\n"
if "Line charts" not in t or "Pie charts" not in t:
    sys.exit("英国政府の指針を最後まで取れていない")
open(sys.argv[2], "w", encoding="utf-8").write(t)
PY

echo "デジタル庁のガイドブック（${PAGES} ページ）"
echo "  文字（全ページ）: $DIR/guidebook.txt"
echo "  画像（1 ページ 1 枚）: $DIR/pages/p-01.png から"
echo "  PDF: $DIR/guidebook.pdf"
echo "英国政府の指針（$(wc -l < "$CACHE/uk/charts.txt" | tr -d ' ') 行）"
echo "  文字（全文）: $CACHE/uk/charts.txt"
