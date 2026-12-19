# tree-sitter-regex

[![CI](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml/badge.svg)](https://github.com/konomanoasa/tree-sitter-regex/actions/workflows/ci.yaml)
[![crates.io](https://img.shields.io/crates/v/konomanoasa-tree-sitter-regex)](https://crates.io/crates/konomanoasa-tree-sitter-regex)
[![npm](https://img.shields.io/npm/v/@konomanoasa/tree-sitter-regex)](https://www.npmjs.com/package/@konomanoasa/tree-sitter-regex)
[![PyPI](https://img.shields.io/pypi/v/konomanoasa-tree-sitter-regex)](https://pypi.org/project/konomanoasa-tree-sitter-regex/)

[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammars for regular expression patterns in
JavaScript `RegExp` (ECMAScript 2026), PCRE2 10.49, POSIX.1-2024 BRE and ERE,
Python 3.15.3’s `re` module, and Rust’s `regex` 1.13.2 crate.

## Installation

```sh
npm install @konomanoasa/tree-sitter-regex
```

## Grammars

| Grammar ID  | Dialect             |
| ----------- | ------------------- |
| `js_regex`  | JavaScript `RegExp` |
| `pcre2`     | PCRE2               |
| `posix_bre` | POSIX BRE           |
| `posix_ere` | POSIX ERE           |
| `py_regex`  | Python `re` module  |
| `rs_regex`  | Rust `regex` crate  |

## Development

```sh
npm ci
npm test
```

## Specifications

- [ECMAScript 2026 Annex B regular expression patterns](https://tc39.es/ecma262/2026/multipage/additional-ecmascript-features-for-web-browsers.html#sec-regular-expressions-patterns)
- [ECMAScript 2026 regular expression patterns](https://tc39.es/ecma262/2026/multipage/text-processing.html#sec-patterns)
- [PCRE2 10.49 API options](https://raw.githubusercontent.com/PCRE2Project/pcre2/pcre2-10.49/doc/pcre2api.3)
- [PCRE2 10.49 pattern syntax](https://raw.githubusercontent.com/PCRE2Project/pcre2/pcre2-10.49/doc/pcre2pattern.3)
- [POSIX.1-2024 regular expressions](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap09.html)
- [Python 3.15 regular expression syntax](https://docs.python.org/3.15/library/re.html#regular-expression-syntax)
- [Python 3.15 string and bytes literals](https://docs.python.org/3.15/reference/lexical_analysis.html#string-and-bytes-literals)
- [Rust regex 1.13.2 syntax](https://docs.rs/regex/1.13.2/regex/#syntax)

## Licenses

- [MIT](LICENSE)
- [Unicode License V3](LICENSE-UNICODE) (Unicode data)
