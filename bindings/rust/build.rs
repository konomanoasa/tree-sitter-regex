use std::path::Path;

fn main() {
  let mut build = cc::Build::new();
  build.std("c17");
  if build.get_compiler().is_like_msvc() {
    build.flag("-utf-8");
  }

  let grammars = [
    ("cmake_regex/src", "tree-sitter-cmake-regex"),
    ("cpp_regex/src", "tree-sitter-cpp-regex"),
    ("el_regex/src", "tree-sitter-el-regex"),
    ("go_regex/src", "tree-sitter-go-regex"),
    ("js_regex/src", "tree-sitter-js-regex"),
    ("lua_pattern/src", "tree-sitter-lua-pattern"),
    ("pcre2/src", "tree-sitter-pcre2"),
    ("posix_ere/src", "tree-sitter-posix-ere"),
    ("py_regex/src", "tree-sitter-py-regex"),
    ("rs_regex/src", "tree-sitter-rs-regex"),
  ];
  for (directory, _) in grammars {
    println!("cargo::rerun-if-changed={directory}");
  }

  for (directory, library) in grammars {
    let directory = Path::new(directory);
    build
      .clone()
      .files([directory.join("parser.c"), directory.join("scanner.c")])
      .compile(library);
  }
}
