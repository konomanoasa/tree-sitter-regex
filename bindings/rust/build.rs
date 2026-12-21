use std::path::Path;

fn main() {
  let mut build = cc::Build::new();
  build.std("c17");
  if build.get_compiler().is_like_msvc() {
    build.flag("-utf-8");
  }

  let grammars = [
    ("go_regex/src", "tree-sitter-go-regex"),
    ("js_regex/src", "tree-sitter-js-regex"),
    ("pcre2/src", "tree-sitter-pcre2"),
    ("posix_bre/src", "tree-sitter-posix-bre"),
    ("posix_ere/src", "tree-sitter-posix-ere"),
    ("py_regex/src", "tree-sitter-py-regex"),
    ("rs_regex/src", "tree-sitter-rs-regex"),
    ("swift_regex/src", "tree-sitter-swift-regex"),
  ];
  let headers = ["common/posix/scanner.h", "common/scanner.h"];
  for path in grammars
    .iter()
    .map(|&(directory, _)| directory)
    .chain(headers)
  {
    println!("cargo::rerun-if-changed={path}");
  }

  for (directory, library) in grammars {
    let directory = Path::new(directory);
    build
      .clone()
      .include(directory)
      .files([directory.join("parser.c"), directory.join("scanner.c")])
      .compile(library);
  }
}
