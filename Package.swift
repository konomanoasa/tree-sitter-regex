// swift-tools-version: 6.0

import PackageDescription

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
        "cmake_regex/src/parser.c", "cmake_regex/src/scanner.c",
        "cpp_regex/src/parser.c", "cpp_regex/src/scanner.c",
        "el_regex/src/parser.c", "el_regex/src/scanner.c",
        "go_regex/src/parser.c", "go_regex/src/scanner.c",
        "js_regex/src/parser.c", "js_regex/src/scanner.c",
        "lua_pattern/src/parser.c", "lua_pattern/src/scanner.c",
        "pcre2/src/parser.c", "pcre2/src/scanner.c",
        "posix_ere/src/parser.c", "posix_ere/src/scanner.c",
        "py_regex/src/parser.c", "py_regex/src/scanner.c",
        "rs_regex/src/parser.c", "rs_regex/src/scanner.c",
      ],
      resources: [.copy("bindings/swift/queries")],
      publicHeadersPath: "bindings/swift"
    ),
    .testTarget(
      name: "TreeSitterRegexTests",
      dependencies: [
        "TreeSitterRegex",
        .product(name: "SwiftTreeSitter", package: "swift-tree-sitter"),
      ],
      path: "test/swift",
      exclude: ["build.test.js"]
    ),
  ],
  cLanguageStandard: .c17
)
