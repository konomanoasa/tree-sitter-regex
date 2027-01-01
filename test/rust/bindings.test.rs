use konomanoasa_tree_sitter_regex as grammar;
use tree_sitter::{Language, Parser, Query, QueryCursor, StreamingIterator};

fn check_language(
  name: &str,
  language: Language,
  node_types: &str,
  highlights: &str,
) {
  let mut parser = Parser::new();
  parser.set_language(&language).unwrap();
  assert_eq!(language.name(), Some(name));
  let tree = parser.parse("", None).unwrap();
  let root = tree.root_node();
  assert!(!node_types.trim().is_empty());

  let query = Query::new(&language, highlights).unwrap();
  let mut cursor = QueryCursor::new();
  let mut matches = cursor.matches(&query, root, b"".as_slice());
  while matches.next().is_some() {}
}

#[test]
fn cmake_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "cmake_regex",
    grammar::LANGUAGE_CMAKE_REGEX.into(),
    grammar::NODE_TYPES_CMAKE_REGEX,
    grammar::HIGHLIGHTS_QUERY_CMAKE_REGEX,
  );
}

#[test]
fn cpp_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "cpp_regex",
    grammar::LANGUAGE_CPP_REGEX.into(),
    grammar::NODE_TYPES_CPP_REGEX,
    grammar::HIGHLIGHTS_QUERY_CPP_REGEX,
  );
}

#[test]
fn el_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "el_regex",
    grammar::LANGUAGE_EL_REGEX.into(),
    grammar::NODE_TYPES_EL_REGEX,
    grammar::HIGHLIGHTS_QUERY_EL_REGEX,
  );
}

#[test]
fn go_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "go_regex",
    grammar::LANGUAGE_GO_REGEX.into(),
    grammar::NODE_TYPES_GO_REGEX,
    grammar::HIGHLIGHTS_QUERY_GO_REGEX,
  );
}

#[test]
fn js_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "js_regex",
    grammar::LANGUAGE_JS_REGEX.into(),
    grammar::NODE_TYPES_JS_REGEX,
    grammar::HIGHLIGHTS_QUERY_JS_REGEX,
  );
}

#[test]
fn lua_pattern_parses_empty_input_and_runs_highlights() {
  check_language(
    "lua_pattern",
    grammar::LANGUAGE_LUA_PATTERN.into(),
    grammar::NODE_TYPES_LUA_PATTERN,
    grammar::HIGHLIGHTS_QUERY_LUA_PATTERN,
  );
}

#[test]
fn pcre2_parses_empty_input_and_runs_highlights() {
  check_language(
    "pcre2",
    grammar::LANGUAGE_PCRE2.into(),
    grammar::NODE_TYPES_PCRE2,
    grammar::HIGHLIGHTS_QUERY_PCRE2,
  );
}

#[test]
fn posix_ere_parses_empty_input_and_runs_highlights() {
  check_language(
    "posix_ere",
    grammar::LANGUAGE_POSIX_ERE.into(),
    grammar::NODE_TYPES_POSIX_ERE,
    grammar::HIGHLIGHTS_QUERY_POSIX_ERE,
  );
}

#[test]
fn py_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "py_regex",
    grammar::LANGUAGE_PY_REGEX.into(),
    grammar::NODE_TYPES_PY_REGEX,
    grammar::HIGHLIGHTS_QUERY_PY_REGEX,
  );
}

#[test]
fn rs_regex_parses_empty_input_and_runs_highlights() {
  check_language(
    "rs_regex",
    grammar::LANGUAGE_RS_REGEX.into(),
    grammar::NODE_TYPES_RS_REGEX,
    grammar::HIGHLIGHTS_QUERY_RS_REGEX,
  );
}
