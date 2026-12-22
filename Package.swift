// swift-tools-version: 6.0

import Foundation
import PackageDescription

let testFiles = try FileManager.default.contentsOfDirectory(
  atPath: "\(Context.packageDirectory)/test/swift")

let parsers = [
  (name: "TreeSitterGoRegexParser", path: "go_regex"),
  (name: "TreeSitterJsRegexParser", path: "js_regex"),
  (name: "TreeSitterPcre2Parser", path: "pcre2"),
  (name: "TreeSitterPosixBreParser", path: "posix_bre"),
  (name: "TreeSitterPosixEreParser", path: "posix_ere"),
  (name: "TreeSitterPyRegexParser", path: "py_regex"),
  (name: "TreeSitterRsRegexParser", path: "rs_regex"),
  (name: "TreeSitterSwiftRegexParser", path: "swift_regex"),
]

let parserTargets = parsers.map {
  Target.target(
    name: $0.name,
    path: $0.path,
    sources: ["src/parser.c"],
    resources: [.copy("queries")],
    publicHeadersPath: "src/tree_sitter"
  )
}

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
      dependencies: parsers.map { .target(name: $0.name) },
      path: ".",
      sources: parsers.map { "\($0.path)/src/scanner.c" },
      publicHeadersPath: "bindings/swift",
      cSettings: [.headerSearchPath("go_regex/src")]
    )
  ] + parserTargets + [
    .testTarget(
      name: "TreeSitterRegexTests",
      dependencies: [
        "TreeSitterRegex",
        .product(name: "SwiftTreeSitter", package: "swift-tree-sitter"),
      ],
      path: "test/swift",
      exclude: testFiles.filter { $0.hasSuffix(".js") }
    )
  ],
  cLanguageStandard: .c17
)
