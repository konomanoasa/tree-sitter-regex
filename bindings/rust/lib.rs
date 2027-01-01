use tree_sitter_language::LanguageFn;

unsafe extern "C" {
  fn tree_sitter_cmake_regex() -> *const ();
  fn tree_sitter_cpp_regex() -> *const ();
  fn tree_sitter_el_regex() -> *const ();
  fn tree_sitter_go_regex() -> *const ();
  fn tree_sitter_js_regex() -> *const ();
  fn tree_sitter_lua_pattern() -> *const ();
  fn tree_sitter_pcre2() -> *const ();
  fn tree_sitter_posix_ere() -> *const ();
  fn tree_sitter_py_regex() -> *const ();
  fn tree_sitter_rs_regex() -> *const ();
}

pub const LANGUAGE_CMAKE_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_cmake_regex) };
pub const NODE_TYPES_CMAKE_REGEX: &str =
  include_str!("../../cmake_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_CMAKE_REGEX: &str =
  include_str!("../../cmake_regex/queries/highlights.scm");

pub const LANGUAGE_CPP_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_cpp_regex) };
pub const NODE_TYPES_CPP_REGEX: &str =
  include_str!("../../cpp_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_CPP_REGEX: &str =
  include_str!("../../cpp_regex/queries/highlights.scm");

pub const LANGUAGE_EL_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_el_regex) };
pub const NODE_TYPES_EL_REGEX: &str =
  include_str!("../../el_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_EL_REGEX: &str =
  include_str!("../../el_regex/queries/highlights.scm");

pub const LANGUAGE_GO_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_go_regex) };
pub const NODE_TYPES_GO_REGEX: &str =
  include_str!("../../go_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_GO_REGEX: &str =
  include_str!("../../go_regex/queries/highlights.scm");

pub const LANGUAGE_JS_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_js_regex) };
pub const NODE_TYPES_JS_REGEX: &str =
  include_str!("../../js_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_JS_REGEX: &str =
  include_str!("../../js_regex/queries/highlights.scm");

pub const LANGUAGE_LUA_PATTERN: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_lua_pattern) };
pub const NODE_TYPES_LUA_PATTERN: &str =
  include_str!("../../lua_pattern/src/node-types.json");
pub const HIGHLIGHTS_QUERY_LUA_PATTERN: &str =
  include_str!("../../lua_pattern/queries/highlights.scm");

pub const LANGUAGE_PCRE2: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_pcre2) };
pub const NODE_TYPES_PCRE2: &str =
  include_str!("../../pcre2/src/node-types.json");
pub const HIGHLIGHTS_QUERY_PCRE2: &str =
  include_str!("../../pcre2/queries/highlights.scm");

pub const LANGUAGE_POSIX_ERE: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_posix_ere) };
pub const NODE_TYPES_POSIX_ERE: &str =
  include_str!("../../posix_ere/src/node-types.json");
pub const HIGHLIGHTS_QUERY_POSIX_ERE: &str =
  include_str!("../../posix_ere/queries/highlights.scm");

pub const LANGUAGE_PY_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_py_regex) };
pub const NODE_TYPES_PY_REGEX: &str =
  include_str!("../../py_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_PY_REGEX: &str =
  include_str!("../../py_regex/queries/highlights.scm");

pub const LANGUAGE_RS_REGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_rs_regex) };
pub const NODE_TYPES_RS_REGEX: &str =
  include_str!("../../rs_regex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_RS_REGEX: &str =
  include_str!("../../rs_regex/queries/highlights.scm");
