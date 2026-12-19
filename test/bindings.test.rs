use konomanoasa_tree_sitter_regex as grammar;
use tree_sitter::{Parser, Query, QueryCursor, StreamingIterator};

#[test]
fn parses_source_and_exposes_node_types_and_highlights() {
  for (name, language, node_types, highlights, source, root_kind) in [
    (
      "go_regex",
      grammar::LANGUAGE_GO_REGEX,
      grammar::NODE_TYPES_GO_REGEX,
      grammar::HIGHLIGHTS_QUERY_GO_REGEX,
      r"(?P<name>\Q.\E+)",
      "pattern",
    ),
    (
      "js_regex",
      grammar::LANGUAGE_JS_REGEX,
      grammar::NODE_TYPES_JS_REGEX,
      grammar::HIGHLIGHTS_QUERY_JS_REGEX,
      r"(?<name>a+)\k<name>",
      "pattern",
    ),
    (
      "pcre2",
      grammar::LANGUAGE_PCRE2,
      grammar::NODE_TYPES_PCRE2,
      grammar::HIGHLIGHTS_QUERY_PCRE2,
      r"(?<name>a+)\k<name>",
      "pattern",
    ),
    (
      "posix_bre",
      grammar::LANGUAGE_POSIX_BRE,
      grammar::NODE_TYPES_POSIX_BRE,
      grammar::HIGHLIGHTS_QUERY_POSIX_BRE,
      r"\(a\)\1",
      "basic_reg_exp",
    ),
    (
      "posix_ere",
      grammar::LANGUAGE_POSIX_ERE,
      grammar::NODE_TYPES_POSIX_ERE,
      grammar::HIGHLIGHTS_QUERY_POSIX_ERE,
      "(a|b)+",
      "extended_reg_exp",
    ),
    (
      "py_regex",
      grammar::LANGUAGE_PY_REGEX,
      grammar::NODE_TYPES_PY_REGEX,
      grammar::HIGHLIGHTS_QUERY_PY_REGEX,
      "(?P<name>a+)(?P=name)",
      "pattern",
    ),
    (
      "rs_regex",
      grammar::LANGUAGE_RS_REGEX,
      grammar::NODE_TYPES_RS_REGEX,
      grammar::HIGHLIGHTS_QUERY_RS_REGEX,
      "(?x:[a-z&&[^b]]+)",
      "pattern",
    ),
    (
      "swift_regex",
      grammar::LANGUAGE_SWIFT_REGEX,
      grammar::NODE_TYPES_SWIFT_REGEX,
      grammar::HIGHLIGHTS_QUERY_SWIFT_REGEX,
      r"(?<n>\u{65 301}+)\k<n>",
      "pattern",
    ),
  ] {
    let language = language.into();
    let mut parser = Parser::new();
    parser.set_language(&language).unwrap();
    assert_eq!(language.name(), Some(name));
    let tree = parser.parse(source, None).unwrap();
    let root = tree.root_node();
    assert_eq!(root.kind(), root_kind, "{source}");
    assert_eq!(root.byte_range(), 0..source.len(), "{source}");
    assert!(!root.has_error(), "{source}");
    assert!(node_types.contains(&format!("\"{root_kind}\"")), "{source}");
    let query = Query::new(&language, highlights).unwrap();
    let sample = parser.parse("a", None).unwrap();
    let mut cursor = QueryCursor::new();
    let mut captures =
      cursor.captures(&query, sample.root_node(), b"a".as_slice());
    let mut literals = Vec::new();
    while let Some((matched, index)) = captures.next() {
      let capture = matched.captures()[*index];
      if query.capture_names()[capture.index as usize] == "string.regexp" {
        literals.push((capture.node.start_byte(), capture.node.end_byte()));
      }
    }
    assert_eq!(literals, [(0, 1)]);
  }
}
