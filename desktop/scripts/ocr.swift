// vd-ocr: Texterkennung mit Apples Vision-Framework (offline, Deutsch/Englisch).
// Aufruf: vd-ocr <bilddatei>  →  erkannte Zeilen von oben nach unten auf stdout.
// Exit 1 + Meldung auf stderr, wenn das Bild nicht lesbar ist.
import AppKit
import Vision

guard CommandLine.arguments.count == 2 else {
  FileHandle.standardError.write("Aufruf: vd-ocr <bilddatei>\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let image = NSImage(contentsOf: url),
  let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
else {
  FileHandle.standardError.write("Bild nicht lesbar: \(url.path)\n".data(using: .utf8)!)
  exit(1)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["de-DE", "en-US"]
request.usesLanguageCorrection = true

do {
  try VNImageRequestHandler(cgImage: cgImage).perform([request])
} catch {
  FileHandle.standardError.write("Texterkennung fehlgeschlagen: \(error.localizedDescription)\n".data(using: .utf8)!)
  exit(1)
}

// Vision-Koordinaten: Ursprung unten links. Zeilen von oben nach unten, innerhalb einer Zeile von links.
let lines = (request.results ?? [])
  .compactMap { obs -> (CGRect, String)? in
    guard let text = obs.topCandidates(1).first?.string else { return nil }
    return (obs.boundingBox, text)
  }
  .sorted { a, b in
    abs(a.0.midY - b.0.midY) < min(a.0.height, b.0.height) / 2 ? a.0.minX < b.0.minX : a.0.midY > b.0.midY
  }
for (_, text) in lines { print(text) }
