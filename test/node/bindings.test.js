import assert from "node:assert/strict";
import { test } from "node:test";
import {
  go_regex,
  js_regex,
  pcre2,
  posix_bre,
  posix_ere,
  py_regex,
  rs_regex,
  swift_regex,
} from "@konomanoasa/tree-sitter-regex";
import Parser from "tree-sitter";

const cases = [
  {
    name: "go_regex",
    language: go_regex,
    source: String.raw`(?P<name>\Q.\E+)`,
    rootType: "pattern",
  },
  {
    name: "js_regex",
    language: js_regex,
    source: String.raw`(?<name>a+)\k<name>`,
    rootType: "pattern",
  },
  {
    name: "pcre2",
    language: pcre2,
    source: String.raw`(?<name>a+)\k<name>`,
    rootType: "pattern",
  },
  {
    name: "posix_bre",
    language: posix_bre,
    source: String.raw`\(a\)\1`,
    rootType: "basic_reg_exp",
  },
  {
    name: "posix_ere",
    language: posix_ere,
    source: "(a|b)+",
    rootType: "extended_reg_exp",
  },
  {
    name: "py_regex",
    language: py_regex,
    source: "(?P<name>a+)(?P=name)",
    rootType: "pattern",
  },
  {
    name: "rs_regex",
    language: rs_regex,
    source: "(?x:[a-z&&[^b]]+)",
    rootType: "pattern",
  },
  {
    name: "swift_regex",
    language: swift_regex,
    source: String.raw`(?<n>\u{65 301}+)\k<n>`,
    rootType: "pattern",
  },
];

for (const { name, language, source, rootType } of cases) {
  test(`Node.js ${name} parses its syntax and exposes node metadata and highlights`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    assert.equal(parser.getLanguage(), language);
    const root = parser.parse(source).rootNode;
    assert.equal(root.type, rootType);
    assert.equal(root.hasError, false);
    assert.equal(root.text, source);
    assert.ok(
      language.nodeTypeInfo.some(
        (node) => node.type === rootType && node.named,
      ),
    );
    const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
    const sample = parser.parse("a");
    assert.deepEqual(
      query
        .captures(sample.rootNode)
        .filter(({ name }) => name === "string.regexp")
        .map(({ name, node }) => [name, node.text]),
      [["string.regexp", "a"]],
    );
  });
}
