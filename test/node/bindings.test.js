import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cmake_regex,
  cpp_regex,
  el_regex,
  go_regex,
  js_regex,
  lua_pattern,
  pcre2,
  posix_ere,
  py_regex,
  rs_regex,
} from "@konomanoasa/tree-sitter-regex";
import Parser from "tree-sitter";

const cases = [
  { name: "cmake_regex", language: cmake_regex },
  { name: "cpp_regex", language: cpp_regex },
  { name: "el_regex", language: el_regex },
  { name: "go_regex", language: go_regex },
  { name: "js_regex", language: js_regex },
  { name: "lua_pattern", language: lua_pattern },
  { name: "pcre2", language: pcre2 },
  { name: "posix_ere", language: posix_ere },
  { name: "py_regex", language: py_regex },
  { name: "rs_regex", language: rs_regex },
];

for (const { name, language } of cases) {
  test(`Node.js parses empty input and runs the bundled highlights query for ${name}`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    assert.equal(parser.getLanguage(), language);
    const root = parser.parse("").rootNode;
    assert.ok(root);
    assert.ok(language.nodeTypeInfo.length > 0);
    const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
    query.captures(root);
  });
}
