// Listens to a take on this Mac and tells how it differs from the line. Called from Rust, and answers in JSON.
import AVFoundation
import Speech

/// The words to compare. Numbers are spelled out, as one side may have "3" and the other "three".
func plain(_ text: String, _ locale: Locale) -> [String] {
    let spell = NumberFormatter(); spell.numberStyle = .spellOut; spell.locale = locale
    let split = CharacterSet(charactersIn: " -–—:/\n\t…"), language = locale.language.languageCode?.identifier ?? ""
    // These are written without spaces between words, so they are compared by character.
    let byCharacter = ["zh", "yue", "ja", "th"].contains(language)
    func spelled(_ digits: String) -> String { Int(digits).flatMap { spell.string(from: NSNumber(value: $0)) } ?? digits }
    func bare(_ s: String) -> String { String(String.UnicodeScalarView(s.precomposedStringWithCanonicalMapping.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) })) }
    // macOS writes "2nd" when somebody says "second".
    let ordinals = ["1st": "first", "2nd": "second", "3rd": "third", "4th": "fourth", "5th": "fifth", "6th": "sixth", "7th": "seventh", "8th": "eighth", "9th": "ninth", "10th": "tenth"]
    let low = text.lowercased(with: locale).replacing(#/\b[0-9]+(?:st|nd|rd|th)\b/#) { ordinals[String($0.output)] ?? String($0.output) }
    if byCharacter { return bare(low.replacing(#/[0-9]+/#) { spelled(String($0.output)) }).map(String.init) }
    return low.components(separatedBy: split).flatMap { spelled(bare($0)).components(separatedBy: CharacterSet(charactersIn: " -\u{ad}")) }.filter { !$0.isEmpty }
}

/// The words of `a` that are not in `b`, by their place, and the other way round. One word heard as two ("home lab") is fine.
func difference(_ a: [String], _ b: [String]) -> (missing: [Int], extra: [String]) {
    var best = Array(repeating: Array(repeating: 0, count: b.count + 1), count: a.count + 1)
    for i in a.indices.reversed() { for j in b.indices.reversed() { best[i][j] = a[i] == b[j] ? best[i + 1][j + 1] + 1 : max(best[i + 1][j], best[i][j + 1]) } }
    var i = 0, j = 0, missing: [Int] = [], extra: [String] = [], lost: [Int] = [], added: [String] = []
    func close() { if lost.map({ a[$0] }).joined() != added.joined() { missing += lost; extra += added }; lost = []; added = [] }
    while i < a.count || j < b.count {
        if i < a.count, j < b.count, a[i] == b[j] { close(); i += 1; j += 1 }
        else if j == b.count || (i < a.count && best[i + 1][j] >= best[i][j + 1]) { lost.append(i); i += 1 }
        else { added.append(b[j]); j += 1 }
    }
    close(); return (missing, extra)
}

/// How the line and what was heard differ. `unclear` has the places of the missing words in the line, split at its spaces.
func compared(_ line: String, _ heard: String, _ locale: Locale) -> [String: Any] {
    let words = plain(line, locale), d = difference(words, plain(heard, locale)), missing = Set(d.missing), pieces = line.split(whereSeparator: \.isWhitespace).map { plain(String($0), locale).count }
    var at = 0, unclear: [Int] = []
    for (i, count) in pieces.enumerated() { if (at..<at + count).contains(where: missing.contains) { unclear.append(i) }; at += count }
    // Without spaces between the words, the pieces are too long to point at one.
    let spaced = at == words.count && (pieces.count > 1 || words.count == 1)
    return ["missing": d.missing.map { words[$0] }, "extra": d.extra, "unclear": spaced ? unclear : []]
}

enum Ear {
    case speech(SpeechTranscriber, Locale), dictation(DictationTranscriber, Locale)
    var module: any SpeechModule { switch self { case .speech(let m, _): m; case .dictation(let m, _): m } }
    var locale: Locale { switch self { case .speech(_, let l), .dictation(_, let l): l } }
}

/// The newer model where it knows the language. The dictation one knows more of them, such as Vietnamese.
func ear(_ name: String) async -> Ear? {
    let wanted = Locale(identifier: name)
    func same(_ l: Locale?) -> Locale? { l?.language.languageCode == wanted.language.languageCode ? l : nil }
    if let l = same(await SpeechTranscriber.supportedLocale(equivalentTo: wanted)) { return .speech(SpeechTranscriber(locale: l, preset: .transcription), l) }
    if let l = same(await DictationTranscriber.supportedLocale(equivalentTo: wanted)) { return .dictation(DictationTranscriber(locale: l, preset: .longDictation), l) }
    return nil
}

func hear(_ take: URL, _ ear: Ear) async throws -> String {
    let analyzer = SpeechAnalyzer(modules: [ear.module]), file = try AVAudioFile(forReading: take)
    let text = Task {
        var all: [String] = []
        switch ear {
        case .speech(let m, _): for try await r in m.results { all.append(String(r.text.characters)) }
        case .dictation(let m, _): for try await r in m.results where r.isFinal { all.append(String(r.text.characters)) }
        }
        return all.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }.joined(separator: " ")
    }
    if let end = try await analyzer.analyzeSequence(from: file) { try await analyzer.finalizeAndFinish(through: end) } else { await analyzer.cancelAndFinishNow() }
    return try await text.value
}

private func answer(_ a: [String]) async -> [String: Any] {
    if a.count == 4, a[0] == "compare" {
        return compared(a[1], a[2], Locale(identifier: a[3]))
    }
    guard let name = a.last, let ear = await ear(name) else { return ["state": "unknown", "problem": "This Mac can't check words in \(a.last ?? "")"] }
    let missing = "The words are not checked: run `rex-recorder language \(name)` once to install that language"
    do {
        _ = try? await AssetInventory.reserve(locale: ear.locale)       // each program has to claim a language before it counts as installed
        func ready() async -> Bool { await AssetInventory.status(forModules: [ear.module]) == .installed }
        switch a.first {
        case "language" where !(await ready()): return ["state": "missing", "problem": missing]
        case "language": return ["state": "ready"]
        case "install":
            if !(await ready()) { try await AssetInventory.assetInstallationRequest(supporting: [ear.module])?.downloadAndInstall() }
            return await ready() ? ["state": "ready"] : ["state": "missing", "problem": "macOS didn't install \(name)"]
        case "hear" where a.count == 4:
            guard await ready() else { return ["problem": missing] }
            let heard = try await hear(URL(fileURLWithPath: a[1]), ear)
            return compared(a[2], heard, ear.locale).merging(["heard": heard]) { $1 }
        default: return ["problem": "Unknown command"]
        }
    } catch { return ["problem": error.localizedDescription] }
}

/// Takes the words of a command as a JSON list, and prints the answer. It ends the process: macOS keeps threads of its own.
@_cdecl("hearing_main") public func hearingMain(_ words: UnsafePointer<CChar>) -> Never {
    let a = (try? JSONDecoder().decode([String].self, from: Data(String(cString: words).utf8))) ?? []
    Task.detached {
        print(String(decoding: try! JSONSerialization.data(withJSONObject: await answer(a), options: .sortedKeys), as: UTF8.self)); exit(0)
    }
    dispatchMain()
}
