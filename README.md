# tree-sitter-regex

[![CI](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml/badge.svg)](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml)
[![crates.io](https://img.shields.io/crates/v/konomanoasa-tree-sitter-regex)](https://crates.io/crates/konomanoasa-tree-sitter-regex)
[![npm](https://img.shields.io/npm/v/@konomanoasa/tree-sitter-regex)](https://www.npmjs.com/package/@konomanoasa/tree-sitter-regex)
[![PyPI](https://img.shields.io/pypi/v/konomanoasa-tree-sitter-regex)](https://pypi.org/project/konomanoasa-tree-sitter-regex/)

[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammars for
regular expressions.

## Installation

```sh
npm install @konomanoasa/tree-sitter-regex
```

## Grammars

| Grammar ID    | Dialect                                         |
| ------------- | ----------------------------------------------- |
| `go_regex`    | Go 1.27.5 `regexp` in raw string literals       |
| `js_regex`    | JavaScript `RegExp` (ECMAScript 2026)           |
| `pcre2`       | PCRE2 10.49                                     |
| `posix_bre`   | POSIX.1-2024 basic regular expressions (BRE)    |
| `posix_ere`   | POSIX.1-2024 extended regular expressions (ERE) |
| `py_regex`    | Python 3.15.3 `re` module                       |
| `rs_regex`    | Rust `regex` 1.13.2 crate                       |
| `swift_regex` | Swift 6.4.4 regular expression literals         |

For `swift_regex`, pass the body of `/.../` or `#/.../#` as a single included
range. Exclude the delimiters and all matching outer `#` characters. Keep
the source escapes, indentation and line breaks. The opening line break
enables extended syntax in multiline literals.

## Development

```sh
npm ci
npm test
```

## Specifications

- [ECMAScript 2026 regular expression patterns](https://tc39.es/ecma262/2026/multipage/text-processing.html#sec-patterns)
- [ECMAScript 2026 Annex B regular expression patterns](https://tc39.es/ecma262/2026/multipage/additional-ecmascript-features-for-web-browsers.html#sec-regular-expressions-patterns)
- [Go 1.27.5 regular expression syntax](https://pkg.go.dev/regexp/syntax@go1.27.5)
- [Go string literals](https://go.dev/ref/spec#String_literals)
- [PCRE2 10.49 pattern syntax](https://raw.githubusercontent.com/PCRE2Project/pcre2/pcre2-10.49/doc/pcre2pattern.3)
- [POSIX.1-2024 regular expressions](https://pubs.opengroup.org/onlinepubs/9799919799.2024edition/basedefs/V1_chap09.html)
- [POSIX.1-2024 character class names](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap07.html#tag_07_03_01)
- [Python 3.15 regular expression syntax](https://docs.python.org/3.15/library/re.html#regular-expression-syntax)
- [Python 3.15 physical lines](https://docs.python.org/3.15/reference/lexical_analysis.html#physical-lines)
- [Rust regex 1.13.2 syntax](https://docs.rs/regex/1.13.2/regex/#syntax)
- [Rust CRLF normalization](https://doc.rust-lang.org/reference/input-format.html#crlf-normalization)
- [Swift regex literals (SE-0354)](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0354-regex-literals.md)
- [Swift regex syntax and run-time construction (SE-0355)](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0355-regex-syntax-run-time-construction.md)
- [Swift Unicode for string processing (SE-0363)](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0363-unicode-for-string-processing.md)
- [Unicode 17.0.0 grapheme cluster boundaries](https://www.unicode.org/reports/tr29/tr29-47.html#Grapheme_Cluster_Boundaries)

## Licenses

- [MIT](LICENSE)
- [Unicode License V3](LICENSE-UNICODE) (Unicode data)
