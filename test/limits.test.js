import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { grammars } from "../scripts/tree-sitter.js";
import { sourceEndPoint } from "./support/cst.js";
import {
  cache,
  goGrammar,
  pcre2Grammar,
  pyRegexGrammar,
  runParserCommand,
} from "./support/parser.js";

const largeLiteralCharacters = 80_000;
const wideUnitCount = 16_000;
const spacedAtomCount = 40_000;
const incompleteCollatingSymbolCount = 80_000;
const nestedGroupDepth = 2_000;
const immediateParserTimeoutMicros = 1;

const summaryTimeoutMicros = 10_000_000;

function parseSummary(grammar, source, timeoutMicros = summaryTimeoutMicros) {
  const sourcePath = join(cache, "summary.txt");
  writeFileSync(sourcePath, source);
  const result = runParserCommand([
    "parse",
    "--scope",
    grammar.scope,
    "--encoding",
    "utf8",
    "--quiet",
    "--json-summary",
    "--timeout",
    String(timeoutMicros),
    sourcePath,
  ]);
  const start = result.stdout.indexOf("{\n");
  assert.notEqual(start, -1, "parser produced no summary");
  const { parse_summaries: summaries } = JSON.parse(result.stdout.slice(start));
  assert.equal(summaries?.length, 1, "parser produced no complete root");
  const summary = summaries[0];
  assert.equal(
    `${summary.end.row}:${summary.end.column}`,
    sourceEndPoint(source),
    "root must reach the source end",
  );
  assert.equal(
    summary.bytes,
    Buffer.byteLength(source),
    "parser omitted source bytes",
  );
  return summary;
}

for (const grammar of grammars) {
  const prefix = grammar.name === "el_regex" ? "\\" : "";
  const opening = `${prefix}(`;
  const closing = `${prefix})`;
  const [wideName, wideUnit] =
    grammar.name === "lua_pattern"
      ? ["many frontier patterns", "%f[ab]"]
      : ["wide alternatives", `a${prefix}|`];
  const wide = wideUnit.repeat(wideUnitCount);
  test(`${grammar.name}: large expressions and nested groups parse through EOF`, () => {
    for (const [name, source] of [
      ["long literal", "x".repeat(largeLiteralCharacters)],
      [wideName, `${wide}a`],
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
    const literal = "x".repeat(largeLiteralCharacters);
    const sources = [`${opening}${literal}`];
    if (grammar.name === "lua_pattern")
      sources.push(`%f[${literal}`, `${literal}%b(`);
    if (grammar.name === "posix_ere" || grammar.name === "cpp_regex")
      sources.push("[[.".repeat(incompleteCollatingSymbolCount));
    for (const source of sources) {
      assert.equal(parseSummary(grammar, source).successful, false);
    }
  });

  test(`${grammar.name}: a parser timeout cannot pass as complete recovery`, () => {
    assert.throws(() =>
      parseSummary(grammar, wide, immediateParserTimeoutMicros),
    );
  });
}

const unfinishedEscapeTimeoutMicros = 100_000;

const cmakeGrammar = grammars.find(({ name }) => name === "cmake_regex");

test("cmake_regex: a long chain of ranges requires a final class bracket", () => {
  const chain = `[a${"-a".repeat(wideUnitCount)}`;
  assert.equal(parseSummary(cmakeGrammar, `${chain}]`).successful, true);
  assert.equal(parseSummary(cmakeGrammar, chain).successful, false);
});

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

const rustGrammar = grammars.find(({ name }) => name === "rs_regex");
const nestedClassDepth = 1024;
const brokenCountRepetitions = 20_000;
const brokenCountTimeoutMicros = 2_000_000;
const commentLineCount = 40_000;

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

test("rs_regex: comment lines after an unfinished count reach EOF", () => {
  const source = `(?x)-{a{1,${"#c\n".repeat(commentLineCount)}`;
  assert.equal(parseSummary(rustGrammar, source).successful, false);
});

test(`${pyRegexGrammar.name}: unfinished groups and escapes finish within the parser timeout`, () => {
  for (const source of ["(?-x:", "(?-x:a", "(?-x:\0", "\\", "a\\"]) {
    parseSummary(pyRegexGrammar, source, unfinishedEscapeTimeoutMicros);
  }
});

const verboseErrorCount = 100_000;

test(`${pyRegexGrammar.name}: errors in unfinished verbose groups reach EOF`, () => {
  const source = "a(?x:a\\400".repeat(verboseErrorCount);
  assert.equal(parseSummary(pyRegexGrammar, source).successful, false);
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

test("pcre2: only scopes requiring saved state reach the serialization limit", () => {
  const serializationBufferBytes = 1_024;
  const headerBytes = 11;
  const scopeBytes = serializationBufferBytes - headerBytes;
  const smallBranchResetBytes = 3;
  const repeatedFlagDepth = 2_000;
  const repeated = `${"(?n:".repeat(repeatedFlagDepth)}a${")".repeat(repeatedFlagDepth)}`;
  assert.equal(parseSummary(pcre2Grammar, repeated).successful, true);
  for (const { name, opening, capacity } of [
    {
      name: "alternating flags",
      opening: (i) => (i % 2 ? "(?-n:" : "(?n:"),
      capacity: scopeBytes,
    },
    {
      name: "branch reset",
      opening: () => "(?|",
      capacity: Math.floor(scopeBytes / smallBranchResetBytes),
    },
  ]) {
    for (const depth of [capacity - 1, capacity, capacity + 1]) {
      const groups = Array.from({ length: depth }, (_, i) => opening(i));
      const source = `${groups.join("")}a${")".repeat(depth)}`;
      assert.equal(
        parseSummary(pcre2Grammar, source).successful,
        depth <= capacity,
        `${name} depth ${depth}`,
      );
    }
  }
});
