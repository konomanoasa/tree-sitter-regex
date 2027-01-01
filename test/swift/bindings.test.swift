import Foundation
import SwiftTreeSitter
import TreeSitterRegex
import XCTest

final class TreeSitterRegexTests: XCTestCase {
  func testCmakeRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_cmake_regex()), grammar: "cmake_regex")
  }

  func testCppRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_cpp_regex()), grammar: "cpp_regex")
  }

  func testElRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_el_regex()), grammar: "el_regex")
  }

  func testGoRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_go_regex()), grammar: "go_regex")
  }

  func testJsRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_js_regex()), grammar: "js_regex")
  }

  func testLuaPatternParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_lua_pattern()), grammar: "lua_pattern")
  }

  func testPcre2ParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(Language(language: tree_sitter_pcre2()), grammar: "pcre2")
  }

  func testPosixEreParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_posix_ere()), grammar: "posix_ere")
  }

  func testPyRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_py_regex()), grammar: "py_regex")
  }

  func testRsRegexParsesEmptyInputAndRunsHighlights() throws {
    try checkLanguage(
      Language(language: tree_sitter_rs_regex()), grammar: "rs_regex")
  }

  private func checkLanguage(_ language: Language, grammar: String) throws {
    let parser = Parser()
    try parser.setLanguage(language)
    let tree = try XCTUnwrap(parser.parse(""))
    _ = try XCTUnwrap(tree.rootNode)

    let query = try Query(
      language: language, data: bundledHighlights(for: grammar))
    for _ in query.execute(in: tree) {}
  }

  private func bundledHighlights(for grammar: String) throws -> Data {
    #if os(macOS)
      let runner = Bundle(for: Self.self).bundleURL
    #else
      let runner = URL(fileURLWithPath: CommandLine.arguments[0])
        .resolvingSymlinksInPath()
    #endif
    let products = runner.deletingLastPathComponent()
    let entries = try FileManager.default.contentsOfDirectory(
      at: products, includingPropertiesForKeys: nil)
    let target = "TreeSitterRegex"
    let resources = try XCTUnwrap(
      entries.first {
        $0.deletingPathExtension().lastPathComponent.hasSuffix("_\(target)")
      },
      "Missing \(target) resources in \(products.path)")
    let root = Bundle(url: resources)?.resourceURL ?? resources
    return try Data(
      contentsOf: root.appendingPathComponent(
        "queries/\(grammar)/highlights.scm"))
  }
}
