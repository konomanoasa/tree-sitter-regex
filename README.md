# tree-sitter-regex

[![CI](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml/badge.svg)](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml)
[![crates.io](https://img.shields.io/crates/v/konomanoasa-tree-sitter-regex?color=ea7233)](https://crates.io/crates/konomanoasa-tree-sitter-regex)
[![npm](https://img.shields.io/npm/v/@konomanoasa/tree-sitter-regex?color=ea7233)](https://www.npmjs.com/package/@konomanoasa/tree-sitter-regex)
[![pkg.go.dev](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fpkg.go.dev%2Fv1%2Fmodule%2Fgithub.com%2Fkonomanoasa%2Ftree-sitter-regex&query=%24.version&label=pkg.go.dev&color=ea7233)](https://pkg.go.dev/github.com/konomanoasa/tree-sitter-regex/bindings/go)
[![PyPI](https://img.shields.io/pypi/v/konomanoasa-tree-sitter-regex?color=ea7233)](https://pypi.org/project/konomanoasa-tree-sitter-regex/)
[![Swift Package Index](https://img.shields.io/github/v/tag/konomanoasa/tree-sitter-regex?sort=semver&label=swift%20package%20index&color=ea7233)](https://swiftpackageindex.com/konomanoasa/tree-sitter-regex)

[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammars for
regular expressions.

## Installation

```sh
npm install @konomanoasa/tree-sitter-regex
```

## Grammars

| Grammar ID  | Dialect             |
| ----------- | ------------------- |
| `el_regex`  | Emacs Lisp regexp   |
| `go_regex`  | Go `regexp` package |
| `js_regex`  | JavaScript `RegExp` |
| `pcre2`     | PCRE2               |
| `posix_ere` | POSIX ERE           |
| `py_regex`  | Python `re` module  |
| `rs_regex`  | Rust `regex` crate  |

## Development

```sh
npm ci
npm test
```

## Specifications

- [ECMAScript 2026 regular expression patterns](https://tc39.es/ecma262/2026/multipage/text-processing.html#sec-patterns)
- [ECMAScript 2026 Annex B regular expression patterns](https://tc39.es/ecma262/2026/multipage/additional-ecmascript-features-for-web-browsers.html#sec-regular-expressions-patterns)
- [GNU Emacs 31.1 regular expression syntax](https://www.gnu.org/software/emacs/manual/html_node/elisp/Syntax-of-Regexps.html)
- [Go 1.27.5 regular expression syntax](https://pkg.go.dev/regexp/syntax@go1.27.5)
- [Go 1.27 string literals](https://go.dev/ref/spec#String_literals)
- [PCRE2 10.50 pattern syntax](https://github.com/PCRE2Project/pcre2/blob/pcre2-10.50/doc/pcre2pattern.adoc)
- [PCRE2 10.50 API options](https://github.com/PCRE2Project/pcre2/blob/pcre2-10.50/doc/pcre2api.adoc)
- [POSIX.1-2024 regular expressions](https://pubs.opengroup.org/onlinepubs/9799919799.2024edition/basedefs/V1_chap09.html)
- [POSIX.1-2024 character class names](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap07.html#tag_07_03_01)
- [Python 3.15.3 regular expression syntax](https://docs.python.org/3.15/library/re.html#regular-expression-syntax)
- [Python 3.15.3 physical lines](https://docs.python.org/3.15/reference/lexical_analysis.html#physical-lines)
- [Rust regex 1.13.2 syntax](https://docs.rs/regex/1.13.2/regex/#syntax)
- [Rust CRLF normalization](https://doc.rust-lang.org/reference/input-format.html#crlf-normalization)

## Licenses

- [MIT](LICENSE)
- [Unicode License V3](LICENSE-UNICODE)
