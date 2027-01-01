# tree-sitter-regex

[![CI](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml/badge.svg)](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml)
[![crates.io](https://img.shields.io/crates/v/konomanoasa-tree-sitter-regex?color=ea7233)](https://crates.io/crates/konomanoasa-tree-sitter-regex)
[![npm](https://img.shields.io/npm/v/@konomanoasa/tree-sitter-regex?color=ea7233)](https://www.npmjs.com/package/@konomanoasa/tree-sitter-regex)
[![pkg.go.dev](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fpkg.go.dev%2Fv1%2Fmodule%2Fgithub.com%2Fkonomanoasa%2Ftree-sitter-regex&query=%24.version&label=pkg.go.dev&color=ea7233)](https://pkg.go.dev/github.com/konomanoasa/tree-sitter-regex/bindings/go)
[![PyPI](https://img.shields.io/pypi/v/konomanoasa-tree-sitter-regex?color=ea7233)](https://pypi.org/project/konomanoasa-tree-sitter-regex/)
[![Swift Package Index](https://img.shields.io/github/v/tag/konomanoasa/tree-sitter-regex?sort=semver&label=swift%20package%20index&color=ea7233)](https://swiftpackageindex.com/konomanoasa/tree-sitter-regex)
[![Wasm](https://img.shields.io/github/v/release/konomanoasa/tree-sitter-regex?label=wasm&color=ea7233)](https://github.com/konomanoasa/tree-sitter-regex/releases/latest)

[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammars for
regular expressions and Lua patterns.

These grammars were written from scratch.

## Installation

```sh
npm install @konomanoasa/tree-sitter-regex
```

## Grammars

| Grammar ID    | Dialect                 |
| ------------- | ----------------------- |
| `cmake_regex` | CMake regex             |
| `cpp_regex`   | C++ Modified ECMAScript |
| `el_regex`    | Emacs Lisp regexp       |
| `go_regex`    | Go `regexp` package     |
| `js_regex`    | JavaScript `RegExp`     |
| `lua_pattern` | Lua pattern             |
| `pcre2`       | PCRE2                   |
| `posix_ere`   | POSIX ERE               |
| `py_regex`    | Python `re` module      |
| `rs_regex`    | Rust `regex` crate      |

## Development

```sh
npm ci
npm test
```

## Specifications

- [C++17 working draft N4659](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2017/n4659.pdf)
- [CMake 4.5.2 Regex Specification](https://cmake.org/cmake/help/v4.5/manual/cmake-language.7.html#regex-specification)
- [ECMA-262, 3rd edition, regular expressions](https://ecma-international.org/wp-content/uploads/ECMA-262_3rd_edition_december_1999.pdf#page=141)
- [ECMA-262, 17th edition](https://262.ecma-international.org/17.0/)
- [GNU Emacs 31.1 regular expression syntax](https://www.gnu.org/software/emacs/manual/html_node/elisp/Syntax-of-Regexps.html)
- [Go 1.27.5 regular expression syntax](https://pkg.go.dev/regexp/syntax@go1.27.5)
- [Go 1.27 string literals](https://go.dev/ref/spec#String_literals)
- [Lua 5.5.1 patterns](https://www.lua.org/manual/5.5/manual.html#6.5.1)
- [PCRE2 10.50 manual](https://www.pcre.org/current/doc/html/)
- [POSIX.1-2024](https://pubs.opengroup.org/onlinepubs/9799919799.2024edition/mindex.html)
- [Python 3.15.3 regular expression syntax](https://docs.python.org/3.15/library/re.html#regular-expression-syntax)
- [Python 3.15.3 physical lines](https://docs.python.org/3.15/reference/lexical_analysis.html#physical-lines)
- [Rust regex 1.13.2 syntax](https://docs.rs/regex/1.13.2/regex/#syntax)
- [Rust CRLF normalization](https://doc.rust-lang.org/reference/input-format.html#crlf-normalization)

## Licenses

- [MIT](LICENSE)
- [Unicode License V3](LICENSE-UNICODE)
