// OCR floor-plan images with Apple Vision. usage: swift scripts/ocr.swift <plansDir> <out.json> <shard> <shards> [existing.json]
import Foundation
import Vision
import AppKit
let a = CommandLine.arguments
let root = a[1], out = a[2], shard = Int(a[3])!, shards = Int(a[4])!
var result: [String: String] = [:]
var done: [String: String] = [:]
if a.count > 5, let d = try? Data(contentsOf: URL(fileURLWithPath: a[5])), let j = try? JSONSerialization.jsonObject(with: d) as? [String: String] { done = j }
let fm = FileManager.default
let slugs = try fm.contentsOfDirectory(atPath: root).sorted()
for (n, slug) in slugs.enumerated() where n % shards == shard {
  for f in try fm.contentsOfDirectory(atPath: "\(root)/\(slug)").sorted() {
    let key = "\(slug)/\(f)"
    if let t = done[key] { result[key] = t; continue }
    guard let img = NSImage(contentsOfFile: "\(root)/\(slug)/\(f)"), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    let req = VNRecognizeTextRequest(); req.recognitionLevel = .accurate; req.recognitionLanguages = ["pt-BR", "en-US"]; req.usesLanguageCorrection = false
    try? VNImageRequestHandler(cgImage: cg).perform([req])
    result[key] = ((req.results as? [VNRecognizedTextObservation]) ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " | ")
  }
}
try JSONSerialization.data(withJSONObject: result as NSDictionary).write(to: URL(fileURLWithPath: out))
print("shard", shard, "ocr'd", result.count)
