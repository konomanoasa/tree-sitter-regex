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
import { grammars } from "../scripts/tree-sitter.js";
import { checkLeaves } from "./support/cst.js";
import { createParser, parse } from "./support/parser.js";

test("decoding failures trigger recovery in atoms, classes and delimited text", () => {
  const parser = new Parser();
  const languages = {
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
  };
  const payloads = {
    cmake_regex: [["\\", ""]],
    cpp_regex: [
      ["[[:a", ":]]"],
      ["\\", ""],
    ],
    el_regex: [
      ["\\s", ""],
      ["\\C", ""],
      ["\\", ""],
    ],
    go_regex: [["\\p{A", "}"]],
    lua_pattern: [
      ["%", ""],
      ["%b", "x"],
      ["%bx", ""],
      ["%f[", "]"],
    ],
    pcre2: [
      ["[[:a", ":]]"],
      ["(?#a", ")"],
      ["(*MARK:a", ")"],
      ['(?C"a', '")'],
      ["(?x)#", ""],
    ],
    py_regex: [
      ["(?P<a", ">x)"],
      ["(?#a", ")"],
      ["(?x)#", ""],
      ["\\N{X", "}"],
    ],
    rs_regex: [
      ["\\p{A", "}"],
      ["(?x)#", ""],
    ],
  };
  for (const grammar of grammars) {
    const { name } = grammar;
    parser.setLanguage(languages[name]);
    for (const [before, after] of [
      ["a", "b"],
      ["[", "]"],
      ...(payloads[name] ?? []),
    ]) {
      const bytes = Buffer.concat([
        Buffer.from(before),
        Buffer.from([0xff]),
        Buffer.from(after),
      ]);
      assert.equal(parse(grammar, bytes).status, 1, name + before);
      for (const unit of ["\uD800", "\uDC00"]) {
        assert.equal(
          parser.parse(`${before}${unit}${after}`).rootNode.hasError,
          true,
          name + before,
        );
      }
      assert.equal(
        parser.parse(`${before}\uFFFD${after}`).rootNode.hasError,
        false,
        name + before,
      );
      assert.equal(
        parser.parse(`${before}😀${after}`, null, {
          bufferSize: before.length + 2,
        }).rootNode.hasError,
        false,
        name + before,
      );
    }
  }
});

test("pattern characters remain whole across a UTF-16 buffer boundary", () => {
  const parser = new Parser();
  for (const language of [
    cmake_regex,
    cpp_regex,
    el_regex,
    js_regex,
    lua_pattern,
    pcre2,
    posix_ere,
    py_regex,
    rs_regex,
  ]) {
    parser.setLanguage(language);
    for (const parts of [
      ["😀"],
      ["a", "😀", "b"],
      ["[", "😀", "-", "😄", "]"],
    ]) {
      const source = parts.join("");
      checkLeaves(
        parser.parse(source, null, { bufferSize: source.indexOf("😀") + 2 })
          .rootNode,
        parts,
      );
    }
  }
});

function snapshot(node) {
  return {
    type: node.type,
    text: node.text,
    named: node.isNamed,
    extra: node.isExtra,
    missing: node.isMissing,
    start: [node.startIndex, node.startPosition],
    end: [node.endIndex, node.endPosition],
    children: node.children.map((child, index) => [
      node.fieldNameForChild(index),
      snapshot(child),
    ]),
  };
}

for (const [name, { language, sources }] of Object.entries({
  cmake_regex: { language: cmake_regex, sources: ["*😀", "(\\😀", "[a-😀"] },
  cpp_regex: { language: cpp_regex, sources: ["(?😀", "(?\\😀", "[[.😀"] },
  el_regex: { language: el_regex, sources: ["\\(😀", "\\(?😀:a\\)"] },
  js_regex: { language: js_regex, sources: ["(?😀", "(?<\\😀x>a)"] },
  lua_pattern: { language: lua_pattern, sources: ["%b😀", "%f[😀"] },
  pcre2: { language: pcre2, sources: ["\\p𝒜", "(?(?#c)\\E𝒜(?=a)a|b)"] },
  posix_ere: { language: posix_ere, sources: ["[[:😀(", "[[:a:😀]]"] },
  py_regex: {
    language: py_regex,
    sources: ["(?😀", "\\N😀{B}", "[\\d-😀a]", "(?\\😀"],
  },
  rs_regex: { language: rs_regex, sources: ["(?<😀", "(?<a😀", "\\😀"] },
})) {
  test(`${name}: splitting a surrogate pair preserves the entire recovery tree`, () => {
    const parser = createParser(language);
    for (const source of sources) {
      const expected = parser.parse(source).rootNode;
      assert.ok(expected.hasError, source);
      const cut = source.search(/[\ud800-\udbff]/) + 1;
      const split = parser.parse((index) =>
        index < cut ? source.slice(index, cut) : source.slice(index),
      ).rootNode;
      assert.deepEqual(snapshot(split), snapshot(expected), source);
      assert.equal(split.toString(), expected.toString(), source);
    }
  });
}

test("lua_pattern: escapes, balance arguments and repeated characters keep their source boundaries", () => {
  const parser = createParser(lua_pattern);
  for (const parts of [
    ["😀", "+", "%😀", "-", "%b", "😀", "é"],
    ["\0", "?", "%\0", "%b", "\0", "\0", "[", "\0", "]"],
    ["\r", "\n", "%\r", "\n", "%b", "\r", "\n"],
  ]) {
    const source = parts.join("");
    for (const bufferSize of [2, 3, source.length + 1]) {
      checkLeaves(parser.parse(source, null, { bufferSize }).rootNode, parts);
    }
  }
});

test("lua_pattern: a leading BOM is skipped only at source offset zero and the range end anchors the pattern", () => {
  const parser = createParser(lua_pattern);
  const root = parser.parse("\uFEFF^x$").rootNode;
  checkLeaves(root, ["^", "x", "$"]);
  assert.equal(root.startIndex, 1);
  assert.equal(root.firstChild?.type, "start_anchor");
  const body = parser.parse("'\uFEFF^x$'", undefined, {
    includedRanges: [
      {
        startIndex: 1,
        endIndex: 5,
        startPosition: { row: 0, column: 1 },
        endPosition: { row: 0, column: 5 },
      },
    ],
  }).rootNode;
  checkLeaves(body, ["\uFEFF", "^", "x", "$"]);
  assert.equal(body.descendantsOfType("start_anchor").length, 0);
  assert.equal(body.lastChild?.type, "end_anchor");
});

test("a UTF-16 buffer boundary preserves the whole capture name", () => {
  const parser = new Parser();
  for (const language of [js_regex, pcre2, rs_regex]) {
    parser.setLanguage(language);
    for (const name of ["𝒜", "a𝒜b"]) {
      const parts = ["(", "?", "<", name, ">", "x", ")"];
      const source = parts.join("");
      for (const bufferSize of [2, source.indexOf("𝒜") + 2]) {
        checkLeaves(parser.parse(source, null, { bufferSize }).rootNode, parts);
      }
    }
  }
});

test("go_regex: UTF-16 buffer boundaries preserve each code point in atoms, classes and quotes", () => {
  const parser = createParser(go_regex);
  const cluster = ["👩", "🏽", "\u200d", "💻"];
  for (const expected of [
    ["a", "😀", "+", "b"],
    ["[", "😀", "-", "😃", "]"],
    ["\\Q", "a", "😀", "b", "\\E"],
    ["a", ...cluster, "+", "b"],
    ["[", ...cluster, "]"],
    ["\\Q", ...cluster, "\\E"],
  ]) {
    const source = expected.join("");
    for (let i = 0; i < source.length; i++) {
      if (source.charCodeAt(i) < 0xd800 || source.charCodeAt(i) > 0xdbff)
        continue;
      const tree = parser.parse(source, null, { bufferSize: i + 2 });
      checkLeaves(tree.rootNode, expected);
    }
  }
});

test("go_regex: a raw body retains its interior BOM and UTF-16 and UTF-8 positions", () => {
  const parser = createParser(go_regex);
  const source = "x(`\uFEFFé😀\r+\\x4\r1`)";
  const root = parser.parse(source, undefined, {
    includedRanges: [
      {
        startIndex: 3,
        endIndex: 14,
        startPosition: { row: 0, column: 3 },
        endPosition: { row: 0, column: 14 },
      },
    ],
  }).rootNode;
  assert.equal(root.hasError, false);
  assert.equal(root.text, "\uFEFFé😀\r+\\x4\r1");
  const bytes = (i) => Buffer.byteLength(source.slice(0, i));
  assert.deepEqual(
    root
      .descendantsOfType(["literal_character", "ignored_cr", "hex_digits"])
      .map((n) => [
        n.type,
        n.text,
        n.startIndex,
        n.endIndex,
        bytes(n.startIndex),
        bytes(n.endIndex),
      ]),
    [
      ["literal_character", "\uFEFF", 3, 4, 3, 6],
      ["literal_character", "é", 4, 5, 6, 8],
      ["literal_character", "😀", 5, 7, 8, 12],
      ["ignored_cr", "\r", 7, 8, 12, 13],
      ["hex_digits", "4\r1", 11, 14, 16, 19],
    ],
  );
});

test("go_regex: a NUL after a backslash is distinct from a missing escape payload", () => {
  const parser = createParser(go_regex);
  const root = parser.parse("\\\0[\0]a").rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root
      .descendantsOfType([
        "literal_escape",
        "class_character",
        "literal_character",
      ])
      .map((n) => [n.type, n.text]),
    [
      ["literal_escape", "\\\0"],
      ["class_character", "\0"],
      ["literal_character", "a"],
    ],
  );
  assert.equal(parser.parse("\\").rootNode.hasError, true);
});

for (const { name, language, source, start, owner } of [
  {
    name: "cmake_regex",
    language: cmake_regex,
    source: "[[é+]]",
    start: 2,
    owner: "repetition",
  },
  {
    name: "cpp_regex",
    language: cpp_regex,
    source: 'R"tag(é+)tag"',
    start: 6,
    owner: "term",
  },
  {
    name: "rs_regex",
    language: rs_regex,
    source: 'r#"é+"#',
    start: 3,
    owner: "repetition",
  },
]) {
  test(`${name}: only the raw string body contributes source leaves`, () => {
    const parser = createParser(language);
    const root = parser.parse(source, undefined, {
      includedRanges: [
        {
          startIndex: start,
          endIndex: start + 2,
          startPosition: { row: 0, column: start },
          endPosition: { row: 0, column: start + 2 },
        },
      ],
    }).rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.text, "é+");
    const bytes = (index) => Buffer.byteLength(source.slice(0, index));
    assert.deepEqual(
      [bytes(root.startIndex), bytes(root.endIndex)],
      [start, start + 3],
    );
    const operand = root
      .descendantsOfType(owner)[0]
      .childForFieldName("operand");
    assert.ok(operand);
    assert.equal(operand.text, "é");
    assert.deepEqual(
      [bytes(operand.startIndex), bytes(operand.endIndex)],
      [start, start + 2],
    );
  });
}

test("pcre2: a range keeps its initial FEFF and NUL while excluding surrounding text", () => {
  const source = "/\uFEFFa\0b/";
  const parser = createParser(pcre2);
  const root = parser.parse(source, undefined, {
    includedRanges: [
      {
        startIndex: 1,
        endIndex: 5,
        startPosition: { row: 0, column: 1 },
        endPosition: { row: 0, column: 5 },
      },
    ],
  }).rootNode;
  assert.deepEqual([root.startIndex, root.endIndex], [1, 5]);
  checkLeaves(root, ["\uFEFF", "a", "\0", "b"]);
});
