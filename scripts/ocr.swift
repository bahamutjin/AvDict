// 이미지 파일의 글자를 macOS Vision으로 읽어 한 줄씩 출력한다.
// 사용: ocr <이미지> [언어...]   언어를 주면 그 순서로 읽는다(예: ja-JP ko-KR en-US). 앞 언어가 우선이라
// 일본어·한국어가 섞인 사진은 일본어 우선·한국어 우선으로 두 번 읽는다(web/post-ocr.js).
import Foundation
import Vision
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
if CommandLine.arguments.count > 2 { request.recognitionLanguages = Array(CommandLine.arguments[2...]) }
request.usesLanguageCorrection = false
let handler = VNImageRequestHandler(url: url)
try handler.perform([request])
for observation in request.results ?? [] {
    if let text = observation.topCandidates(1).first?.string { print(text) }
}
