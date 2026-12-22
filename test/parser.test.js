import assert from "node:assert/strict";
import { test } from "node:test";
import { grammars } from "../scripts/tree-sitter.js";
import {
  applyEdits,
  guaranteedPcre2ScopeDepth,
  parse,
  parseSummary,
  pyRegexGrammar,
} from "./support/parser.js";

const unfinishedEscapeTimeoutMicros = 100_000;

const goGrammar = grammars.find(({ name }) => name === "go_regex");
const longGoSegment = 80_000;

test("go_regex: long class prefixes, quoted metacharacters and ignored CRs reach EOF", () => {
  for (const source of [
    `[${"[:".repeat(longGoSegment)}a]`,
    `[${"a-z".repeat(longGoSegment)}]`,
    `\\Q${"(".repeat(longGoSegment)}`,
    `\\x4${"\r".repeat(longGoSegment)}1`,
  ]) {
    assert.equal(
      parseSummary(goGrammar, source).successful,
      true,
      source.slice(0, 8),
    );
  }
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

const swiftGrammar = grammars.find(({ name }) => name === "swift_regex");

test("swift_regex: only a capture declaration makes a later bare condition a reference", () => {
  for (const prefix of [
    "\\k<x>",
    "(?&x)",
    "(?(<x>))",
    "(*x)",
    "(*foo[x])",
    "\\Q(?<x>a)\\E",
    "(?x)# (?<x>a)\n",
    "(?<-x>a)",
  ]) {
    const result = parse(swiftGrammar, `${prefix}(?(x)b)`);
    assert.equal(result.status, 0, prefix);
    assert.match(result.rows.join("\n"), /condition: capturing_group/, prefix);
  }
  for (const prefix of ["(?<x>a)", "(?P<x>a)", "(?'x'a)", "(?n:(?<x>a))"]) {
    const result = parse(swiftGrammar, `${prefix}(?(x)b)`);
    assert.equal(result.status, 0, prefix);
    assert.match(
      result.rows.join("\n"),
      /condition: reference_condition/,
      prefix,
    );
  }
});

test("swift_regex: exhausted name storage only affects unresolved bare names", () => {
  const largeName = "x".repeat(2049);
  const prefix = `(?<n>a)(?<${largeName}>b)`;
  const known = parse(
    swiftGrammar,
    `${prefix}(?(n)c)(?(<x>)d)(?(R1)e)(?(?:f)g)`,
  );
  assert.equal(known.status, 0);
  assert.deepEqual(
    known.rows.flatMap((row) => row.match(/condition: (\w+)/)?.slice(1) ?? []),
    [
      "reference_condition",
      "reference_condition",
      "recursion_condition",
      "non_capturing_group",
    ],
  );
  for (const candidate of ["x", largeName])
    assert.equal(parse(swiftGrammar, `${prefix}(?(${candidate})c)`).status, 1);
});

test("swift_regex: scope restoration, quotes and class ranges reach EOF on long inputs", () => {
  const depth = 2000;
  const quotedRepeats = 20_000;
  const commentSpaces = 80_000;
  const rangeCount = 20_000;
  const combiningMarkCount = 80_000;
  for (const source of [
    `${"(?nx:(?-nx:".repeat(depth)}a${"))".repeat(depth)}`,
    `\\Q${"[:+#".repeat(quotedRepeats)}`,
    `\n#${" ".repeat(commentSpaces)}\r\na`,
    `[${"a-z".repeat(rangeCount)}]`,
    `${"[".repeat(depth)}a${"]".repeat(depth)}`,
    `e${"\u0301".repeat(combiningMarkCount)}+`,
  ]) {
    assert.equal(
      parseSummary(swiftGrammar, source).successful,
      true,
      source.slice(0, 12),
    );
  }
});

test("swift_regex: recovery and subsequent repair match a fresh tree at each step", () => {
  for (const [source, insert] of [
    ["(?<n>\\d+", ")"],
    ["(?x:[a-z&&[^a]", "])"],
    ["\\u{41 42", "}"],
    ["\\k<word", ">"],
    ["(?#hello", ")"],
    ["(?i", ":x)"],
    ["[\\Q]", "\\E]"],
  ]) {
    const byte = Buffer.byteLength(source);
    const fix = { byte, deleteBytes: 0, insert };
    const undo = { byte, deleteBytes: insert.length, insert: "" };
    const broken = parse(swiftGrammar, source);
    const fixed = parse(swiftGrammar, source + insert);
    assert.equal(broken.status, 1, source);
    assert.equal(fixed.status, 0, source);
    assert.deepEqual(parse(swiftGrammar, source, [fix]), fixed, source);
    assert.deepEqual(parse(swiftGrammar, source, [fix, undo]), broken, source);
  }
});

const rustGrammar = grammars.find(({ name }) => name === "rs_regex");
const nestedClassDepth = 1024;
const brokenCountRepetitions = 20_000;
const brokenCountTimeoutMicros = 2_000_000;

test("rs_regex: nested classes reach EOF and a missing closing bracket recovers", () => {
  const nested = `${"[".repeat(nestedClassDepth)}a${"]".repeat(nestedClassDepth)}`;
  assert.equal(parseSummary(rustGrammar, nested).successful, true);
  assert.equal(
    parseSummary(rustGrammar, nested.slice(0, -1)).successful,
    false,
  );
});

test("rs_regex: repeated broken counts recover within the parser timeout", () => {
  const source = "a{1,bc".repeat(brokenCountRepetitions);
  assert.equal(
    parseSummary(rustGrammar, source, brokenCountTimeoutMicros).successful,
    false,
  );
});

const pcre2Grammar = grammars.find(({ name }) => name === "pcre2");

test("PCRE2 repaired name and decimal tokens match fresh parses", () => {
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

test("PCRE2 repairs preserve lexical context and scope state", () => {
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
      source: String.raw`(a\xG\Q)|b\E)c`,
      edit: { byte: 4, deleteBytes: 1, insert: "41" },
      expectedSource: String.raw`(a\x41\Q)|b\E)c`,
    },
    {
      source: String.raw`([a\xG)|x])b`,
      edit: { byte: 5, deleteBytes: 1, insert: "41" },
      expectedSource: String.raw`([a\x41)|x])b`,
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
      source: "(a**(?#|)b)c",
      edit: { byte: 3, deleteBytes: 1, insert: "" },
      expectedSource: "(a*(?#|)b)c",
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

const repairedGroupDepths = [1, 4, 20];

test("PCRE2 completed nested group headers preserve fields after closing repairs", () => {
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

test(`${pyRegexGrammar.name}: unfinished groups and escapes finish within the parser timeout`, () => {
  for (const source of ["(?-x:", "(?-x:a", "(?-x:\0", "\\", "a\\"]) {
    parseSummary(pyRegexGrammar, source, unfinishedEscapeTimeoutMicros);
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

const exhaustedPcre2ScopeDepth = 1_014;
const guaranteedBranchResetDepth = 112;
const exhaustedBranchResetDepth = 114;

test("PCRE2 serialization bounds use standard recovery without truncating scope state", () => {
  for (const { opening, count, successful } of [
    { opening: "(?:", count: guaranteedPcre2ScopeDepth, successful: true },
    { opening: "(?:", count: exhaustedPcre2ScopeDepth, successful: false },
    { opening: "(?|", count: guaranteedBranchResetDepth, successful: true },
    { opening: "(?|", count: exhaustedBranchResetDepth, successful: false },
  ]) {
    const source = `${opening.repeat(count)}a${")".repeat(count)}`;
    assert.equal(
      parseSummary(pcre2Grammar, source).successful,
      successful,
      `${opening}: ${count}`,
    );
  }
});

const pyRegexVerboseScopeDepth = 2_048;

test(`${pyRegexGrammar.name}: scoped flags support ${pyRegexVerboseScopeDepth} nested alternating verbose modes`, () => {
  const headers = Array.from(
    { length: pyRegexVerboseScopeDepth },
    (_, index) => (index % 2 === 0 ? "(?x:" : "(?-x:"),
  ).join("");
  const source = `${headers}a b${") ".repeat(pyRegexVerboseScopeDepth)}`;
  assert.equal(parseSummary(pyRegexGrammar, source).successful, true);
});
