// Reads a photo or a PDF from standard input and prints {"pages": [text], "total": n}. macOS's own Vision and PDFKit; nothing leaves the Mac.
// Exit 2: not an image or a PDF this can open. Built by ops/read-text-setup.sh, run once for each file by ops/read-text.mjs.
import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import Vision

let maxPages = 100
let maxSide: CGFloat = 4000  // of the picture that is read: a small file can declare a huge one

func fail() -> Never { exit(2) }

func read(_ image: CGImage) -> String {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.usesLanguageCorrection = true
  request.recognitionLanguages = ["en-US", "tr-TR"]
  guard (try? VNImageRequestHandler(cgImage: image).perform([request])) != nil else { fail() }
  return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
}

func draw(_ page: PDFPage) -> CGImage? {
  let box = page.bounds(for: .cropBox)
  let turned = page.rotation % 180 != 0
  let size = turned ? CGSize(width: box.height, height: box.width) : box.size
  guard size.width > 0, size.height > 0, size.width.isFinite, size.height.isFinite else { return nil }
  let scale = min(3, maxSide / max(size.width, size.height))  // 216 dots an inch
  let (width, height) = (Int(size.width * scale), Int(size.height * scale))
  guard width > 0, height > 0,
    let context = CGContext(
      data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
  else { return nil }
  context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  context.fill(CGRect(x: 0, y: 0, width: width, height: height))
  context.scaleBy(x: scale, y: scale)
  page.draw(with: .cropBox, to: context)
  return context.makeImage()
}

let data = FileHandle.standardInput.readDataToEndOfFile()
var pages: [String] = []
var total = 1

if data.starts(with: Array("%PDF-".utf8)) {
  guard let document = PDFDocument(data: data), !document.isLocked, document.pageCount > 0 else { fail() }
  total = document.pageCount
  for index in 0..<min(total, maxPages) {
    autoreleasepool { pages.append(document.page(at: index).flatMap(draw).map { read($0) } ?? "") }
  }
} else {
  guard let source = CGImageSourceCreateWithData(data as CFData, nil),
    let image = CGImageSourceCreateThumbnailAtIndex(
      source, 0,
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: maxSide,
        kCGImageSourceCreateThumbnailWithTransform: true,  // a phone stores a turned photo with a note of which way is up
      ] as CFDictionary)
  else { fail() }
  pages = [read(image)]
}

FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: ["pages": pages, "total": total]))
