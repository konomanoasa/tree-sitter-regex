import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  cmake_regex,
  cpp_regex,
  go_regex,
  js_regex,
  lua_pattern,
  pcre2,
  posix_ere,
  py_regex,
  rs_regex,
} from "@konomanoasa/tree-sitter-regex";
import { grammars } from "../scripts/tree-sitter.js";
import { hasRecovery, selectNodes } from "./support/cst.js";
import {
  applyEdits,
  cache,
  createParser,
  parse,
  parseFile,
  pyRegexGrammar,
  runParse,
} from "./support/parser.js";

const goGrammar = grammars.find(({ name }) => name === "go_regex");
const pcre2Grammar = grammars.find(({ name }) => name === "pcre2");
const posixEreGrammar = grammars.find(({ name }) => name === "posix_ere");

for (const { name, language, unit, leaf } of [
  { name: "cmake_regex", language: cmake_regex, unit: "(a)", leaf: "a" },
  { name: "cpp_regex", language: cpp_regex, unit: "(a)", leaf: "a" },
  { name: "go_regex", language: go_regex, unit: "a", leaf: "a" },
  { name: "go_regex", language: go_regex, unit: "a(?i)", leaf: "i" },
  { name: "js_regex", language: js_regex, unit: "(a)", leaf: "a" },
  { name: "lua_pattern", language: lua_pattern, unit: "(a)", leaf: "a" },
  { name: "pcre2", language: pcre2, unit: "a", leaf: "a" },
  { name: "pcre2", language: pcre2, unit: "(a)", leaf: "a" },
  { name: "pcre2", language: pcre2, unit: "a{2}", leaf: "2" },
  { name: "py_regex", language: py_regex, unit: "a", leaf: "a" },
  { name: "py_regex", language: py_regex, unit: "(a)", leaf: "a" },
]) {
  test(`${name}: replacing a letter in a run of ${unit} reuses the units on both sides`, () => {
    const parser = createParser(language);
    const source = unit.repeat(7);
    const at = 3 * unit.length + unit.indexOf("a");
    const edited = `${source.slice(0, at)}b${source.slice(at + 1)}`;
    const tree = parser.parse(source);
    tree.edit({
      startIndex: at,
      oldEndIndex: at + 1,
      newEndIndex: at + 1,
      startPosition: { row: 0, column: at },
      oldEndPosition: { row: 0, column: at + 1 },
      newEndPosition: { row: 0, column: at + 1 },
    });
    const root = parser.parse(edited, tree).rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.toString(), parser.parse(edited).rootNode.toString());
    for (const position of [0, 4, 5, 6]) {
      const index = position * unit.length + unit.indexOf(leaf);
      const node = root.descendantForIndex(index);
      assert.equal(node.text, leaf);
      assert.equal(node.id, tree.rootNode.descendantForIndex(index).id);
    }
  });
}

for (const { name, language, source, positions } of [
  {
    name: "go_regex",
    language: go_regex,
    source: "`` ``",
    positions: [1, 4, 1],
  },
  {
    name: "pcre2",
    language: pcre2,
    source: "// //",
    positions: [1, 4, 1],
  },
  {
    name: "rs_regex",
    language: rs_regex,
    source: 'r"" r#""#',
    positions: [2, 7, 2],
  },
]) {
  test(`${name}: moving an empty literal range places the fresh root at the new delimiter`, () => {
    const parser = createParser(language);
    for (const column of positions) {
      const position = { row: 0, column };
      const tree = parser.parse(source, undefined, {
        includedRanges: [
          {
            startIndex: column,
            endIndex: column,
            startPosition: position,
            endPosition: position,
          },
        ],
      });
      assert.equal(tree.rootNode.toString(), "(pattern)");
      assert.deepEqual(
        [tree.rootNode.startIndex, tree.rootNode.endIndex],
        [column, column],
      );
    }
  });
}

for (const { name, language, source, position } of [
  {
    name: "cpp_regex",
    language: cpp_regex,
    source: "[:[.-:]:.]]:",
    position: 9,
  },
  {
    name: "go_regex",
    language: go_regex,
    source: String.raw`((\p{)*)b}))`,
    position: 9,
  },
  {
    name: "pcre2",
    language: pcre2,
    source: '((?C")*)b"))',
    position: 9,
  },
  {
    name: "posix_ere",
    language: posix_ere,
    source: String.raw`)[[.\=]1.]]`,
    position: 9,
  },
  {
    name: "py_regex",
    language: py_regex,
    source: "((?P<)*)b>))",
    position: 9,
  },
  {
    name: "rs_regex",
    language: rs_regex,
    source: "x((?x)#)*f\n)",
    position: 10,
  },
]) {
  test(`${name}: removing a lone surrogate restores the text that holds a closing delimiter`, () => {
    const parser = createParser(language);
    const damaged = `${source.slice(0, position)}\uD800${source.slice(position)}`;
    const tree = parser.parse(damaged);
    assert.equal(tree.rootNode.hasError, true);
    tree.edit({
      startIndex: position,
      oldEndIndex: position + 1,
      newEndIndex: position,
      startPosition: { row: 0, column: position },
      oldEndPosition: { row: 0, column: position + 1 },
      newEndPosition: { row: 0, column: position },
    });
    const root = parser.parse(source, tree).rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.toString(), parser.parse(source).rootNode.toString());
  });
}

const rustGrammar = grammars.find(({ name }) => name === "rs_regex");
for (const grammar of [pyRegexGrammar, rustGrammar]) {
  test(`${grammar.name}: splitting and rejoining CRLF updates operands and verbose comments`, () => {
    for (const [prefix, suffix] of [
      ["A", "{2}B"],
      ["[\\", "-Z]"],
      ["(?x)#c\\", "B\nX"],
    ]) {
      const source = `${prefix}\r\n${suffix}`;
      const edited = `${prefix}\rX\n${suffix}`;
      const byte = prefix.length + 1;
      const split = { byte, deleteBytes: 0, insert: "X" };
      const join = { byte, deleteBytes: 1, insert: "" };
      const original = parse(grammar, source);
      const changed = parse(grammar, edited);
      assert.equal(original.status, 0);
      assert.equal(changed.status, 0);
      assert.deepEqual(parse(grammar, source, [split]), changed);
      assert.deepEqual(parse(grammar, source, [split, join]), original);
    }
  });
}

for (const [name, language] of Object.entries({
  cpp_regex,
  go_regex,
  pcre2,
  rs_regex,
})) {
  test(`${name}: fresh parsing after a prefix edit reclassifies a BOM at byte zero`, () => {
    const parser = createParser(language);
    for (const { before, edit, oldError, literals } of [
      {
        before: "|\uFEFFa",
        edit: { byte: 0, deleteBytes: 1, insert: "" },
        oldError: false,
        literals: [[1, 2, "a"]],
      },
      {
        before: "\uFEFF{1}",
        edit: { byte: 0, deleteBytes: 0, insert: "a" },
        oldError: true,
        literals: [
          [0, 1, "a"],
          [1, 2, "\uFEFF"],
        ],
      },
    ]) {
      assert.equal(parser.parse(before).rootNode.hasError, oldError);
      const source = applyEdits(before, [edit]).toString("utf8");
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false);
      assert.deepEqual(
        root
          .descendantsOfType(["literal_character", "source_character"])
          .map((n) => [n.startIndex, n.endIndex, n.text]),
        literals,
      );
    }
  });
}

for (const { name, source, edits, expected } of [
  {
    name: "layout splits and rejoins a fixed width hexadecimal argument without consuming the next atom",
    source: "(?x)\\u0041a",
    edits: [
      { byte: 8, deleteBytes: 0, insert: " " },
      { byte: 8, deleteBytes: 1, insert: "" },
    ],
    expected: [
      ["(?x)\\u00 41a", 0],
      ["(?x)\\u0041a", 0],
    ],
  },
  {
    name: "an unbraced property resizes with its name and recovers at EOF",
    source: "\\pλ",
    edits: [
      { byte: 2, deleteBytes: 2, insert: "1" },
      { byte: 2, deleteBytes: 1, insert: "🍄" },
      { byte: 2, deleteBytes: 4, insert: "" },
      { byte: 2, deleteBytes: 0, insert: "λ" },
    ],
    expected: [
      ["\\p1", 0],
      ["\\p🍄", 0],
      ["\\p", 1],
      ["\\pλ", 0],
    ],
  },
  {
    name: "adding inequality moves the property separator past an earlier colon and undo restores it",
    source: String.raw`\p{a:b=c}`,
    edits: [
      { byte: 6, deleteBytes: 0, insert: "!" },
      { byte: 6, deleteBytes: 1, insert: "" },
    ],
    expected: [
      [String.raw`\p{a:b!=c}`, 0],
      [String.raw`\p{a:b=c}`, 0],
    ],
  },
  {
    name: "inserting a space splits a lazy quantifier and undo rejoins it",
    source: "(?x)a+?",
    edits: [
      { byte: 6, deleteBytes: 0, insert: " " },
      { byte: 6, deleteBytes: 1, insert: "" },
    ],
    expected: [
      ["(?x)a+ ?", 0],
      ["(?x)a+?", 0],
    ],
  },
  {
    name: "spacing a class difference turns its hyphens into a range and undo restores it",
    source: "(?x)[a--b]",
    edits: [
      { byte: 7, deleteBytes: 0, insert: " " },
      { byte: 7, deleteBytes: 1, insert: "" },
    ],
    expected: [
      ["(?x)[a- -b]", 0],
      ["(?x)[a--b]", 0],
    ],
  },
  {
    name: "a hyphen inserted after a comment makes the hyphen before it a range start",
    source: "(?x)[[b]-#c\n0]",
    edits: [
      { byte: 12, deleteBytes: 0, insert: "-" },
      { byte: 12, deleteBytes: 1, insert: "" },
    ],
    expected: [
      ["(?x)[[b]-#c\n-0]", 0],
      ["(?x)[[b]-#c\n0]", 0],
    ],
  },
  {
    name: "a question mark inserted after a comment makes the count before it lazy",
    source: "(?x)za{2}#c\nb",
    edits: [
      { byte: 12, deleteBytes: 0, insert: "?" },
      { byte: 12, deleteBytes: 1, insert: "" },
    ],
    expected: [
      ["(?x)za{2}#c\n?b", 0],
      ["(?x)za{2}#c\nb", 0],
    ],
  },
  {
    name: "changing x reclassifies class and group layout through undo",
    source: "(?i:[a b]) c",
    edits: [
      { byte: 2, deleteBytes: 1, insert: "x" },
      { byte: 2, deleteBytes: 1, insert: "i" },
    ],
    expected: [
      ["(?x:[a b]) c", 0],
      ["(?i:[a b]) c", 0],
    ],
  },
  {
    name: "deleting bytes across two characters extends the preceding verbose whitespace",
    source: "(?x)\t\u180e\u1680a",
    edits: [{ byte: 6, deleteBytes: 3, insert: "" }],
    expected: [["(?x)\t\u1680a", 0]],
  },
  {
    name: "deleting bytes across two characters extends the preceding group name",
    source: "(?<a\u00b4\u00b2>b)",
    edits: [{ byte: 5, deleteBytes: 2, insert: "" }],
    expected: [["(?<a\u00b2>b)", 0]],
  },
  {
    name: "deleting bytes across two characters extends the preceding interval whitespace",
    source: "a{ \u0084\u00851}",
    edits: [{ byte: 4, deleteBytes: 2, insert: "" }],
    expected: [["a{ \u00851}", 0]],
  },
  {
    name: "deleting bytes across two characters extends the preceding property text",
    source: "\\p{a\u0085\u0084L}",
    edits: [{ byte: 5, deleteBytes: 2, insert: "" }],
    expected: [["\\p{a\u0084L}", 0]],
  },
  {
    name: "deleting bytes across two characters extends the preceding property whitespace",
    source: "\\p{ \u0084\u0085L}",
    edits: [{ byte: 5, deleteBytes: 2, insert: "" }],
    expected: [["\\p{ \u0085L}", 0]],
  },
  {
    name: "repairing a nested class restores set precedence",
    source: "[ab&&[^c]]",
    edits: [
      { byte: 8, deleteBytes: 1, insert: "" },
      { byte: 8, deleteBytes: 0, insert: "]" },
    ],
    expected: [
      ["[ab&&[^c]", 1],
      ["[ab&&[^c]]", 0],
    ],
  },
]) {
  test(`rs_regex: ${name}`, () => {
    for (const [step, [edited, status]] of expected.entries()) {
      const result = parse(rustGrammar, source, edits.slice(0, step + 1));
      const fresh = parse(rustGrammar, edited);
      assert.equal(fresh.status, status);
      assert.equal(result.status, status);
      if (status === 0) assert.deepEqual(result, fresh);
    }
  });
}

const fuzzSeed = 1n;
const historiesPerSource = 2;
const editsPerHistory = 4;
const maximumDeletionBytes = 2;
const undoChanceDenominator = 3;
const randomStateBits = 64;
const randomOutputShift = 32n;
const randomMultiplier = 6364136223846793005n;
const randomIncrement = 1n;

for (const grammar of [goGrammar, posixEreGrammar, pyRegexGrammar]) {
  test(`${grammar.name}: long concatenations preserve CST through UTF-8 edits and undo`, () => {
    const repetitions = 256;
    for (const unit of ["a", "a[bc]*d"]) {
      const source = unit.repeat(repetitions);
      const original = parse(grammar, source);
      assert.equal(original.status, 0);
      for (const index of [0, repetitions / 2, repetitions - 1]) {
        const byte = index * unit.length;
        const edited = `${source.slice(0, byte)}é${source.slice(byte + 1)}`;
        const forward = { byte, deleteBytes: 1, insert: "é" };
        const reverse = { byte, deleteBytes: 2, insert: "a" };
        const expected = parse(grammar, edited);
        assert.equal(expected.status, 0);
        assert.deepEqual(parse(grammar, source, [forward]), expected);
        assert.deepEqual(parse(grammar, source, [forward, reverse]), original);
      }
    }
  });
}

test("js_regex: replacing every fragment at every position preserves incremental CST", () => {
  const language = "js_regex";
  const fragments = ["a", "b", "(c)", "[d-f]", String.raw`\d`, "x?"];
  const parts = ["a", "b", "(c)"];
  const beforePath = join(cache, "generated-before.txt");
  const afterPath = join(cache, "generated-after.txt");
  writeFileSync(beforePath, parts.join(""));
  const edits = [];
  for (const insert of fragments) {
    for (let index = 0; index < parts.length; index++) {
      edits.push({
        byte: Buffer.byteLength(parts.slice(0, index).join("")),
        deleteBytes: Buffer.byteLength(parts[index]),
        insert,
      });
      parts[index] = insert;
      writeFileSync(afterPath, parts.join(""));
      const fresh = parseFile(afterPath, language);
      assert.equal(fresh.status, 0);
      assert.deepEqual(
        parseFile(beforePath, language, edits),
        fresh,
        `${JSON.stringify(insert)} at position ${index}`,
      );
    }
  }
});

function createEditHistoryGenerator() {
  let seed = fuzzSeed;
  function next(maximum) {
    seed = BigInt.asUintN(
      randomStateBits,
      seed * randomMultiplier + randomIncrement,
    );
    return Number(seed >> randomOutputShift) % maximum;
  }
  return function* (sources, insertions) {
    const historyCount = sources.length * historiesPerSource;
    for (let iteration = 0; iteration < historyCount; iteration++) {
      const initial = sources[iteration % sources.length];
      let source = Buffer.from(initial);
      const edits = [];
      let undo;
      for (let step = 0; step < editsPerHistory; step++) {
        let edit;
        if (undo !== undefined && next(undoChanceDenominator) === 0) {
          edit = undo;
        } else {
          const position = next(source.length + 1);
          const insert = next(2) === 0 || position === source.length;
          edit = insert
            ? {
                byte: position,
                deleteBytes: 0,
                insert: insertions[next(insertions.length)],
              }
            : {
                byte: position,
                deleteBytes: Math.min(
                  next(maximumDeletionBytes) + 1,
                  source.length - position,
                ),
                insert: "",
              };
        }
        undo = {
          byte: edit.byte,
          deleteBytes: Buffer.byteLength(edit.insert),
          insert: source
            .subarray(edit.byte, edit.byte + edit.deleteBytes)
            .toString(),
        };
        edits.push(edit);
        source = applyEdits(source, [edit]);
        yield {
          initial,
          source,
          edits: [...edits],
          context: `seed ${fuzzSeed}, iteration ${iteration}, source ${JSON.stringify(initial)}, edits ${JSON.stringify(edits)}`,
        };
      }
    }
  };
}

const reproducedSources = {
  cmake_regex: ["^(a|b)+$", "[^]-a-c-]", "\\d[\\d]", "a**", "[x", "a\\"],
  cpp_regex: [
    "(?=a)(a|b)\\1",
    "[[:digit:][.a.]-z]",
    "\\0\r\n+",
    "[[=a=",
    "\\q",
  ],
  el_regex: ["\\(?2:^a\\|b$\\)\\2", "[[:word:]😀-😁]", "\\(?:", "a\\{,"],
  go_regex: [
    "(?P<n>\\Q.\\E+)",
    "[[:alpha]]\\Q[x]",
    "(a|\\\rd)+",
    "a\r\n+",
    "(a",
    "a**",
  ],
  js_regex: [
    String.raw`(?<x>a)\k<x>[b-d]{2,}`,
    String.raw`\1`,
    String.raw`\u{41}|(a`,
    "[a-",
    "a**",
  ],
  lua_pattern: ["^%f[%a](%a+)%1$", "%b()()[a-z]-", "%f[", "%b("],
  pcre2: [
    String.raw`(?xx)(?<x>a)\k<x>[a b]`,
    String.raw`(?|(a)|(b))\11`,
    String.raw`\Q(a)\E+`,
    "(*CR)(?x)#comment\na\rb",
    "(?<x>",
  ],
  posix_ere: ["[[:alpha:]]a*", "[[.ch", "[a-]x", "a\\"],
  py_regex: [
    "(?x)(?P<n>a)(?P=n) #c\nb",
    "(?(1)a|b",
    String.raw`\N{NAME`,
    "a{ 2}|*b",
  ],
  rs_regex: [String.raw`(?x:[a-z&&\pL]) c`, "ab|c+", "(?<n>a{2}", "[a~~"],
};

for (const grammar of grammars) {
  test(`${grammar.name}: parsing after other sources reproduces every CST including recovery artifacts`, () => {
    const sources = reproducedSources[grammar.name];
    assert.ok(sources, grammar.name);
    const paths = sources.map((source, index) => {
      const path = join(cache, `reproduced-${index}.txt`);
      writeFileSync(path, source);
      return path;
    });
    const alone = paths.flatMap((path) =>
      parseFile(path, grammar.name).cst.split("\n"),
    );
    assert.ok(
      hasRecovery(alone.join("\n")),
      "the sources must cover recovery artifacts",
    );
    assert.deepEqual(
      runParse([...paths, ...paths], grammar.name, []).cst.split("\n"),
      [...alone, ...alone],
      "an earlier source must not change a later CST",
    );
  });
}

const fuzzInsertions = "abcxyz12!{}();,\n\\/*[]().^$|+?-:=# \t<>";

test("regex: fixed-seed generated histories converge", (context) => {
  const generateHistories = createEditHistoryGenerator();
  for (const grammar of grammars) {
    const sources = [...reproducedSources[grammar.name]];
    if (grammar.name === "js_regex") sources.push(String.raw`\8`, "{x}");
    if (grammar.name === "posix_ere") sources.push("(a|b)+?");
    let checked = 0;
    let compared = 0;
    const insertions =
      grammar.name === "lua_pattern" ? `${fuzzInsertions}%` : fuzzInsertions;
    for (const history of generateHistories(sources, insertions)) {
      const label = `${grammar.name}: ${history.context}`;
      const fresh = parse(grammar, history.source);
      const incremental = parse(grammar, history.initial, history.edits);
      if (fresh.status === 0) {
        assert.equal(incremental.status, 0, label);
        assert.deepEqual(incremental.rows, fresh.rows, label);
        compared += 1;
      }
      checked += 1;
    }
    assert.equal(
      checked,
      sources.length * historiesPerSource * editsPerHistory,
    );
    assert.ok(compared > 0);
    context.diagnostic(
      `${grammar.name}: checked ${checked} generated edit states, compared ${compared} valid CSTs`,
    );
  }
});

const editCases = [
  {
    name: "a class changes a backslash and its successor into separate literals",
    languages: ["cmake_regex"],
    before: "\\d]",
    after: "[\\d]",
    byte: 0,
    deleteBytes: 0,
    insert: "[",
  },
  {
    name: "escaping a quantifier changes the preceding repetition into a literal",
    languages: ["cmake_regex"],
    before: "a+",
    after: "a\\+",
    byte: 1,
    deleteBytes: 0,
    insert: "\\",
  },
  {
    name: "extending a range turns a trailing hyphen into a second operator",
    languages: ["cmake_regex"],
    before: "[a-c-]",
    after: "[a-c-e]",
    byte: 5,
    deleteBytes: 0,
    insert: "e",
  },
  {
    name: "removing a range start lets its former endpoint open a named class",
    languages: ["cpp_regex"],
    before: "[0-[:digit:][x]",
    after: "[[:digit:][x]",
    byte: 1,
    deleteBytes: 2,
    insert: "",
  },
  {
    name: "removing a class name terminator invalidates the compound bracket",
    languages: ["cpp_regex"],
    before: "[[:digit:]]+",
    after: "[[:digit:]+",
    afterError: true,
    byte: 9,
    deleteBytes: 1,
    insert: "",
  },
  {
    name: "extending a decimal reference consumes the new digit",
    languages: ["cpp_regex"],
    before: "(a)\\1",
    after: "(a)\\12",
    byte: 5,
    deleteBytes: 0,
    insert: "2",
  },
  {
    name: "closing a noncapturing group restores the body",
    languages: ["cpp_regex"],
    before: "(?:x",
    beforeError: true,
    after: "(?:x)",
    byte: 4,
    deleteBytes: 0,
    insert: ")",
  },
  {
    name: "inserting a literal before a branch anchor changes its role",
    languages: ["el_regex"],
    before: "a\\|^b",
    after: "a\\|x^b",
    byte: 3,
    deleteBytes: 0,
    insert: "x",
  },
  {
    name: "inserting a class closer turns literal characters into a named class",
    languages: ["el_regex"],
    before: "[[:word]",
    after: "[[:word:]]",
    byte: 7,
    deleteBytes: 0,
    insert: ":]",
  },
  {
    name: "restoring the escaped closing parenthesis repairs the group",
    languages: ["el_regex"],
    before: "\\(a",
    beforeError: true,
    after: "\\(a\\)",
    byte: 3,
    deleteBytes: 0,
    insert: "\\)",
  },
  {
    name: "a supplementary operand changes before its count",
    languages: ["el_regex"],
    before: "😀\\{2\\}",
    after: "a\\{2\\}",
    byte: 0,
    deleteBytes: 4,
    insert: "a",
  },
  {
    name: "adding a scoped body makes the flag group the repeated operand",
    languages: ["go_regex"],
    before: "a(?i)+",
    after: "a(?i:b)+",
    byte: 4,
    deleteBytes: 0,
    insert: ":b",
  },
  {
    name: "a CR inside quote termination preserves the final quoted operand",
    languages: ["go_regex"],
    before: "\\Qab\\E+",
    after: "\\Qab\\\rE+",
    byte: 5,
    deleteBytes: 0,
    insert: "\r",
  },
  {
    name: "removing a quote terminator turns the following quantifier into a literal",
    languages: ["go_regex"],
    before: "\\Qab\\E+",
    after: "\\Qab+",
    byte: 4,
    deleteBytes: 2,
    insert: "",
  },
  {
    name: "deleting a leading zero turns literal braces into a count",
    languages: ["go_regex"],
    before: "a{01}",
    after: "a{1}",
    byte: 2,
    deleteBytes: 1,
    insert: "",
  },
  {
    name: "a CR between digits changes the width of the repetition count",
    languages: ["go_regex"],
    before: "a{12}b",
    after: "a{1\r2}b",
    byte: 3,
    deleteBytes: 0,
    insert: "\r",
  },
  {
    name: "a CR inside a hexadecimal escape moves its trailing digit",
    languages: ["go_regex"],
    before: "\\x41+",
    after: "\\x4\r1+",
    byte: 3,
    deleteBytes: 0,
    insert: "\r",
  },
  {
    name: "replacing a quoted literal with an empty quote moves the repeated operand",
    languages: ["go_regex"],
    before: "a\\Q+\\E+",
    after: "a\\Q\\E+",
    byte: 3,
    deleteBytes: 1,
    insert: "",
  },
  {
    name: "adding the ASCII class closer invalidates the earlier search through EOF",
    languages: ["go_regex"],
    before: "[[:alpha]]",
    after: "[[:alpha:]]",
    byte: 8,
    deleteBytes: 0,
    insert: ":",
  },
  {
    name: "introducing a numeric escape uses the existing capture count",
    before: "(a)1",
    after: String.raw`(a)\1`,
    byte: 3,
    deleteBytes: 0,
    insert: "\\",
  },
  {
    name: "introducing a k escape uses the existing named capture",
    before: "(?<x>a)k<x>",
    after: String.raw`(?<x>a)\k<x>`,
    byte: 7,
    deleteBytes: 0,
    insert: "\\",
  },
  {
    name: "editing an empty pattern initializes capture information from the new source",
    before: "",
    after: String.raw`\1()`,
    byte: 0,
    deleteBytes: 0,
    insert: String.raw`\1()`,
  },
  {
    name: "a capture appended at EOF changes an earlier octal escape",
    before: String.raw`\1`,
    after: String.raw`\1()`,
    byte: 2,
    deleteBytes: 0,
    insert: "()",
  },
  {
    name: "a later second capture changes a decimal escape before both groups",
    before: String.raw`\2(a)`,
    after: String.raw`\2(a)(b)`,
    byte: 5,
    deleteBytes: 0,
    insert: "(b)",
  },
  {
    name: "changing a later noncapture into a capture updates earlier escapes",
    before: String.raw`\1(?:a)`,
    after: String.raw`\1(a)`,
    byte: 3,
    deleteBytes: 2,
    insert: "",
  },
  {
    name: "a later ninth capture changes an identity escape into a reference",
    before: String.raw`\9()()()()()()()()`,
    after: String.raw`\9()()()()()()()()()`,
    byte: 18,
    deleteBytes: 0,
    insert: "()",
  },
  {
    name: "a named capture appended at EOF changes an earlier k escape",
    before: String.raw`\k<x>`,
    after: String.raw`\k<x>(?<x>a)`,
    byte: 5,
    deleteBytes: 0,
    insert: "(?<x>a)",
  },
  {
    name: "naming an existing capture changes an earlier k escape",
    before: String.raw`\k<x>(a)`,
    after: String.raw`\k<x>(?<x>a)`,
    byte: 6,
    deleteBytes: 0,
    insert: "?<x>",
  },
  {
    name: "a later named capture invalidates an earlier class k identity escape",
    before: String.raw`[\k](a)`,
    after: String.raw`[\k](?<x>a)`,
    byte: 5,
    deleteBytes: 0,
    insert: "?<x>",
    afterError: true,
  },
  {
    name: "escaping a class opener exposes a later capture to the whole pattern scan",
    before: String.raw`\1[(a)]`,
    after: String.raw`\1\[(a)]`,
    byte: 2,
    deleteBytes: 0,
    insert: "\\",
  },
  {
    name: "removing and restoring a class closer updates capture classification",
    before: String.raw`\1[a](b)`,
    after: String.raw`\1[a(b)`,
    byte: 4,
    deleteBytes: 1,
    insert: "",
    afterError: true,
  },

  {
    name: "a later capture changes references across non-BMP source bytes",
    before: String.raw`😀\1x`,
    after: String.raw`😀\1x()`,
    byte: 7,
    deleteBytes: 0,
    insert: "()",
  },
  {
    name: "a second digit changes a valid reference into an octal escape",
    before: String.raw`\1(a)`,
    after: String.raw`\11(a)`,
    byte: 2,
    deleteBytes: 0,
    insert: "1",
  },
  {
    name: "a second digit extends a reference when the full number has a capture",
    before: String.raw`\1()()()()()()()()()()`,
    after: String.raw`\10()()()()()()()()()()`,
    byte: 2,
    deleteBytes: 0,
    insert: "0",
  },
  {
    name: "a third digit reclassifies a reference using the full number and mode",
    before: String.raw`\10()()()()()()()()()()`,
    after: String.raw`\100()()()()()()()()()()`,
    byte: 3,
    deleteBytes: 0,
    insert: "0",
  },
  {
    name: "appending a digit changes a null escape into an octal prefix",
    before: String.raw`\0`,
    after: String.raw`\08`,
    byte: 2,
    deleteBytes: 0,
    insert: "8",
  },
  {
    name: "completing a hexadecimal spelling replaces its identity escape",
    before: String.raw`\x4`,
    after: String.raw`\x41`,
    byte: 3,
    deleteBytes: 0,
    insert: "1",
  },
  {
    name: "completing a Unicode spelling replaces its identity escape",
    before: String.raw`\u004`,
    after: String.raw`\u0041`,
    byte: 5,
    deleteBytes: 0,
    insert: "1",
  },
  {
    name: "an ASCII letter completes a body control escape",
    before: String.raw`\c`,
    after: String.raw`\cA`,
    byte: 2,
    deleteBytes: 0,
    insert: "A",
  },
  {
    name: "a digit completes a class control escape",
    before: String.raw`[\c]`,
    after: String.raw`[\c1]`,
    byte: 3,
    deleteBytes: 0,
    insert: "1",
  },
  {
    name: "a closing brace changes literal characters into an interval",
    before: "a{2",
    after: "a{2}",
    byte: 3,
    deleteBytes: 0,
    insert: "}",
  },
  {
    name: "completing an operandless interval exposes the Annex B production",
    before: "{2",
    after: "{2}",
    byte: 2,
    deleteBytes: 0,
    insert: "}",
  },
  {
    name: "editing before the initial token resets the whole pattern information",
    before: String.raw`\1(a)`,
    after: String.raw`x\1(a)`,
    byte: 0,
    deleteBytes: 0,
    insert: "x",
  },
  {
    name: "inserting an empty alternative preserves expression precedence",
    before: "a|b",
    after: "a||b",
    byte: 2,
    deleteBytes: 0,
    insert: "|",
  },
  {
    name: "removing and restoring a group closer recovers the normal body",
    before: "(a|b)c",
    after: "(a|bc",
    byte: 4,
    deleteBytes: 1,
    insert: "",
    afterError: true,
  },
  {
    name: "adding a leading class caret inserts a separate negation token",
    before: "[a]",
    after: "[^a]",
    byte: 1,
    deleteBytes: 0,
    insert: "^",
  },
  {
    name: "removing the first class member reclassifies a caret as negation",
    before: "[a^]",
    after: "[^]",
    byte: 1,
    deleteBytes: 1,
    insert: "",
  },
  {
    name: "editing a modifier preserves its scoped body",
    before: "(?i:a)",
    after: "(?m:a)",
    byte: 2,
    deleteBytes: 1,
    insert: "m",
  },
  {
    name: "an identifier edit after a multibyte character preserves the group delimiters",
    before: "(?<名>a)",
    after: "(?<名x>a)",
    byte: 6,
    deleteBytes: 0,
    insert: "x",
  },
  {
    name: "replacing a BMP name start with a supplementary character changes its lexical branch",
    before: "(?<名>a)",
    after: "(?<𐐀>a)",
    byte: 3,
    deleteBytes: 3,
    insert: "𐐀",
  },
  {
    name: "an ordinary supplementary name part stays syntax before identifier validation",
    before: String.raw`(?<a𐐀>)\k<a𐐀>`,
    after: String.raw`(?<a😀>)\k<a𐐀>`,
    byte: 4,
    deleteBytes: 4,
    insert: "😀",
  },
  {
    name: "joining body surrogate escapes respects each language's character unit",
    before: String.raw`\uD800x\uDC00+`,
    after: String.raw`\uD800\uDC00+`,
    byte: 6,
    deleteBytes: 1,
    insert: "",
  },
  {
    name: "joining class surrogate escapes updates both their structure and ranges",
    before: String.raw`[\uD800x\uDC00]`,
    after: String.raw`[\uD800\uDC00]`,
    byte: 7,
    deleteBytes: 1,
    insert: "",
  },
  {
    name: "inserting text before the opening anchor turns it into a literal",
    languages: ["lua_pattern"],
    before: "^a$",
    after: "x^a$",
    byte: 0,
    deleteBytes: 0,
    insert: "x",
  },
  {
    name: "appending text after the closing anchor turns it into a literal",
    languages: ["lua_pattern"],
    before: "^a$",
    after: "^a$x",
    byte: 3,
    deleteBytes: 0,
    insert: "x",
  },
  {
    name: "removing the balance prefix produces a position capture",
    languages: ["lua_pattern"],
    before: "%b()",
    after: "()",
    byte: 0,
    deleteBytes: 2,
    insert: "",
  },
  {
    name: "replacing a balance delimiter with a multibyte character preserves the next item",
    languages: ["lua_pattern"],
    before: "%b()x",
    after: "%b(😀x",
    byte: 3,
    deleteBytes: 1,
    insert: "😀",
  },
  {
    name: "inserting a hyphen in a frontier set creates a range",
    languages: ["lua_pattern"],
    before: "%f[az]x",
    after: "%f[a-z]x",
    byte: 4,
    deleteBytes: 0,
    insert: "-",
  },
  {
    name: "an escape before a repetition turns it into a literal",
    languages: ["lua_pattern"],
    before: "a-",
    after: "a%-",
    byte: 1,
    deleteBytes: 0,
    insert: "%",
  },
  {
    name: "an edit on a later line preserves UTF-8 byte columns",
    languages: [
      "cmake_regex",
      "cpp_regex",
      "go_regex",
      "js_regex",
      "lua_pattern",
    ],
    before: "a\nb",
    after: "a\n😀b",
    byte: 2,
    deleteBytes: 0,
    insert: "😀",
  },
  {
    name: "a NUL source character does not terminate scanning before an edit",
    languages: [
      "cmake_regex",
      "cpp_regex",
      "go_regex",
      "js_regex",
      "lua_pattern",
    ],
    before: "\0a",
    after: "\0😀a",
    byte: 1,
    deleteBytes: 0,
    insert: "😀",
  },
  {
    name: "an interior U+FEFF source character remains a literal during edits",
    languages: [
      "cmake_regex",
      "cpp_regex",
      "go_regex",
      "js_regex",
      "lua_pattern",
    ],
    before: "a\uFEFF",
    after: "a\uFEFFb",
    byte: 4,
    deleteBytes: 0,
    insert: "b",
  },

  {
    name: "removing a non-BMP endpoint turns a basic class range into two members",
    languages: [
      "cmake_regex",
      "cpp_regex",
      "go_regex",
      "js_regex",
      "lua_pattern",
    ],
    before: "[a-😀]",
    after: "[a-]",
    byte: 3,
    deleteBytes: 4,
    insert: "",
  },
];

for (const [index, scenario] of editCases.entries()) {
  const beforeBytes = Buffer.from(scenario.before);
  const insertion = Buffer.from(scenario.insert);
  const removed = beforeBytes.subarray(
    scenario.byte,
    scenario.byte + scenario.deleteBytes,
  );
  assert.equal(
    applyEdits(scenario.before, [scenario]).toString("utf8"),
    scenario.after,
    scenario.name,
  );
  for (const language of scenario.languages ?? ["js_regex"]) {
    for (const reverse of [false, true]) {
      test(`${language}: ${scenario.name} (${reverse ? "reverse" : "forward"})`, () => {
        const before = reverse ? scenario.after : scenario.before;
        const afterText = reverse ? scenario.before : scenario.after;
        const expectedError = reverse
          ? scenario.beforeError
          : scenario.afterError;
        const edit = {
          byte: scenario.byte,
          deleteBytes: reverse ? insertion.length : scenario.deleteBytes,
          insert: reverse ? removed.toString() : scenario.insert,
        };
        const beforePath = join(cache, `${index}-before.txt`);
        const afterPath = join(cache, `${index}-after.txt`);
        writeFileSync(beforePath, before);
        writeFileSync(afterPath, afterText);
        const fresh = parseFile(afterPath, language);
        assert.equal(fresh.status, expectedError ? 1 : 0);
        const incremental = parseFile(beforePath, language, [edit]);
        assert.equal(incremental.status, fresh.status);
        if (!expectedError) assert.deepEqual(incremental, fresh);
        if (reverse ? scenario.afterError : scenario.beforeError) return;
        const restore = {
          byte: edit.byte,
          deleteBytes: Buffer.byteLength(edit.insert),
          insert: Buffer.from(before)
            .subarray(edit.byte, edit.byte + edit.deleteBytes)
            .toString(),
        };
        assert.deepEqual(
          parseFile(beforePath, language, [edit, restore]),
          parseFile(beforePath, language),
          "undoing the edit must restore the fresh CST",
        );
      });
    }
  }
}

const jsRegexEditHistories = [
  {
    name: "a dangling backslash exposes its missing reference digit",
    before: String.raw`()\1`,
    edits: [
      {
        name: "delete the reference digit",
        byte: 3,
        deleteBytes: 1,
        insert: "",
        after: "()\\",
        error: true,
      },
      {
        name: "restore the reference digit",
        byte: 3,
        deleteBytes: 0,
        insert: "1",
        after: String.raw`()\1`,
      },
    ],
  },
  {
    name: "ordinary capture state across successive edits",
    before: String.raw`\k<x>(a)`,
    edits: [
      {
        name: "name a later capture",
        byte: 6,
        deleteBytes: 0,
        insert: "?<x>",
        after: String.raw`\k<x>(?<x>a)`,
      },
      {
        name: "remove the named capture",
        byte: 5,
        deleteBytes: 7,
        insert: "",
        after: String.raw`\k<x>`,
      },
      {
        name: "move the identity escape into a class",
        byte: 0,
        deleteBytes: 5,
        insert: String.raw`[\k]`,
        after: String.raw`[\k]`,
      },
      {
        name: "make the earlier class escape invalid",
        byte: 4,
        deleteBytes: 0,
        insert: "(?<x>a)",
        after: String.raw`[\k](?<x>a)`,
        error: true,
      },
      {
        name: "recover the earlier class escape",
        byte: 4,
        deleteBytes: 7,
        insert: "",
        after: String.raw`[\k]`,
      },
    ],
  },
];

for (const [index, history] of jsRegexEditHistories.entries()) {
  let current = history.before;
  for (const [step, edit] of history.edits.entries()) {
    assert.equal(
      applyEdits(current, [edit]).toString("utf8"),
      edit.after,
      edit.name,
    );
    current = edit.after;
    test(`js_regex: ${history.name}: ${edit.name}`, () => {
      const beforePath = join(cache, `history-${index}-before.txt`);
      const afterPath = join(cache, `history-${index}-after.txt`);
      writeFileSync(beforePath, history.before);
      writeFileSync(afterPath, edit.after);
      const fresh = parseFile(afterPath, "js_regex");
      assert.equal(fresh.status, edit.error ? 1 : 0);
      const incremental = parseFile(
        beforePath,
        "js_regex",
        history.edits.slice(0, step + 1),
      );
      assert.equal(incremental.status, fresh.status);
      if (!edit.error) assert.deepEqual(incremental, fresh);
    });
  }
}

const posixEreEdits = [
  {
    name: "deleting a group body leaves only its delimiters",
    source: "(a)",
    edited: "()",
    edit: { byte: 1, deleteBytes: 1, insert: "" },
    reverse: { byte: 1, deleteBytes: 0, insert: "a" },
  },
  {
    name: "completing a bodyless group at EOF removes recovery",
    source: "(",
    edited: "()",
    edit: { byte: 1, deleteBytes: 0, insert: ")" },
    reverse: { byte: 1, deleteBytes: 1, insert: "" },
    sourceError: true,
  },
  {
    name: "deleting a nested group body preserves its quantifier",
    source: "((a)*)",
    edited: "(()*)",
    edit: { byte: 2, deleteBytes: 1, insert: "" },
    reverse: { byte: 2, deleteBytes: 0, insert: "a" },
  },
  {
    name: "an empty group supplies a missing alternative",
    source: "(a|)",
    edited: "(a|())",
    edit: { byte: 3, deleteBytes: 0, insert: "()" },
    reverse: { byte: 3, deleteBytes: 2, insert: "" },
    sourceError: true,
  },
  {
    name: "repairing a compound closing marker restores its delimiter leaves",
    source: "[[.é].][=😀]x][:alpha:]]",
    edited: "[[.é].][=😀]=][:alpha:]]",
    edit: { byte: 15, deleteBytes: 1, insert: "=" },
    reverse: { byte: 15, deleteBytes: 1, insert: "x" },
    sourceError: true,
  },
  {
    name: "removing whitespace restores adjacent character class delimiter leaves",
    source: "[[:alpha: ]]",
    edited: "[[:alpha:]]",
    edit: { byte: 9, deleteBytes: 1, insert: "" },
    reverse: { byte: 9, deleteBytes: 0, insert: " " },
    sourceError: true,
  },
  {
    name: "a compound opener replaces a literal opening bracket",
    source: "[[:alpha:]]",
    edited: "[[xalpha:]]",
    edit: { byte: 2, deleteBytes: 1, insert: "x" },
    reverse: { byte: 2, deleteBytes: 1, insert: ":" },
  },
  {
    name: "extending a collating element changes single to multi",
    source: "[[.a.]]",
    edited: "[[.ab.]]",
    edit: { byte: 4, deleteBytes: 0, insert: "b" },
    reverse: { byte: 4, deleteBytes: 1, insert: "" },
  },
  {
    name: "editing a collating symbol changes its meta classification",
    source: "[[.a.]]",
    edited: "[[.].]]",
    edit: { byte: 3, deleteBytes: 1, insert: "]" },
    reverse: { byte: 3, deleteBytes: 1, insert: "a" },
  },
  {
    name: "a trailing literal hyphen becomes a range separator",
    source: "[a-]",
    edited: "[a-z]",
    edit: { byte: 3, deleteBytes: 0, insert: "z" },
    reverse: { byte: 3, deleteBytes: 1, insert: "" },
  },
  {
    name: "inserting an opening parenthesis changes an unmatched closer",
    source: "a)b)",
    edited: "(a)b)",
    edit: { byte: 0, deleteBytes: 0, insert: "(" },
    reverse: { byte: 0, deleteBytes: 1, insert: "" },
  },
  {
    name: "repairing an empty branch restores the original group closer",
    source: "(a|)b)",
    edited: "(a|c)b)",
    edit: { byte: 3, deleteBytes: 0, insert: "c" },
    reverse: { byte: 3, deleteBytes: 1, insert: "" },
    sourceError: true,
  },
];

for (const fixture of posixEreEdits) {
  test(`${posixEreGrammar.name}: incremental ${fixture.name}`, () => {
    const { source, edited, edit, reverse, sourceError } = fixture;
    assert.equal(applyEdits(source, [edit]).toString(), edited);
    assert.equal(applyEdits(edited, [reverse]).toString(), source);
    const original = parse(posixEreGrammar, source);
    assert.equal(original.status, sourceError ? 1 : 0);
    const changed = parse(posixEreGrammar, edited);
    assert.equal(changed.status, 0);
    assert.deepEqual(parse(posixEreGrammar, source, [edit]), changed);
    if (!sourceError)
      assert.deepEqual(parse(posixEreGrammar, edited, [reverse]), original);
    assert.deepEqual(parse(posixEreGrammar, edited, [reverse, edit]), changed);
  });
}

const pyRegexEditCases = [
  {
    name: "turning a non-capturing group into a comment moves the quantifier to the preceding atom",
    source: "a(?:b)+",
    edited: "a(?#b)+",
    edit: { byte: 3, deleteBytes: 1, insert: "#" },
    reverse: { byte: 3, deleteBytes: 1, insert: ":" },
  },
  {
    name: "pairing a trailing backslash completes a verbose comment",
    source: "(?x)#\\",
    edited: String.raw`(?x)#\\`,
    edit: { byte: 6, deleteBytes: 0, insert: "\\" },
    reverse: { byte: 6, deleteBytes: 1, insert: "" },
  },
  {
    name: "an escaped reference name closer requires a second closer",
    source: String.raw`(?P=a\)`,
    edited: String.raw`(?P=a\))`,
    edit: { byte: 7, deleteBytes: 0, insert: ")" },
    reverse: { byte: 7, deleteBytes: 1, insert: "" },
  },
  {
    name: "an escaped Unicode name brace requires a second closer",
    source: String.raw`\N{\}`,
    edited: String.raw`\N{\}}`,
    edit: { byte: 5, deleteBytes: 0, insert: "}" },
    reverse: { byte: 5, deleteBytes: 1, insert: "" },
  },
  {
    name: "changing global flags reclassifies trailing whitespace and comments",
    source: "(?i)a #c\nb",
    edited: "(?x)a #c\nb",
    edit: { byte: 2, deleteBytes: 1, insert: "x" },
    reverse: { byte: 2, deleteBytes: 1, insert: "i" },
  },
  {
    name: "disabling a scoped flag restores the outer mode after the group",
    source: "(?x:a b)c d",
    edited: "(?-x:a b)c d",
    edit: { byte: 2, deleteBytes: 1, insert: "-x" },
    reverse: { byte: 2, deleteBytes: 2, insert: "x" },
  },
  {
    name: "nested scoped mode edits invalidate descendants without leaking outward",
    source: "(?x:a(?-x:b c)d e)f g",
    edited: "(?x:a(?x:b c)d e)f g",
    edit: { byte: 7, deleteBytes: 1, insert: "" },
    reverse: { byte: 7, deleteBytes: 0, insert: "-" },
  },
  {
    name: "completing a global flag introducer changes layout classification",
    source: "(?x a b",
    edited: "(?x) a b",
    edit: { byte: 3, deleteBytes: 0, insert: ")" },
    reverse: { byte: 3, deleteBytes: 1, insert: "" },
  },
  {
    name: "an escaped LF extends a verbose comment across the next line",
    source: "(?x)a#c\nb|z",
    edited: "(?x)a#c\\\nb|z",
    edit: { byte: 7, deleteBytes: 0, insert: "\\" },
    reverse: { byte: 7, deleteBytes: 1, insert: "" },
  },
  {
    name: "closing a character class restores verbose layout after its bracket",
    source: "(?x)[a #] b",
    edited: "(?x)[a] #] b",
    edit: { byte: 6, deleteBytes: 0, insert: "]" },
    reverse: { byte: 6, deleteBytes: 1, insert: "" },
  },
  {
    name: "repairing a name introducer preserves the enclosing group boundary",
    source: "(?P<n>a",
    edited: "(?P<n>a)",
    edit: { byte: 7, deleteBytes: 0, insert: ")" },
    reverse: { byte: 7, deleteBytes: 1, insert: "" },
  },
  {
    name: "repairing a hexadecimal escape preserves the following alternative",
    source: String.raw`(\x0)|z`,
    edited: String.raw`(\x01)|z`,
    edit: { byte: 4, deleteBytes: 0, insert: "1" },
    reverse: { byte: 4, deleteBytes: 1, insert: "" },
  },
  {
    name: "removing an extra conditional separator keeps the real closer",
    source: "(?(1)a|b|c)|z",
    edited: "(?(1)a|bc)|z",
    edit: { byte: 8, deleteBytes: 1, insert: "" },
    reverse: { byte: 8, deleteBytes: 0, insert: "|" },
  },
  {
    name: "completing an interval reclassifies literal braces as a quantifier",
    source: "a{2",
    edited: "a{2}",
    edit: { byte: 3, deleteBytes: 0, insert: "}" },
    reverse: { byte: 3, deleteBytes: 1, insert: "" },
  },
  {
    name: "a third octal digit changes a numeric backreference into an escape",
    source: String.raw`\12|z`,
    edited: String.raw`\123|z`,
    edit: { byte: 3, deleteBytes: 0, insert: "3" },
    reverse: { byte: 3, deleteBytes: 1, insert: "" },
  },
  {
    name: "UTF-8 edits update byte ranges before a repeated atom",
    source: "é😀+|z",
    edited: "éa+|z",
    edit: { byte: 2, deleteBytes: 4, insert: "a" },
    reverse: { byte: 2, deleteBytes: 1, insert: "😀" },
  },
  {
    name: "adding real closers completes nested groups",
    source: "((a",
    edited: "((a))",
    edit: { byte: 3, deleteBytes: 0, insert: "))" },
    reverse: { byte: 3, deleteBytes: 2, insert: "" },
  },
];
for (const { name, source, edited, edit, reverse } of pyRegexEditCases) {
  test(`${pyRegexGrammar.name}: incremental ${name}`, () => {
    assert.equal(applyEdits(source, [edit]).toString("utf8"), edited);
    assert.equal(applyEdits(edited, [reverse]).toString("utf8"), source);
    const original = parse(pyRegexGrammar, source);
    const changed = parse(pyRegexGrammar, edited);
    assert.equal(
      changed.status,
      0,
      "the completed source must parse without recovery",
    );
    assert.deepEqual(
      parse(pyRegexGrammar, source, [edit]),
      changed,
      "forward edit",
    );
    const reversed = parse(pyRegexGrammar, edited, [reverse]);
    const roundTrip = parse(pyRegexGrammar, source, [edit, reverse]);
    if (original.status === 0) {
      assert.deepEqual(reversed, original, "reverse edit");
      assert.deepEqual(roundTrip, original, "edit and undo");
    }
  });
}
const unicodePayloadClosings = {
  cmake_regex: ['")"', "operand: capturing_group"],
  cpp_regex: ['")"', "operand: atom"],
  el_regex: ['"\\\\)"', "operand: capturing_group"],
  go_regex: ['")"', "operand: capturing_group"],
  js_regex: ['")"', "operand: extended_atom"],
  lua_pattern: ['")"', "capture"],
  pcre2: ['")"', "operand: capturing_group"],
  py_regex: ['")"', "operand: capturing_group"],
  rs_regex: ['")"', "operand: capturing_group"],
  posix_ere: ['")"', "ere_expression"],
};

for (const grammar of grammars) {
  test(`${grammar.name}: every byte inside a Unicode payload can be deleted and repaired through an edit history`, () => {
    const operatorPrefix = grammar.name === "el_regex" ? "\\" : "";
    const prefix = `${operatorPrefix}(`;
    const suffix =
      grammar.name === "lua_pattern"
        ? ")%d"
        : `${operatorPrefix})+${operatorPrefix}|z`;
    const payload = "é😀";
    const source = `${prefix}${payload}${suffix}`;
    const changed = `${prefix}x${suffix}`;
    const payloadByte = Buffer.byteLength(prefix);
    const payloadLengthBytes = Buffer.byteLength(payload);
    const brokenPayloads = [
      [0xa9, 0xf0, 0x9f, 0x98, 0x80],
      [0xc3, 0xf0, 0x9f, 0x98, 0x80],
      [0xc3, 0xa9, 0x9f, 0x98, 0x80],
      [0xc3, 0xa9, 0xf0, 0x98, 0x80],
      [0xc3, 0xa9, 0xf0, 0x9f, 0x80],
      [0xc3, 0xa9, 0xf0, 0x9f, 0x98],
    ];
    for (const [removedByte, brokenPayload] of brokenPayloads.entries()) {
      const edits = [
        { byte: payloadByte + removedByte, deleteBytes: 1, insert: "" },
        {
          byte: payloadByte,
          deleteBytes: payloadLengthBytes - 1,
          insert: payload,
        },
        { byte: payloadByte, deleteBytes: payloadLengthBytes, insert: "x" },
        { byte: payloadByte, deleteBytes: 1, insert: payload },
      ];
      const expected = [
        Buffer.concat([
          Buffer.from(prefix),
          Buffer.from(brokenPayload),
          Buffer.from(suffix),
        ]),
        Buffer.from(source),
        Buffer.from(changed),
        Buffer.from(source),
      ];
      for (const [step, expectedSource] of expected.entries()) {
        const history = edits.slice(0, step + 1);
        const label = `UTF-8 byte ${removedByte}, edit ${step + 1}`;
        assert.deepEqual(applyEdits(source, history), expectedSource, label);
        const fresh = parse(grammar, expectedSource);
        const incremental = parse(grammar, source, history);
        if (step === 0) continue;
        const closing = unicodePayloadClosings[grammar.name];
        assert.ok(closing, grammar.name);
        const [node, owner] = closing;
        const end = expectedSource.length - Buffer.byteLength(suffix);
        for (const result of [fresh, incremental]) {
          assert.equal(result.status, 0, label);
          assert.deepEqual(
            selectNodes(result, [node]),
            [[node, `0:${end}-0:${end + prefix.length}`, owner]],
            label,
          );
        }
        assert.deepEqual(incremental.rows, fresh.rows, label);
      }
    }
  });
}

test("go_regex: a hyphen read again after another edit still joins the endpoint inserted after its CR", () => {
  const edits = [
    { byte: 5, deleteBytes: 0, insert: "a" },
    { byte: 4, deleteBytes: 0, insert: "0" },
  ];
  const fresh = parse(goGrammar, "[z-\r0]a");
  assert.equal(fresh.status, 0);
  assert.deepEqual(parse(goGrammar, "[z-\r]", edits), fresh);
});

test("pcre2: supplementary boundary decisions survive source edits", () => {
  for (const { source, edit } of [
    {
      source: "(*UTF)é",
      edit: { byte: 5, deleteBytes: 0, insert: "8" },
    },
    {
      source: "(*UTF8)é",
      edit: { byte: 5, deleteBytes: 1, insert: "" },
    },
    {
      source: "(*UTF8é",
      edit: { byte: 6, deleteBytes: 0, insert: ")" },
    },
    {
      source: String.raw`\N{2}`,
      edit: { byte: 3, deleteBytes: 1, insert: "U+41" },
    },
    {
      source: String.raw`\N{U+41}`,
      edit: { byte: 3, deleteBytes: 4, insert: "2" },
    },
    {
      source: String.raw`\N{2`,
      edit: { byte: 4, deleteBytes: 0, insert: "}" },
    },
    {
      source: "(?xx)(?x)[a b]",
      edit: { byte: 7, deleteBytes: 1, insert: "xx" },
    },
    { source: "(?i-m:a)", edit: { byte: 4, deleteBytes: 1, insert: "" } },
    { source: "[[:<:]]", edit: { byte: 7, deleteBytes: 0, insert: "*" } },
    { source: "(?(?#c)(?=a)b)", edit: { byte: 2, deleteBytes: 5, insert: "" } },
    { source: "(?(?=a)b)", edit: { byte: 2, deleteBytes: 0, insert: "(?#c)" } },
    {
      source: "\\p{Script=Greek}",
      edit: { byte: 9, deleteBytes: 1, insert: ":" },
    },
    {
      source: "\\p{^Lu}",
      edit: { byte: 3, deleteBytes: 0, insert: "_- " },
    },
  ]) {
    const expected = parse(pcre2Grammar, applyEdits(source, [edit]).toString());
    assert.equal(expected.status, 0, expected.rows.join("\n"));
    assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
  }
});

test("pcre2: condition prefix edits reclassify VERSION and R", () => {
  for (const { source, edit } of [
    {
      source: "(?(VERSIONX)a)",
      edit: { byte: 10, deleteBytes: 1, insert: "=10" },
    },
    {
      source: "(?(VERSIONX)a)",
      edit: { byte: 3, deleteBytes: 1, insert: "v" },
    },
    { source: "(?(Rx)a)", edit: { byte: 4, deleteBytes: 1, insert: "" } },
    { source: "(?(R)a)", edit: { byte: 4, deleteBytes: 0, insert: "&x" } },
  ]) {
    const expected = parse(pcre2Grammar, applyEdits(source, [edit]).toString());
    assert.equal(expected.status, 0, expected.rows.join("\n"));
    assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
  }
});

test("pcre2: POSIX delimiters and Unicode group names reparse after edits", () => {
  for (const { source, edit } of [
    { source: "[[:<:]]", edit: { byte: 1, deleteBytes: 0, insert: "a" } },
    { source: "[[:>:]a]", edit: { byte: 6, deleteBytes: 1, insert: "" } },
    { source: "[:alpha:]", edit: { byte: 7, deleteBytes: 1, insert: "" } },
    { source: "[.a.]", edit: { byte: 1, deleteBytes: 0, insert: "^" } },
    { source: "[[:alpha]]", edit: { byte: 8, deleteBytes: 0, insert: ":" } },
    { source: "[[:alpha:]]", edit: { byte: 8, deleteBytes: 1, insert: "" } },
    { source: "[[.a.]]", edit: { byte: 4, deleteBytes: 1, insert: "" } },
    { source: "[[=a=]]", edit: { byte: 4, deleteBytes: 1, insert: "" } },
    {
      source: "(?<a>b)",
      edit: { byte: 3, deleteBytes: 1, insert: "\u{10940}\u{11de0}" },
    },
    {
      source: "(?<\u{10940}>b)",
      edit: { byte: 3, deleteBytes: 4, insert: "a" },
    },
  ]) {
    const expected = parse(pcre2Grammar, applyEdits(source, [edit]).toString());
    assert.equal(expected.status, 0, expected.rows.join("\n"));
    assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
  }
});

const maxNameCodeUnits = 128;
for (const { grammar, names } of [
  {
    grammar: grammars.find(({ name }) => name === "js_regex"),
    names: ["a", "\u{10940}", String.raw`a\u{62}`, String.raw`a\u{62}c`],
  },
  {
    grammar: pcre2Grammar,
    names: [
      "\u{10940}\u{11de0}",
      "a".repeat(maxNameCodeUnits - 1),
      "a".repeat(maxNameCodeUnits),
      "a".repeat(maxNameCodeUnits + 1),
    ],
  },
]) {
  test(`${grammar.name}: group names extend after a partial UTF-8 edit`, () => {
    for (const name of names) {
      const prefix = `(?<${name}`;
      const source = `${prefix}×é>x)`;
      const edit = {
        byte: Buffer.byteLength(prefix) + 1,
        deleteBytes: 2,
        insert: "",
      };
      const edited = `${prefix}é>x)`;
      assert.equal(applyEdits(source, [edit]).toString(), edited);
      const expected = parse(grammar, edited);
      assert.equal(expected.status, 0, expected.rows.join("\n"));
      assert.deepEqual(parse(grammar, source, [edit]), expected, source);
    }
  });
}

test("pcre2: verbose whitespace extends after an edit across two characters", () => {
  const source = "(?x) \u0084\u0085a";
  const edit = { byte: 6, deleteBytes: 2, insert: "" };
  const expected = parse(pcre2Grammar, "(?x) \u0085a");
  assert.equal(expected.status, 0, expected.rows.join("\n"));
  assert.deepEqual(parse(pcre2Grammar, source, [edit]), expected, source);
});

test("pcre2: inline option and capture changes survive edits and resets", () => {
  const noAutoCaptureGroupCount = 11;
  const branchResetRepetitions = 4;
  const cases = [
    ["(?x:a b)c d", { byte: 2, deleteBytes: 1, insert: "xx" }],
    [
      "(?n)(a)".repeat(noAutoCaptureGroupCount) + String.raw`\11`,
      { byte: 2, deleteBytes: 1, insert: "-n" },
    ],
    ["(?x)# a\nb c", { byte: 0, deleteBytes: 0, insert: "(*CR)" }],
    ["(?x)[a b] c", { byte: 2, deleteBytes: 1, insert: "xx" }],
    [String.raw`\Q(a)\E(b)\11`, { byte: 0, deleteBytes: 2, insert: "" }],
    [
      "(?|(a)|(b)(c))(d)".repeat(branchResetRepetitions) + String.raw`\11`,
      { byte: 2, deleteBytes: 1, insert: ":" },
    ],
    ["(?<x>a", { byte: 6, deleteBytes: 0, insert: ")" }],
  ];
  for (const [source, edit] of cases) {
    const expected = parse(pcre2Grammar, applyEdits(source, [edit]).toString());
    assert.equal(expected.status, 0, expected.rows.join("\n"));
    const actual = parse(pcre2Grammar, source, [edit]);
    assert.deepEqual(actual, expected, `${source}`);
  }
});

test("pcre2: inserting and undoing a start option changes which character ends a comment", () => {
  const source = "(?x)#a\0b\nc";
  const edited = "(*NUL)(?x)#a\0b\nc";
  const insert = { byte: 0, deleteBytes: 0, insert: "(*NUL)" };
  const undo = { byte: 0, deleteBytes: 6, insert: "" };
  const original = parse(pcre2Grammar, source);
  const changed = parse(pcre2Grammar, edited);
  assert.equal(original.status, 0);
  assert.equal(changed.status, 0);
  assert.deepEqual(parse(pcre2Grammar, source, [insert]), changed);
  assert.deepEqual(parse(pcre2Grammar, edited, [undo]), original);
  assert.deepEqual(parse(pcre2Grammar, source, [insert, undo]), original);
});

test("pcre2: branch reset restores capture numbers independently of inline flags", () => {
  const source = String.raw`()()()()()()()()()(?|(a)(b)(?n)|(c)\11)(d)\11`;
  const edited = String.raw`()()()()()()()()()(?:(a)(b)(?n)|(c)\11)(d)\11`;
  const replace = { byte: 20, deleteBytes: 1, insert: ":" };
  const undo = { byte: 20, deleteBytes: 1, insert: "|" };
  const original = parse(pcre2Grammar, source);
  const changed = parse(pcre2Grammar, edited);
  assert.equal(original.status, 0);
  assert.equal(changed.status, 0);
  const roles = [
    "non_capturing_group",
    "octal_escape",
    "numeric_backreference",
  ];
  assert.deepEqual(
    selectNodes(original, roles).map(([label]) => label),
    ["non_capturing_group", "octal_escape", "numeric_backreference"],
  );
  assert.deepEqual(
    selectNodes(changed, roles).map(([label]) => label),
    [
      "non_capturing_group",
      "non_capturing_group",
      "numeric_backreference",
      "numeric_backreference",
    ],
  );
  assert.deepEqual(parse(pcre2Grammar, source, [replace]), changed);
  assert.deepEqual(parse(pcre2Grammar, source, [replace, undo]), original);
});

test("pcre2: quoting and unquoting a class hyphen replaces the range and restores its endpoints", () => {
  const source = "[a-z]";
  const quoted = String.raw`[a\Q-\Ez]`;
  const quote = { byte: 2, deleteBytes: 1, insert: String.raw`\Q-\E` };
  const undo = { byte: 2, deleteBytes: 5, insert: "-" };
  const original = parse(pcre2Grammar, source);
  const changed = parse(pcre2Grammar, quoted);
  assert.equal(original.status, 0);
  assert.equal(changed.status, 0);
  assert.deepEqual(selectNodes(original, ["class_range"]), [
    ["class_range", "0:1-0:4", "character_class"],
  ]);
  assert.deepEqual(selectNodes(changed, ["class_range"]), []);
  assert.deepEqual(parse(pcre2Grammar, source, [quote]), changed);
  assert.deepEqual(parse(pcre2Grammar, source, [quote, undo]), original);
});
