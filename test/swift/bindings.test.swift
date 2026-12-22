import Foundation
import SwiftTreeSitter
import TreeSitterRegex
import XCTest

final class TreeSitterRegexTests: XCTestCase {
  func testGoRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_go_regex()), source: "(?P<name>\\Q.\\E+)",
      resources: "TreeSitterGoRegexParser", rootType: "pattern",
      capture: "string.regexp", ranges: [NSRange(location: 11, length: 1)])
  }

  func testJsRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_js_regex()),
      source: "(?<name>a+)\\k<name>", resources: "TreeSitterJsRegexParser",
      rootType: "pattern", capture: "string.regexp",
      ranges: [NSRange(location: 8, length: 1)])
  }

  func testPcre2HighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_pcre2()), source: "(?<name>a+)\\k<name>",
      resources: "TreeSitterPcre2Parser", rootType: "pattern",
      capture: "string.regexp", ranges: [NSRange(location: 8, length: 1)])
  }

  func testPosixBreHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_posix_bre()), source: "\\(a\\)\\1",
      resources: "TreeSitterPosixBreParser", rootType: "basic_reg_exp",
      capture: "string.regexp", ranges: [NSRange(location: 2, length: 1)])
  }

  func testPosixEreHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_posix_ere()), source: "(a|b)+",
      resources: "TreeSitterPosixEreParser", rootType: "extended_reg_exp",
      capture: "string.regexp",
      ranges: [
        NSRange(location: 1, length: 1), NSRange(location: 3, length: 1),
      ])
  }

  func testPyRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_py_regex()),
      source: "(?P<name>a+)(?P=name)", resources: "TreeSitterPyRegexParser",
      rootType: "pattern", capture: "string.regexp",
      ranges: [NSRange(location: 9, length: 1)])
  }

  func testRsRegexHighlightsStringRegexp() throws {
    try checkHighlights(
      Language(language: tree_sitter_rs_regex()), source: "(?x:[a-z&&[^b]]+)",
      resources: "TreeSitterRsRegexParser", rootType: "pattern",
      capture: "string.regexp",
      ranges: [
        NSRange(location: 5, length: 1), NSRange(location: 7, length: 1),
        NSRange(location: 12, length: 1),
      ])
  }

  func testSwiftRegexHighlightsLabel() throws {
    try checkHighlights(
      Language(language: tree_sitter_swift_regex()),
      source: "(?<n>\\u{65 301}+)\\k<n>",
      resources: "TreeSitterSwiftRegexParser", rootType: "pattern",
      capture: "label",
      ranges: [
        NSRange(location: 3, length: 1), NSRange(location: 20, length: 1),
      ])
  }

  private func checkHighlights(
    _ language: Language, source: String, resources: String, rootType: String,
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
      language: language, data: bundledHighlights(for: resources))
    let highlights = query.execute(in: tree).resolve(
      with: .init(string: source)
    ).highlights()
    let matches = highlights.filter { $0.name == capture }.map(\.range)
    XCTAssertEqual(matches, ranges)
  }

  private func bundledHighlights(for target: String) throws -> Data {
    #if os(macOS)
      let runner = Bundle(for: Self.self).bundleURL
    #else
      let runner = URL(fileURLWithPath: CommandLine.arguments[0])
        .resolvingSymlinksInPath()
    #endif
    let products = runner.deletingLastPathComponent()
    let entries = try FileManager.default.contentsOfDirectory(
      at: products, includingPropertiesForKeys: nil)
    let resources = try XCTUnwrap(
      entries.first {
        $0.deletingPathExtension().lastPathComponent.hasSuffix("_\(target)")
      },
      "Missing \(target) resources in \(products.path)")
    let root = Bundle(url: resources)?.resourceURL ?? resources
    return try Data(
      contentsOf: root.appendingPathComponent("queries/highlights.scm"))
  }
}
