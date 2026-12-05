use tree_sitter_language::LanguageFn;

unsafe extern "C" {
  fn tree_sitter_ecmaregex() -> *const ();
  fn tree_sitter_pcre2() -> *const ();
  fn tree_sitter_posix_bre() -> *const ();
  fn tree_sitter_posix_ere() -> *const ();
  fn tree_sitter_pyregex() -> *const ();
}

pub const LANGUAGE_ECMAREGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_ecmaregex) };
pub const NODE_TYPES_ECMAREGEX: &str =
  include_str!("../../ecmascript/ecmaregex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_ECMAREGEX: &str =
  include_str!("../../ecmascript/ecmaregex/queries/highlights.scm");

pub const LANGUAGE_PCRE2: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_pcre2) };
pub const NODE_TYPES_PCRE2: &str =
  include_str!("../../pcre2/src/node-types.json");
pub const HIGHLIGHTS_QUERY_PCRE2: &str =
  include_str!("../../pcre2/queries/highlights.scm");

pub const LANGUAGE_POSIX_BRE: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_posix_bre) };
pub const NODE_TYPES_POSIX_BRE: &str =
  include_str!("../../posix/bre/src/node-types.json");
pub const HIGHLIGHTS_QUERY_POSIX_BRE: &str =
  include_str!("../../posix/bre/queries/highlights.scm");

pub const LANGUAGE_POSIX_ERE: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_posix_ere) };
pub const NODE_TYPES_POSIX_ERE: &str =
  include_str!("../../posix/ere/src/node-types.json");
pub const HIGHLIGHTS_QUERY_POSIX_ERE: &str =
  include_str!("../../posix/ere/queries/highlights.scm");

pub const LANGUAGE_PYREGEX: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_pyregex) };
pub const NODE_TYPES_PYREGEX: &str =
  include_str!("../../python/pyregex/src/node-types.json");
pub const HIGHLIGHTS_QUERY_PYREGEX: &str =
  include_str!("../../python/pyregex/queries/highlights.scm");
