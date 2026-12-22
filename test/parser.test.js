import assert from "node:assert/strict";
import { test } from "node:test";
import { grammars } from "../scripts/tree-sitter.js";
import {
  applyEdits,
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

const pyRegexVerboseScopeDepth = 2_048;

test(`${pyRegexGrammar.name}: scoped flags support ${pyRegexVerboseScopeDepth} nested alternating verbose modes`, () => {
  const headers = Array.from(
    { length: pyRegexVerboseScopeDepth },
    (_, index) => (index % 2 === 0 ? "(?x:" : "(?-x:"),
  ).join("");
  const source = `${headers}a b${") ".repeat(pyRegexVerboseScopeDepth)}`;
  assert.equal(parseSummary(pyRegexGrammar, source).successful, true);
});
