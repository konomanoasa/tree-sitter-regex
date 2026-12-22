// swift-tools-version: 6.0

import Foundation
import PackageDescription

let testFiles = try FileManager.default.contentsOfDirectory(
  atPath: "\(Context.packageDirectory)/test/swift")

let package = Package(
  name: "TreeSitterRegex",
  products: [
    .library(name: "TreeSitterRegex", targets: ["TreeSitterRegex"])
  ],
  dependencies: [
    .package(
      url: "https://github.com/tree-sitter/swift-tree-sitter", exact: "0.10.0")
  ],
  targets: [
    .target(
      name: "TreeSitterRegex",
      path: ".",
      sources: [
        "go_regex/src/parser.c", "go_regex/src/scanner.c",
        "js_regex/src/parser.c", "js_regex/src/scanner.c",
        "posix_ere/src/parser.c", "posix_ere/src/scanner.c",
        "py_regex/src/parser.c", "py_regex/src/scanner.c",
        "rs_regex/src/parser.c", "rs_regex/src/scanner.c",
      ],
      resources: [.copy("queries")],
      publicHeadersPath: "bindings/swift",
      cSettings: [.headerSearchPath("js_regex/src")]
    ),
    .testTarget(
      name: "TreeSitterRegexTests",
      dependencies: [
        "TreeSitterRegex",
        .product(name: "SwiftTreeSitter", package: "swift-tree-sitter"),
      ],
      path: "test/swift",
      exclude: testFiles.filter { $0.hasSuffix(".js") }
    ),
  ],
  cLanguageStandard: .c17
)
