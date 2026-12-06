// Herdr の窓が「いま画面のどこにあるか」と「その手前にどの窓があるか」を見張り、変わったときだけ JSON を 1 行出す。
// dock.js がこのプログラムを子として起動し、標準出力を読む（初回やこのファイルを変えたときは dock.js がコンパイルし直す）。
//
// なぜ Swift で別プログラムにするのか:
// macOS の窓の一覧（CGWindowListCopyWindowInfo）は Electron/Node からは直接呼べない。
// 毎回コマンドを起動すると遅いので、起動しっぱなしで 80 ms ごとに調べ、変化だけを知らせる形にしている。
// この関数は「画面収録」の許可がなくても、窓の位置・大きさ・持ち主は教えてくれる。
import CoreGraphics
import Foundation

setvbuf(stdout, nil, _IOLBF, 0) // 1 行ごとにすぐ送り出す（溜め込むと main.js に届くのが遅れる）

func reading() -> String {
    // 画面に出ている窓だけを、手前（見る人に近い方）から順に受け取る
    let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
    // layer 0 が普通のアプリの窓。メニューバーや Dock は別の layer なので数えない
    let normal = list.filter { ($0[kCGWindowLayer as String] as? Int) == 0 }
    func area(_ w: [String: Any]) -> Double {
        let b = w[kCGWindowBounds as String] as? [String: Double] ?? [:]
        return (b["Width"] ?? 0) * (b["Height"] ?? 0)
    }
    // Herdr は全画面のとき細い帯（ツールバー）の窓も持っているので、一番大きい窓を本体とみなす
    var hostIndex: Int? = nil
    for (i, w) in normal.enumerated() where (w[kCGWindowOwnerName as String] as? String) == "Herdr" {
        if hostIndex == nil || area(w) > area(normal[hostIndex!]) { hostIndex = i }
    }
    // 型を明示しないと Swift の型推論が長い式で時間切れになるので、1 項目ずつ組み立てる
    func ident(_ w: [String: Any]) -> [String: Any] {
        let id: Int = w[kCGWindowNumber as String] as? Int ?? 0
        let pid: Int = w[kCGWindowOwnerPID as String] as? Int ?? 0
        return ["id": id, "pid": pid]
    }
    var out: [String: Any] = ["host": NSNull(), "above": [Any]()]
    if let hi = hostIndex {
        let b: [String: Double] = normal[hi][kCGWindowBounds as String] as? [String: Double] ?? [:]
        var host = ident(normal[hi])
        host["x"] = b["X"] ?? 0
        host["y"] = b["Y"] ?? 0
        host["w"] = b["Width"] ?? 0
        host["h"] = b["Height"] ?? 0
        out["host"] = host
        out["above"] = normal[..<hi].map(ident)
    }
    // .sortedKeys: 同じ内容なら毎回同じ文字列になるので、文字列の比較だけで「変わったか」がわかる
    let data = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
    return String(data: data, encoding: .utf8)!
}

var last = ""
while true {
    // 親（dock.js を動かす Electron）が死ぬと、親の番号が 1（launchd）に付け替わる。そうなったら自分も終わる
    if getppid() == 1 { exit(0) }
    let now = reading()
    if now != last { print(now); last = now }
    usleep(80_000)
}
