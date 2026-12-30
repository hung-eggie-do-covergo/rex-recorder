// A WKWebView with WebKit's own made-up microphone, so no real one is ever used. Loads URL, then runs the script in JS.
import AppKit
import WebKit

let args = ProcessInfo.processInfo.environment
final class Guide: NSObject, WKUIDelegate, WKNavigationDelegate {
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        guard let js = args["JS"] else { return }
        w.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in print("RESULT", r); fflush(stdout) }
    }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { print("FAIL", e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { print("FAIL", e) }
}
let guide = Guide()
@MainActor func makeView() -> WKWebView {
    let c = WKWebViewConfiguration()
    c.preferences.setValue(true, forKey: "mockCaptureDevicesEnabled")
    let w = WKWebView(frame: .init(x: 0, y: 0, width: 900, height: 700), configuration: c)
    w.uiDelegate = guide; w.navigationDelegate = guide
    w.perform(NSSelectorFromString("_setPageMuted:"), with: 1)
    w.load(URLRequest(url: URL(string: args["URL"]!)!)); return w
}
// WebKit gives no microphone to a page that nobody can see, so this is a very small window in the corner.
MainActor.assumeIsolated {
    NSApplication.shared.setActivationPolicy(.accessory)
    let window = NSWindow(contentRect: .init(x: 4, y: 4, width: 60, height: 60), styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = makeView(); window.level = .floating; window.orderFrontRegardless(); NSApplication.shared.run()
}
