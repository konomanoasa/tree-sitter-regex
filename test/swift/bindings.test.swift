import Foundation
import SwiftTreeSitter
import TreeSitterRegex
import XCTest

final class TreeSitterRegexTests: XCTestCase {
  func testElRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_el_regex()), source: "\\(?2:a\\)\\2",
      grammar: "el_regex", rootType: "pattern",
      capture: "string.regexp", ranges: [NSRange(location: 5, length: 1)])
  }

  func testGoRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_go_regex()), source: "(?P<name>\\Q.\\E+)",
      grammar: "go_regex", rootType: "pattern",
      capture: "string.regexp", ranges: [NSRange(location: 11, length: 1)])
  }

  func testJsRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_js_regex()),
      source: "(?<name>a+)\\k<name>", grammar: "js_regex",
      rootType: "pattern", capture: "string.regexp",
      ranges: [NSRange(location: 8, length: 1)])
  }

  func testPcre2HighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_pcre2()), source: "(?|a|b)+",
      grammar: "pcre2", rootType: "pattern",
      capture: "string.regexp",
      ranges: [
        NSRange(location: 3, length: 1), NSRange(location: 5, length: 1),
      ])
  }

  func testPosixEreHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_posix_ere()), source: "(a|b)+",
      grammar: "posix_ere", rootType: "extended_reg_exp",
      capture: "string.regexp",
      ranges: [
        NSRange(location: 1, length: 1), NSRange(location: 3, length: 1),
      ])
  }

  func testPyRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_py_regex()),
      source: "(?P<name>a+)(?P=name)", grammar: "py_regex",
      rootType: "pattern", capture: "string.regexp",
      ranges: [NSRange(location: 9, length: 1)])
  }

  func testRsRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_rs_regex()), source: "(?x:[a-z&&[^b]]+)",
      grammar: "rs_regex", rootType: "pattern",
      capture: "string.regexp",
      ranges: [
        NSRange(location: 5, length: 1), NSRange(location: 7, length: 1),
        NSRange(location: 12, length: 1),
      ])
  }

  private func checkHighlights(
    _ language: Language, source: String, grammar: String, rootType: String,
    capture: String, ranges: [NSRange]
  ) throws {
    let parser = Parser()
    try parser.setLanguage(language)
    let tree = try XCTUnwrap(parser.parse(source))
    let root = try XCTUnwrap(tree.rootNode)
    XCTAssertEqual(root.nodeType, rootType)
    XCTAssertFalse(root.hasError)
    XCTAssertEqual(root.range, NSRange(location: 0, length: source.utf16.count))

    let query = try Query(
      language: language, data: bundledHighlights(for: grammar))
    let highlights = query.execute(in: tree).resolve(
      with: .init(string: source)
    ).highlights()
    let matches = highlights.filter { $0.name == capture }.map(\.range)
    XCTAssertEqual(matches, ranges)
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
