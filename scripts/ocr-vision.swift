// macOS Vision OCR：按行输出图片文字（同一行的多个文本块按 x 坐标拼接）
// 用法：swift scripts/ocr-vision.swift 图片路径
import Foundation
import Vision

guard CommandLine.arguments.count > 1 else { FileHandle.standardError.write("用法: swift ocr-vision.swift <image>\n".data(using: .utf8)!); exit(1) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["pt-BR", "zh-Hans", "en-US"]
request.usesLanguageCorrection = false
try VNImageRequestHandler(url: url).perform([request])

let items = (request.results ?? []).compactMap { o -> (CGRect, String)? in
  guard let t = o.topCandidates(1).first?.string else { return nil }
  return (o.boundingBox, t)
}.sorted { $0.0.midY > $1.0.midY }

var rows: [[(CGRect, String)]] = []
for item in items {
  if let last = rows.last?.first, abs(last.0.midY - item.0.midY) < max(last.0.height, item.0.height) / 2 {
    rows[rows.count - 1].append(item)
  } else {
    rows.append([item])
  }
}
for row in rows { print(row.sorted { $0.0.minX < $1.0.minX }.map { $0.1 }.joined(separator: " ")) }
