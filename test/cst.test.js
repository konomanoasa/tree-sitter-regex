import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  el_regex,
  go_regex,
  js_regex,
  pcre2,
  posix_ere,
  py_regex,
  rs_regex,
} from "@konomanoasa/tree-sitter-regex";
import Parser from "tree-sitter";
import { grammars, root } from "../scripts/tree-sitter.js";
import { parseCst, selectNodes } from "./support/cst.js";
import { parse, parseSummary, pyRegexGrammar } from "./support/parser.js";

const largeLiteralCharacters = 80_000;
const wideAlternativeCount = 16_000;
const spacedAtomCount = 40_000;
const incompleteCollatingSymbolCount = 80_000;
const nestedGroupDepth = 2_000;
const immediateParserTimeoutMicros = 1;

function checkLeaves(root, expected) {
  assert.equal(root.hasError, false, root.text);
  const leaves = [];
  function visit(node) {
    if (node.childCount === 0)
      leaves.push([node.startIndex, node.endIndex, node.text]);
    else node.children.forEach(visit);
  }
  visit(root);
  let end = root.startIndex;
  assert.deepEqual(
    leaves,
    expected.map((part) => {
      const start = end;
      end += part.length;
      return [start, end, part];
    }),
    root.text,
  );
}

test("decoding failures trigger recovery in atoms, classes and delimited text", () => {
  const parser = new Parser();
  const languages = {
    el_regex,
    go_regex,
    js_regex,
    pcre2,
    posix_ere,
    py_regex,
    rs_regex,
  };
  const payloads = {
    el_regex: [
      ["\\s", ""],
      ["\\C", ""],
      ["\\", ""],
    ],
    go_regex: [["\\p{A", "}"]],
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

test("regular expression atoms remain whole across a UTF-16 buffer boundary", () => {
  const parser = new Parser();
  for (const language of [
    el_regex,
    js_regex,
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
  el_regex: { language: el_regex, sources: ["\\(😀", "\\(?😀:a\\)"] },
  js_regex: { language: js_regex, sources: ["(?😀", "(?<\\😀x>a)"] },
  pcre2: { language: pcre2, sources: ["\\p𝒜", "(?(?#c)\\E𝒜(?=a)a|b)"] },
  posix_ere: { language: posix_ere, sources: ["[[:😀(", "[[:a:😀]]"] },
  py_regex: {
    language: py_regex,
    sources: ["(?😀", "\\N😀{B}", "[\\d-😀a]", "(?\\😀"],
  },
  rs_regex: { language: rs_regex, sources: ["(?<😀", "(?<a😀", "\\😀"] },
})) {
  test(`${name}: splitting a surrogate pair preserves the entire recovery tree`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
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

test("extended syntax keeps the line marker separate from a continuous comment body", () => {
  const parser = new Parser();
  for (const language of [pcre2, py_regex, rs_regex]) {
    parser.setLanguage(language);
    for (const tail of [["#"], ["#", "abc"], ["#", " 😀文字"], ["#", "😀a"]]) {
      const parts = ["(", "?", "x", ")", "a", ...tail];
      const source = parts.join("");
      checkLeaves(
        parser.parse(source, null, { bufferSize: 8 }).rootNode,
        parts,
      );
    }
  }
});

test("el_regex: group fields use offsets in the decoded regexp body", () => {
  const parser = new Parser();
  parser.setLanguage(el_regex);
  const root = parser.parse("\\(a\\)").rootNode;
  assert.equal(root.hasError, false);
  const [group] = root.descendantsOfType("capturing_group");
  assert.deepEqual([group.startIndex, group.endIndex], [0, 5]);
  assert.deepEqual(
    group.children.map((node, i) => [
      group.fieldNameForChild(i),
      node.text,
      node.startIndex,
      node.endIndex,
    ]),
    [
      ["opening", "\\(", 0, 2],
      ["body", "a", 2, 3],
      ["closing", "\\)", 3, 5],
    ],
  );
});

test("go_regex: UTF-16 buffer boundaries preserve each code point in atoms, classes and quotes", () => {
  const parser = new Parser();
  parser.setLanguage(go_regex);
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

test("unknown class names exclude negation and retain their source spelling", () => {
  const parser = new Parser();
  for (const { language, source, type, names } of [
    {
      language: go_regex,
      source: "[[:^A\r2:][:unknown:]]",
      type: "ascii_class",
      names: ["A\r2", "unknown"],
    },
    {
      language: pcre2,
      source: "[[:^^abc:][:unknown:]]",
      type: "posix_character_class",
      names: ["^abc", "unknown"],
    },
    {
      language: pcre2,
      source: "[a[:<:]][[:>:]a][[:^<:]]",
      type: "posix_character_class",
      names: ["<", ">", "<"],
    },
  ]) {
    parser.setLanguage(language);
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.deepEqual(
      root
        .descendantsOfType(type)
        .map((node) => node.childForFieldName("name")?.text),
      names,
    );
  }
});

test("go_regex: a raw body retains its interior BOM and UTF-16 and UTF-8 positions", () => {
  const parser = new Parser();
  parser.setLanguage(go_regex);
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
  const parser = new Parser();
  parser.setLanguage(go_regex);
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

test("go_regex: raw carriage returns keep their positions without becoming operands", () => {
  const parser = new Parser();
  parser.setLanguage(go_regex);
  const empty = parser.parse("\r\r").rootNode;
  assert.equal(empty.hasError, false);
  assert.equal(empty.childForFieldName("body"), null);
  assert.equal(empty.text, "\r\r");
  assert.deepEqual(
    empty.namedChildren.map((node) => node.type),
    ["ignored_cr"],
  );
  const root = parser.parse("a\r+\r\n+\\\rd+").rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.descendantsOfType("repetition").map((node) => {
      const operand = node.childForFieldName("operand");
      assert.ok(operand);
      return [operand.type, operand.text, operand.startIndex, operand.endIndex];
    }),
    [
      ["literal_character", "a", 0, 1],
      ["literal_character", "\n", 4, 5],
      ["perl_class", "\\\rd", 6, 9],
    ],
  );
  assert.deepEqual(
    root.descendantsOfType("ignored_cr").map((node) => node.startIndex),
    [1, 3],
  );
});

test("go_regex: CRs inside names, flags, quotes and counts retain the original span", () => {
  const parser = new Parser();
  parser.setLanguage(go_regex);
  const source = "(?\rP<n\r1>(?i\rm)\\\rQ+\\\rE{1\r2}?)";
  const root = parser.parse(source).rootNode;
  assert.equal(root.hasError, false);
  const [group] = root.descendantsOfType("named_capturing_group");
  assert.equal(group.childForFieldName("name")?.text, "n\r1");
  assert.equal(group.children[1].text, "?\rP");
  const [flags] = root.descendantsOfType("flag_setting");
  assert.equal(flags.childForFieldName("enable")?.text, "i\rm");
  const [repetition] = root.descendantsOfType("repetition");
  assert.equal(repetition.childForFieldName("operand")?.text, "+");
  assert.equal(repetition.children[1].text, "\\\rE");
  const count = repetition.childForFieldName("quantifier");
  assert.ok(count);
  assert.equal(count.childForFieldName("count")?.text, "1\r2");
  assert.equal(count.childForFieldName("modifier")?.text, "?");
});

test("rs_regex: an unbraced property consumes one source character inside and outside classes", () => {
  const parser = new Parser();
  parser.setLanguage(rs_regex);
  for (const name of ["L", "1", "λ", "\u0345", "🍄", "#", " ", "\r\n", "\0"]) {
    const root = parser.parse(`\\p${name}x[\\P${name}]`).rootNode;
    assert.equal(root.hasError, false, JSON.stringify(name));
    assert.deepEqual(
      root
        .descendantsOfType("unicode_class")
        .map((node) => node.childForFieldName("name")?.text),
      [name, name],
    );
    assert.deepEqual(
      root.descendantsOfType("literal_character").map((node) => node.text),
      ["x"],
    );
  }
  for (const name of ["", "{", "\\"]) {
    assert.ok(
      parser.parse(`\\p${name}`).rootNode.hasError,
      JSON.stringify(name),
    );
    assert.ok(
      parser.parse(`[\\P${name}]`).rootNode.hasError,
      JSON.stringify(name),
    );
  }
});

test("rs_regex: only the UTF-8 body of a Rust raw string contributes source leaves", () => {
  const source = 'r#"é+"#';
  const parser = new Parser();
  parser.setLanguage(rs_regex);
  const root = parser.parse(source, undefined, {
    includedRanges: [
      {
        startIndex: 3,
        endIndex: 5,
        startPosition: { row: 0, column: 3 },
        endPosition: { row: 0, column: 5 },
      },
    ],
  }).rootNode;
  assert.equal(root.hasError, false);
  assert.equal(root.text, "é+");
  const bytes = (index) => Buffer.byteLength(source.slice(0, index));
  assert.deepEqual([bytes(root.startIndex), bytes(root.endIndex)], [3, 6]);
  const operand = root
    .descendantsOfType("repetition")[0]
    .childForFieldName("operand");
  assert.ok(operand);
  assert.equal(operand.text, "é");
  assert.deepEqual(
    [bytes(operand.startIndex), bytes(operand.endIndex)],
    [3, 5],
  );
});

for (const [name, language] of Object.entries({ py_regex, rs_regex })) {
  test(`${name}: CRLF is one operand and one class endpoint at its original byte range`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    const source = "é\r\n{2}[\\\r\n-\r\n]\\r\\n";
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false);
    const bytes = (index) => Buffer.byteLength(source.slice(0, index));
    const span = (node) => [
      node.type,
      node.text,
      bytes(node.startIndex),
      bytes(node.endIndex),
    ];
    const [repetition] = root.descendantsOfType("repetition");
    assert.deepEqual(span(repetition.childForFieldName("operand")), [
      "literal_character",
      "\r\n",
      2,
      4,
    ]);
    const [range] = root.descendantsOfType("class_range");
    assert.deepEqual(span(range.childForFieldName("start")), [
      "literal_escape",
      "\\\r\n",
      8,
      11,
    ]);
    assert.deepEqual(span(range.childForFieldName("end")), [
      "class_character",
      "\r\n",
      12,
      14,
    ]);
    assert.deepEqual(
      root.descendantsOfType("control_escape").map((n) => n.text),
      ["\\r", "\\n"],
    );
  });
}

for (const { name, language, source, comments, whitespace, literals } of [
  {
    name: "py_regex",
    language: py_regex,
    source: "(?x)#a\\\r\nb\r#c\r\nx",
    comments: ["#a\\\r\nb", "#c"],
    whitespace: ["\r", "\r\n"],
    literals: ["x"],
  },
  {
    name: "rs_regex",
    language: rs_regex,
    source: "(?x)#a\\\r\nb#c\r\nx",
    comments: ["#a\\", "#c"],
    whitespace: ["\r\n", "\r\n"],
    literals: ["b", "x"],
  },
]) {
  test(`${name}: verbose comments retain escaped text and leave the whole terminating newline to whitespace`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false);
    const texts = (type) => root.descendantsOfType(type).map((n) => n.text);
    assert.deepEqual(texts("verbose_comment"), comments);
    assert.deepEqual(texts("verbose_whitespace"), whitespace);
    assert.deepEqual(texts("literal_character"), literals);
  });
}

const cstSource = "é\n(a)";
const cstOutput = [
  "0:0 - 1:3   pattern",
  "0:0 - 1:3     body: alternation",
  "0:0 - 1:3       concatenation",
  "0:0 - 0:2         literal_character `é`",
  "0:2 - 1:0         literal_character",
  "0:2 - 0:3           `\\n`",
  "1:0 - 1:3         capturing_group",
  '1:0 - 1:1           "("',
  "1:1 - 1:2           body: alternation",
  "1:1 - 1:2             concatenation",
  "1:1 - 1:2               literal_character `a`",
  '1:2 - 1:3           ")"',
].join("\n");

test("regex: CST helpers retain field owners and UTF-8 byte columns across lines", () => {
  const result = parseCst(cstOutput, cstSource, "py_regex");
  assert.equal(result.status, 0);
  assert.equal(result.recovery, false);
  assert.equal(result.cst, cstOutput);
  assert.deepEqual(
    selectNodes({ rows: result.cst.split("\n") }, [
      "body: alternation",
      "literal_character `é`",
      "literal_character",
      "literal_character `a`",
      '")"',
    ]),
    [
      ["body: alternation", "0:0-1:3", "pattern"],
      ["literal_character `é`", "0:0-0:2", "concatenation"],
      ["literal_character", "0:2-1:0", "concatenation"],
      ["body: alternation", "1:1-1:2", "capturing_group"],
      ["literal_character `a`", "1:1-1:2", "concatenation"],
      ['")"', "1:2-1:3", "capturing_group"],
    ],
  );
});

test("regex: CST helpers reject truncated roots and misplaced root names", () => {
  assert.throws(
    () => parseCst("", cstSource, "py_regex"),
    /parser produced no CST root/,
  );
  assert.throws(
    () => parseCst(cstOutput, `${cstSource}a`, "py_regex"),
    /root must reach the edited source end/,
  );
  assert.throws(
    () =>
      parseCst(
        "0:0 - 0:1   wrong_root\n0:0 - 0:1     pattern",
        "a",
        "js_regex",
      ),
    assert.AssertionError,
  );
  assert.equal(
    parseCst("0:0 - 0:1   extended_reg_exp", "a", "posix_ere").status,
    0,
  );
  assert.throws(
    () => parseCst("0:0 - 0:1   pattern", "a", "posix_ere"),
    assert.AssertionError,
  );
});

test("regex: CST recovery includes missing nodes even when the CLI exits successfully", () => {
  for (const cst of [
    "0:0 - 0:1   •pattern",
    "0:0 - 0:1   pattern\n0:1 - 0:1     •MISSING",
    "0:0 - 0:1   pattern\n0:0 - 0:1     •ERROR",
  ]) {
    assert.deepEqual(parseCst(cst, "a", "js_regex"), {
      status: 1,
      cst,
      recovery: true,
    });
  }
  const cst = "0:0 - 0:1   ERROR";
  assert.deepEqual(parseCst(cst, "a", "js_regex", 1), {
    status: 1,
    cst,
    recovery: false,
  });
});

function parseCorpus(text) {
  const sections = text.split("==================\n");
  assert.equal(sections.shift(), "", "corpus must begin with a header");
  assert.equal(sections.length % 2, 0, "corpus headers must be paired");
  const cases = [];
  for (let index = 0; index < sections.length; index += 2) {
    const [name, ...attributes] = sections[index].trimEnd().split("\n");
    assert.ok(name, "corpus case must have a name");
    const languages = [];
    for (const attribute of attributes) {
      if (attribute === ":cst" || attribute === ":error") continue;
      const match = /^:language\(([a-z0-9_]+)\)$/.exec(attribute);
      assert.ok(match, `unsupported corpus attribute: ${attribute}`);
      assert.ok(!languages.includes(match[1]), `${name}: duplicate language`);
      languages.push(match[1]);
    }
    assert.ok(languages.length > 0, `${name}: missing language`);
    const body = sections[index + 1];
    const end = body.lastIndexOf("\n---\n");
    assert.notEqual(end, -1, `${name}: missing output separator`);
    const input = body.slice(0, end);
    const source = input.endsWith("\r") ? input.slice(0, -1) : input;
    cases.push({ name, languages, source });
  }
  return cases;
}

for (const file of readdirSync(join(root, "test", "corpus")).sort()) {
  if (!file.endsWith(".txt")) continue;
  const cases = parseCorpus(
    readFileSync(join(root, "test", "corpus", file), "utf8"),
  );
  for (const { name, languages, source } of cases) {
    for (const language of languages) {
      const grammar = grammars.find(({ name }) => name === language);
      assert.ok(grammar, `${file}: unknown language ${language}`);
      test(`${language}: corpus source bounds and fresh determinism: ${file}: ${name}`, () => {
        const first = parse(grammar, source);
        assert.deepEqual(parse(grammar, source), first);
      });
    }
  }
}

const pcre2Grammar = grammars.find(({ name }) => name === "pcre2");
const jsRegexGrammar = grammars.find(({ name }) => name === "js_regex");
const nodes = JSON.parse(
  readFileSync(
    join(root, jsRegexGrammar.path, "src", "node-types.json"),
    "utf8",
  ),
);
test(`js_regex: the root exposes an optional specification disjunction`, () => {
  assert.deepEqual(
    nodes.find(({ type }) => type === "pattern"),
    {
      type: "pattern",
      named: true,
      root: true,
      fields: {
        body: {
          multiple: false,
          required: false,
          types: [{ type: "disjunction", named: true }],
        },
      },
    },
  );
});
test(`js_regex: public escape and set nodes follow its mode`, () => {
  const names = new Set(
    nodes.filter(({ named }) => named).map(({ type }) => type),
  );
  assert.equal(names.has("legacy_octal_escape_sequence"), true);
  assert.equal(names.has("extended_atom"), true);
  assert.equal(names.has("invalid_braced_quantifier"), true);
  assert.equal(names.has("identifier_text"), true);
  assert.equal(names.has("unicode_property_value_expression"), false);
  assert.equal(names.has("code_point"), true);
  assert.equal(names.has("class_intersection"), false);
  assert.equal(names.has("class_subtraction"), false);
  assert.equal(names.has("class_string_disjunction"), false);
});

function readJson(path) {
  return JSON.parse(readFileSync(join(root, path), "utf8"));
}

function normalize(value) {
  if (Array.isArray(value)) {
    return value
      .map(normalize)
      .sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      );
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalize(child)]),
    );
  }
  return value;
}

function publicSchema(grammar) {
  const path = join(grammar.path, "src", "node-types.json");
  const nodeTypes = readJson(path);
  assert.ok(Array.isArray(nodeTypes), `${path} must be an array`);
  return normalize(
    nodeTypes.filter(
      ({ named, type }) =>
        named === true && typeof type === "string" && !type.startsWith("_"),
    ),
  );
}

test(`${pyRegexGrammar.name}: names, numbers, literals, and comment content are public terminal nodes`, () => {
  const types = [
    "comment_content",
    "decimal_digits",
    "group_id",
    "group_name",
    "literal_character",
  ];
  assert.deepEqual(
    publicSchema(pyRegexGrammar).filter(({ type }) => types.includes(type)),
    types.map((type) => ({ named: true, type })),
  );
});

for (const grammar of grammars) {
  const prefix = grammar.name === "el_regex" ? "\\" : "";
  const opening = `${prefix}(`;
  const closing = `${prefix})`;
  const wideAlternatives = `a${prefix}|`.repeat(wideAlternativeCount);
  test(`${grammar.name}: large expressions and nested groups parse through EOF`, () => {
    for (const [name, source] of [
      ["long literal", "x".repeat(largeLiteralCharacters)],
      ["wide alternatives", `${wideAlternatives}a`],
      [
        "deep groups",
        `${opening.repeat(nestedGroupDepth)}a${closing.repeat(nestedGroupDepth)}`,
      ],
      ["space-separated atoms", "a ".repeat(spacedAtomCount)],
    ]) {
      assert.equal(parseSummary(grammar, source).successful, true, name);
    }
  });

  test(`${grammar.name}: long unterminated constructs parse through EOF with native recovery`, () => {
    const sources = [`${opening}${"x".repeat(largeLiteralCharacters)}`];
    if (grammar.name === "posix_ere")
      sources.push("[[.".repeat(incompleteCollatingSymbolCount));
    for (const source of sources) {
      assert.equal(parseSummary(grammar, source).successful, false);
    }
  });

  test(`${grammar.name}: a parser timeout cannot pass as complete recovery`, () => {
    assert.throws(() =>
      parseSummary(grammar, wideAlternatives, immediateParserTimeoutMicros),
    );
  });
}

test("pcre2: separates a reference sign from the decimal digits", () => {
  const parser = new Parser();
  parser.setLanguage(pcre2);
  for (const parts of [
    ["\\g", "{", "-", "12", "}"],
    ["\\g", "<", "+", "12", ">"],
    ["(", "?", "-", "12", ")"],
  ])
    checkLeaves(parser.parse(parts.join("")).rootNode, parts);
});

test("pcre2: names and decimal numbers are public terminal nodes", () => {
  const types = ["condition_name", "decimal_digits", "group_name"];
  assert.deepEqual(
    publicSchema(pcre2Grammar).filter(({ type }) => types.includes(type)),
    types.map((type) => ({ named: true, type })),
  );
});

test("pcre2: a range keeps its initial FEFF and NUL while excluding surrounding text", () => {
  const source = "/\uFEFFa\0b/";
  const parser = new Parser();
  parser.setLanguage(pcre2);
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
