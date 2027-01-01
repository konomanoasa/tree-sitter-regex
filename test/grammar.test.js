import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cmake_regex,
  cpp_regex,
  el_regex,
  go_regex,
  lua_pattern,
  pcre2,
  py_regex,
  rs_regex,
} from "@konomanoasa/tree-sitter-regex";
import Parser from "tree-sitter";
import { pcre2NameDigits, pcre2NameStart } from "../unicode/characters.js";
import data from "../unicode/properties.json" with { type: "json" };
import { characterClass } from "../unicode/ranges.js";
import { checkLeaves } from "./support/cst.js";
import {
  applyEdits,
  createParser,
  goGrammar,
  parse,
  pcre2Grammar,
  pyRegexGrammar,
} from "./support/parser.js";

test("cmake_regex: chained ranges share endpoints and preserve the operator fields", () => {
  const parser = createParser(cmake_regex);
  const root = parser.parse("[a-c-e]+").rootNode;
  assert.equal(root.hasError, false);
  const [repeated] = root.descendantsOfType("repetition");
  assert.equal(repeated.childForFieldName("quantifier")?.text, "+");
  const operand = repeated.childForFieldName("operand");
  assert.ok(operand);
  assert.equal(operand.childForFieldName("opening")?.text, "[");
  assert.equal(operand.childForFieldName("closing")?.text, "]");
  const range = operand.firstNamedChild;
  assert.ok(range);
  assert.equal(range.type, "class_range");
  assert.deepEqual(
    range.children.map((node, i) => [range.fieldNameForChild(i), node.text]),
    [
      ["start", "a"],
      ["operator", "-"],
      ["end", "c"],
      ["operator", "-"],
      ["end", "e"],
    ],
  );
});

test("lua_pattern: a repetition suffix belongs only to a single character class", () => {
  const parser = createParser(lua_pattern);
  for (const suffix of ["*", "+", "-", "?"]) {
    for (const operand of ["a", ".", "%s", "%+", "[^%d]"]) {
      const root = parser.parse(operand + suffix + suffix).rootNode;
      assert.equal(root.hasError, false, root.text);
      const [repeated, literal] = root.namedChildren;
      assert.equal(repeated.childForFieldName("operand")?.text, operand);
      assert.equal(repeated.childForFieldName("quantifier")?.text, suffix);
      assert.equal(
        literal.childForFieldName("operand")?.firstChild?.type,
        "literal_character",
      );
      assert.equal(literal.text, suffix);
    }
    for (const item of ["(a)", "()", "%1", "%b()", "%f[%a]"]) {
      const root = parser.parse(item + suffix).rootNode;
      assert.equal(root.hasError, false, root.text);
      assert.deepEqual(
        root.namedChildren.map((child) => child.text),
        [item, suffix],
      );
      assert.equal(
        root.lastChild?.childForFieldName("operand")?.firstChild?.type,
        "literal_character",
      );
    }
  }
});

test("lua_pattern: lowercase classes and their complements keep the same role inside sets", () => {
  const parser = createParser(lua_pattern);
  for (const letter of "acdglpsuwxzACDGLPSUWXZ") {
    const atom = `%${letter}`;
    const root = parser.parse(`${atom}[${atom}]`).rootNode;
    assert.equal(root.hasError, false, root.text);
    assert.deepEqual(
      root.descendantsOfType("predefined_class").map((node) => node.text),
      [atom, atom],
    );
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

test("cpp_regex: each raw newline and escaped newline stays in one operand", () => {
  const parser = createParser(cpp_regex);
  for (const newline of ["\r\n", "\r", "\n"]) {
    const escaped = `\\${newline}`;
    const source = `${newline}+[${escaped}-${newline}]`;
    const root = parser.parse(source).rootNode;
    checkLeaves(root, [newline, "+", "[", escaped, "-", newline, "]"]);
    const [term] = root.descendantsOfType("term");
    assert.equal(term.childForFieldName("operand")?.text, newline);
    const [range] = root.descendantsOfType("nonempty_class_ranges");
    assert.equal(range.childForFieldName("start")?.text, escaped);
    assert.equal(range.childForFieldName("end")?.text, newline);
  }
});

test("el_regex: group fields use offsets in the decoded regexp body", () => {
  const parser = createParser(el_regex);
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

test("el_regex: only question marks after the first repetition symbol are modifiers", () => {
  const parser = createParser(el_regex);
  const root = parser.parse("a??+*?").rootNode;
  assert.equal(root.hasError, false);
  const [quantifier, ...others] = root.descendantsOfType("quantifier");
  assert.equal(others.length, 0);
  assert.deepEqual(
    quantifier.children.map((node, i) => [
      quantifier.fieldNameForChild(i),
      node.text,
    ]),
    [
      ["operator", "?"],
      ["modifier", "?"],
      ["operator", "+"],
      ["operator", "*"],
      ["modifier", "?"],
    ],
  );
});

test("pcre2: a bracketed word boundary has one pair of delimiter fields", () => {
  const parser = createParser(pcre2);
  const root = parser.parse("[[:<:]]").rootNode;
  assert.equal(root.hasError, false);
  const [boundary] = root.descendantsOfType("word_boundary_assertion");
  assert.deepEqual(
    boundary.children.map((node, i) => [
      boundary.fieldNameForChild(i),
      node.text,
    ]),
    [
      ["opening", "["],
      [undefined, "["],
      [undefined, ":"],
      [undefined, "<"],
      [undefined, ":"],
      [undefined, "]"],
      ["closing", "]"],
    ],
  );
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

test("go_regex: raw carriage returns keep their positions without becoming operands", () => {
  const parser = createParser(go_regex);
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
  const parser = createParser(go_regex);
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
  const parser = createParser(rs_regex);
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

for (const [name, language] of Object.entries({ py_regex, rs_regex })) {
  test(`${name}: CRLF is one operand and one class endpoint at its original byte range`, () => {
    const parser = createParser(language);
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
    const parser = createParser(language);
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false);
    const texts = (type) => root.descendantsOfType(type).map((n) => n.text);
    assert.deepEqual(texts("verbose_comment"), comments);
    assert.deepEqual(texts("verbose_whitespace"), whitespace);
    assert.deepEqual(texts("literal_character"), literals);
  });
}

test("pcre2: separates a reference sign from the decimal digits", () => {
  const parser = createParser(pcre2);
  for (const parts of [
    ["\\g", "{", "-", "12", "}"],
    ["\\g", "<", "+", "12", ">"],
    ["(", "?", "-", "12", ")"],
  ])
    checkLeaves(parser.parse(parts.join("")).rootNode, parts);
});

test("go_regex: completing a group, escape or class restores the fresh CST", () => {
  for (const [source, insert, expectedSource] of [
    ["(?P<n>a", ")", "(?P<n>a)"],
    ["\\x4", "1", "\\x41"],
    ["[\\d-a", "]", "[\\d-a]"],
    ["[[:word:]", "]", "[[:word:]]"],
    ["\\p{Greek", "}", "\\p{Greek}"],
  ]) {
    const edit = { byte: Buffer.byteLength(source), deleteBytes: 0, insert };
    assert.equal(parse(goGrammar, source).status, 1, source);
    assert.equal(applyEdits(source, [edit]).toString(), expectedSource);
    const fresh = parse(goGrammar, expectedSource);
    assert.equal(fresh.status, 0, expectedSource);
    assert.deepEqual(parse(goGrammar, source, [edit]), fresh);
  }
});

test(`${pyRegexGrammar.name}: a deleted scoped closer can be restored`, () => {
  const source = "(?-x:a)";
  const deletion = { byte: 6, deleteBytes: 1, insert: "" };
  const restoration = { byte: 6, deleteBytes: 0, insert: ")" };
  assert.equal(parse(pyRegexGrammar, source, [deletion]).status, 1);
  assert.deepEqual(
    parse(pyRegexGrammar, source, [deletion, restoration]),
    parse(pyRegexGrammar, source),
  );
});

const pyRegexNumericEscapeEditCases = [
  {
    name: "repairing an out-of-range octal escape preserves the following alternative",
    source: String.raw`\400|z`,
    edited: String.raw`\377|z`,
    edit: { byte: 1, deleteBytes: 3, insert: "377" },
    reverse: { byte: 1, deleteBytes: 3, insert: "400" },
  },
  {
    name: "repairing an out-of-range class octal escape preserves the class",
    source: String.raw`[\777]`,
    edited: String.raw`[\377]`,
    edit: { byte: 2, deleteBytes: 1, insert: "3" },
    reverse: { byte: 2, deleteBytes: 1, insert: "7" },
  },
  {
    name: "removing a third octal digit restores a numeric backreference",
    source: String.raw`\400`,
    edited: String.raw`\40`,
    edit: { byte: 3, deleteBytes: 1, insert: "" },
    reverse: { byte: 3, deleteBytes: 0, insert: "0" },
  },
  {
    name: "removing a third octal digit restores a class octal escape",
    source: String.raw`[\400]`,
    edited: String.raw`[\40]`,
    edit: { byte: 4, deleteBytes: 1, insert: "" },
    reverse: { byte: 4, deleteBytes: 0, insert: "0" },
  },
  {
    name: "repairing a Unicode escape restores the maximum code point",
    source: String.raw`\U00110000|z`,
    edited: String.raw`\U0010FFFF|z`,
    edit: { byte: 2, deleteBytes: 8, insert: "0010FFFF" },
    reverse: { byte: 2, deleteBytes: 8, insert: "00110000" },
  },
  {
    name: "repairing a class Unicode escape restores the maximum code point",
    source: String.raw`[\U00110000]`,
    edited: String.raw`[\U0010FFFF]`,
    edit: { byte: 3, deleteBytes: 8, insert: "0010FFFF" },
    reverse: { byte: 3, deleteBytes: 8, insert: "00110000" },
  },
];
for (const {
  name,
  source,
  edited,
  edit,
  reverse,
} of pyRegexNumericEscapeEditCases) {
  test(`${pyRegexGrammar.name}: incremental ${name}`, () => {
    assert.equal(applyEdits(source, [edit]).toString(), edited);
    assert.equal(applyEdits(edited, [reverse]).toString(), source);
    assert.equal(parse(pyRegexGrammar, source).status, 1);
    const expected = parse(pyRegexGrammar, edited);
    assert.equal(expected.status, 0);
    assert.equal(parse(pyRegexGrammar, edited, [reverse]).status, 1);
    assert.deepEqual(parse(pyRegexGrammar, source, [edit]), expected);
    assert.deepEqual(parse(pyRegexGrammar, edited, [reverse, edit]), expected);
  });
}

test("pcre2: repaired name and decimal tokens match fresh parses", () => {
  for (const { source, edit, expectedSource } of [
    {
      source: String.raw`\k<>`,
      edit: { byte: 3, deleteBytes: 0, insert: "name" },
      expectedSource: String.raw`\k<name>`,
    },
    {
      source: "(?<>a)",
      edit: { byte: 3, deleteBytes: 0, insert: "é" },
      expectedSource: "(?<é>a)",
    },
    {
      source: "(*LIMIT_MATCH=)",
      edit: { byte: 14, deleteBytes: 0, insert: "001" },
      expectedSource: "(*LIMIT_MATCH=001)",
    },
    {
      source: "(?(VERSION=)a)",
      edit: { byte: 11, deleteBytes: 0, insert: "1001" },
      expectedSource: "(?(VERSION=1001)a)",
    },
    {
      source: "(?(VERSION=10.)a)",
      edit: { byte: 14, deleteBytes: 0, insert: "01001" },
      expectedSource: "(?(VERSION=10.01001)a)",
    },
  ]) {
    assert.equal(parse(pcre2Grammar, source).status, 1, source);
    assert.equal(applyEdits(source, [edit]).toString(), expectedSource);
    const expected = parse(pcre2Grammar, expectedSource);
    assert.equal(expected.status, 0, expectedSource);
    assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
  }
});

test("pcre2: repairs preserve lexical context and scope state", () => {
  for (const { source, edit, expectedSource } of [
    {
      source: String.raw`\N{U+}`,
      edit: { byte: 5, deleteBytes: 0, insert: "\t" },
      expectedSource: "\\N{U+\t}",
    },
    {
      source: String.raw`[\g-\j]`,
      edit: { byte: 5, deleteBytes: 1, insert: "k" },
      expectedSource: String.raw`[\g-\k]`,
    },
    {
      source: "abc(de))xyz",
      edit: { byte: 7, deleteBytes: 1, insert: "" },
      expectedSource: "abc(de)xyz",
    },
    {
      source: "(a**){tail",
      edit: { byte: 3, deleteBytes: 1, insert: "" },
      expectedSource: "(a*){tail",
    },
    {
      source: "(?x)(a**) #tail\nb",
      edit: { byte: 7, deleteBytes: 1, insert: "" },
      expectedSource: "(?x)(a*) #tail\nb",
    },
    {
      source: "(a**)b",
      edit: { byte: 3, deleteBytes: 1, insert: "" },
      expectedSource: "(a*)b",
    },
    {
      source: "(a{2}*)b",
      edit: { byte: 5, deleteBytes: 1, insert: "" },
      expectedSource: "(a{2})b",
    },
    {
      source: "(?:^*)b",
      edit: { byte: 4, deleteBytes: 1, insert: "" },
      expectedSource: "(?:^)b",
    },
    {
      source: "(?:(?#x)*)b",
      edit: { byte: 8, deleteBytes: 1, insert: "" },
      expectedSource: "(?:(?#x))b",
    },
    {
      source: String.raw`(\x{41}\j)b`,
      edit: { byte: 8, deleteBytes: 1, insert: "n" },
      expectedSource: String.raw`(\x{41}\n)b`,
    },
    {
      source: String.raw`(?|(a{2}*)|(b))\2`,
      edit: { byte: 8, deleteBytes: 1, insert: "" },
      expectedSource: String.raw`(?|(a{2})|(b))\2`,
    },
    {
      source: "(?x:a**) b",
      edit: { byte: 6, deleteBytes: 1, insert: "" },
      expectedSource: "(?x:a*) b",
    },
    {
      source: "(?n:a**)(b)",
      edit: { byte: 6, deleteBytes: 1, insert: "" },
      expectedSource: "(?n:a*)(b)",
    },
    {
      source: String.raw`(?|(a)**|(b))\2`,
      edit: { byte: 7, deleteBytes: 1, insert: "" },
      expectedSource: String.raw`(?|(a)*|(b))\2`,
    },
    {
      source: String.raw`(a\j)b`,
      edit: { byte: 3, deleteBytes: 1, insert: "n" },
      expectedSource: String.raw`(a\n)b`,
    },
    {
      source: String.raw`(a\xG)b`,
      edit: { byte: 4, deleteBytes: 1, insert: "41" },
      expectedSource: String.raw`(a\x41)b`,
    },
    {
      source: String.raw`([a-\d)|x])b`,
      edit: { byte: 3, deleteBytes: 1, insert: "" },
      expectedSource: String.raw`([a\d)|x])b`,
    },
    {
      source: String.raw`(a**\Q)|b\E)c`,
      edit: { byte: 3, deleteBytes: 1, insert: "" },
      expectedSource: String.raw`(a*\Q)|b\E)c`,
    },
    {
      source: String.raw`(a\k<)|b>)c`,
      edit: { byte: 5, deleteBytes: 2, insert: "" },
      expectedSource: String.raw`(a\k<b>)c`,
    },
    {
      source: String.raw`(a\g{)|b})c`,
      edit: { byte: 5, deleteBytes: 2, insert: "" },
      expectedSource: String.raw`(a\g{b})c`,
    },
  ]) {
    assert.equal(parse(pcre2Grammar, source).status, 1, source);
    assert.equal(applyEdits(source, [edit]).toString(), expectedSource);
    const expected = parse(pcre2Grammar, expectedSource);
    assert.equal(expected.status, 0, expectedSource);
    assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
  }
});

test("pcre2: completed nested group headers preserve fields after closing repairs", () => {
  const repairedGroupDepths = [1, 4, 20];
  for (const opening of [
    "(?:",
    "(?<name>",
    "(?P<name>",
    "(?'name'",
    "(?|",
    "(?>",
    "(*atomic:",
    "(?nxx:",
    "(?=",
    "(?<=",
    "(*napla:",
    "(*sr:",
    "(*asr:",
    "(*scs:(1)",
    "(?(1)",
    "(?(DEFINE)",
    "(?(?=a)",
    "(?(?#c)(?=a)",
  ]) {
    for (const depth of repairedGroupDepths) {
      const source = `z${opening.repeat(depth)}a`;
      const closing = ")".repeat(depth);
      const expectedSource = `${source}${closing}b`;
      const edit = {
        byte: source.length,
        deleteBytes: 0,
        insert: `${closing}b`,
      };
      assert.equal(parse(pcre2Grammar, source).status, 1, source);
      assert.equal(applyEdits(source, [edit]).toString(), expectedSource);
      const expected = parse(pcre2Grammar, expectedSource);
      assert.equal(expected.status, 0, expectedSource);
      assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
    }
  }
});

test("PCRE2: Unicode 17 group names distinguish initial letters and subsequent digits", () => {
  assert.equal(data.languages.pcre2.version, "17.0.0");
  const start = characterClass(pcre2NameStart);
  const digits = characterClass(pcre2NameDigits);
  const name = new RegExp(`^${start}(?:${start}|${digits})*$`, "u");
  for (const { text, valid } of [
    { text: "_", valid: true },
    { text: "名٢", valid: true },
    { text: "٢名", valid: false },
    { text: "\u{10400}", valid: true },
    { text: "\u{3d000}", valid: false },
  ])
    assert.equal(name.test(text), valid, text);
});

const { ID_Start, ID_Continue } = data.languages.js_regex.properties;
const start = new RegExp(`^${characterClass(ID_Start)}$`, "u");

const continuation = new RegExp(`^${characterClass(ID_Continue)}$`, "u");

test("regex: Unicode 18 identifiers distinguish letters, marks, digits, and gaps", () => {
  const cases = [
    { codePoint: 0x0558, expectedStart: true, expectedContinue: true },
    { codePoint: 0x05c8, expectedStart: false, expectedContinue: true },
    { codePoint: 0x10940, expectedStart: true, expectedContinue: true },
    { codePoint: 0x10959, expectedStart: true, expectedContinue: true },
    { codePoint: 0x1095a, expectedStart: false, expectedContinue: false },
    { codePoint: 0x11db0, expectedStart: true, expectedContinue: true },
    { codePoint: 0x11dd8, expectedStart: true, expectedContinue: true },
    { codePoint: 0x11dd9, expectedStart: true, expectedContinue: true },
    { codePoint: 0x11ddb, expectedStart: true, expectedContinue: true },
    { codePoint: 0x11ddc, expectedStart: false, expectedContinue: false },
    { codePoint: 0x11de0, expectedStart: false, expectedContinue: true },
    { codePoint: 0x11de9, expectedStart: false, expectedContinue: true },
    { codePoint: 0x11dea, expectedStart: false, expectedContinue: false },
    { codePoint: 0x16ea0, expectedStart: true, expectedContinue: true },
    { codePoint: 0x16ed3, expectedStart: true, expectedContinue: true },
    { codePoint: 0x16ed4, expectedStart: false, expectedContinue: false },
    { codePoint: 0x1e6c0, expectedStart: true, expectedContinue: true },
    { codePoint: 0x1e6e3, expectedStart: false, expectedContinue: true },
    { codePoint: 0x1e6f6, expectedStart: false, expectedContinue: false },
    { codePoint: 0x323b0, expectedStart: true, expectedContinue: true },
    { codePoint: 0x33479, expectedStart: true, expectedContinue: true },
    { codePoint: 0x3347a, expectedStart: false, expectedContinue: false },
    { codePoint: 0x3d000, expectedStart: true, expectedContinue: true },
    { codePoint: 0x3fc3f, expectedStart: true, expectedContinue: true },
    { codePoint: 0x3fc40, expectedStart: false, expectedContinue: false },
  ];
  for (const { codePoint, expectedStart, expectedContinue } of cases) {
    const character = String.fromCodePoint(codePoint);
    const label = `U+${codePoint.toString(16).toUpperCase()}`;
    assert.equal(start.test(character), expectedStart, `${label} ID_Start`);
    assert.equal(
      continuation.test(character),
      expectedContinue,
      `${label} ID_Continue`,
    );
  }
});

test("regex: Unicode properties preserve the distinction from ECMAScript identifier additions", () => {
  const cases = [
    { character: "A", expectedStart: true, expectedContinue: true },
    { character: "z", expectedStart: true, expectedContinue: true },
    { character: "0", expectedStart: false, expectedContinue: true },
    { character: "$", expectedStart: false, expectedContinue: false },
    { character: "_", expectedStart: false, expectedContinue: true },
    { character: "\u0301", expectedStart: false, expectedContinue: true },
    { character: "\u200c", expectedStart: false, expectedContinue: true },
    { character: "\u200d", expectedStart: false, expectedContinue: true },
    { character: "\u0000", expectedStart: false, expectedContinue: false },
    { character: "\ud800", expectedStart: false, expectedContinue: false },
    { character: "\udfff", expectedStart: false, expectedContinue: false },
    { character: "\u{10ffff}", expectedStart: false, expectedContinue: false },
  ];
  for (const { character, expectedStart, expectedContinue } of cases) {
    assert.equal(
      start.test(character),
      expectedStart,
      JSON.stringify(character),
    );
    assert.equal(
      continuation.test(character),
      expectedContinue,
      JSON.stringify(character),
    );
  }
});

test("regex: generated classes contain the published Unicode 18 identifier totals", () => {
  let starts = 0;
  let continuations = 0;
  for (let codePoint = 0; codePoint <= 0x10ffff; codePoint += 1) {
    const character = String.fromCodePoint(codePoint);
    if (start.test(character)) starts += 1;
    if (continuation.test(character)) continuations += 1;
  }
  assert.equal(starts, 158_739);
  assert.equal(continuations, 162_100);
});
