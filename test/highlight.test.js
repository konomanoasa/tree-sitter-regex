import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { go_regex, lua_pattern } from "@konomanoasa/tree-sitter-regex";
import Parser from "tree-sitter";
import {
  createTreeSitter,
  grammars,
  packageName,
  root,
} from "../scripts/tree-sitter.js";
import { createParser } from "./support/parser.js";

const commandTimeoutMs = 60_000;
const firstThemeColor = 17;

function decodeEntities(text) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

function renderedCaptures(html, source) {
  const start = html.indexOf("<pre><code>");
  const end = html.indexOf("</code></pre>");
  assert.ok(start >= 0 && end >= start, html);
  const content = html.slice(start + "<pre><code>".length, end);
  const stack = [];
  const captures = [];
  let text = "";
  for (const part of content.matchAll(
    /<span class='([^']*)'>|<[/]span>|([^<]+)/g,
  )) {
    if (part[1] !== undefined) stack.push(part[1].replaceAll(" ", "."));
    else if (part[0] === "</span>") assert.notEqual(stack.pop(), undefined);
    else {
      const decoded = decodeEntities(part[2]);
      text += decoded;
      captures.push(
        ...Array(Buffer.byteLength(decoded)).fill(stack.at(-1) ?? ""),
      );
    }
  }
  assert.equal(stack.length, 0, "unclosed highlight span");
  assert.equal(
    text.replace(/\n$/, ""),
    source.replace(/\n$/, ""),
    "rendered source differs from the input",
  );
  return captures;
}

function createHighlighter({ directory, root, run, captureNames }) {
  const parserDirectory = join(directory, "parsers");
  mkdirSync(parserDirectory);
  symlinkSync(root, join(parserDirectory, "tree-sitter-test"), "junction");
  const configPath = join(directory, "highlight.json");
  const capturePath = join(directory, "captures.txt");
  writeFileSync(
    configPath,
    JSON.stringify({
      "parser-directories": [parserDirectory],
      theme: Object.fromEntries(
        captureNames.map((name, index) => [name, index + firstThemeColor]),
      ),
    }),
  );
  writeFileSync(capturePath, `${captureNames.join("\n")}\n`);

  return (scope, source, valid = true) => {
    const path = join(directory, "highlight.txt");
    writeFileSync(path, source);
    if (valid) {
      const parsed = run(["parse", "--cst", "--scope", scope, path]);
      assert.doesNotMatch(parsed, /^[0-9: \t-]+•/m, parsed);
    }
    const captures = renderedCaptures(
      run([
        "highlight",
        "--check",
        "--captures-path",
        capturePath,
        "--config-path",
        configPath,
        "--html",
        "--layout",
        "fragment",
        "--style",
        "classes",
        "--scope",
        scope,
        path,
      ]),
      source,
    );
    for (const capture of captures) {
      assert.ok(
        capture === "" || captureNames.includes(capture),
        `unexpected final capture: ${capture}`,
      );
    }
    return captures;
  };
}

function assertCaptures(source, actual, ranges) {
  const bytes = Buffer.from(source);
  const expected = Array(bytes.length).fill("");
  let previousEnd = 0;
  for (const [start, end, capture] of ranges) {
    assert.ok(
      Number.isSafeInteger(start) && start >= previousEnd,
      "expected ranges must be ordered and disjoint",
    );
    assert.ok(
      Number.isSafeInteger(end) && end > start && end <= bytes.length,
      "expected range exceeds source bytes",
    );
    expected.fill(capture, start, end);
    previousEnd = end;
  }
  for (const [index, byte] of bytes.entries()) {
    if (byte !== 0x0a)
      assert.equal(
        actual[index],
        expected[index],
        `byte ${index} in ${JSON.stringify(source)}`,
      );
  }
}

const captureNames = [
  "character.special",
  "comment",
  "keyword",
  "keyword.modifier",
  "label",
  "number",
  "operator",
  "punctuation.bracket",
  "punctuation.delimiter",
  "punctuation.special",
  "string",
  "string.escape",
  "string.regexp",
  "string.special.symbol",
];
let highlight;

let directory;
let runner;
before(() => {
  directory = mkdtempSync(join(tmpdir(), `${packageName}-highlight-`));
  runner = createTreeSitter();
  highlight = createHighlighter({
    directory,
    root,
    run: assertCommand,
    captureNames,
  });
});
after(() => {
  try {
    runner?.close();
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

function assertCommand(arguments_) {
  const result = runner.run(arguments_, {
    timeout: commandTimeoutMs,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stderr, /Non-standard highlight captures/);
  return result.stdout;
}

test("go_regex: standalone CRs have no capture while CRs inside escapes retain the leaf capture", () => {
  const parser = createParser(go_regex);
  const source = "a\r+\\r\\\rd\\x4\r1(\r?i:b)";
  const root = parser.parse(source).rootNode;
  assert.equal(root.hasError, false);
  const query = new Parser.Query(go_regex, go_regex.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .map(({ name, node }) => [node.startIndex, node.endIndex, name]),
    [
      [0, 1, "string.regexp"],
      [2, 3, "operator"],
      [3, 5, "string.escape"],
      [5, 8, "character.special"],
      [8, 10, "string.escape"],
      [10, 13, "string.escape"],
      [13, 14, "punctuation.bracket"],
      [15, 16, "punctuation.special"],
      [16, 17, "keyword.modifier"],
      [17, 18, "punctuation.delimiter"],
      [18, 19, "string.regexp"],
      [19, 20, "punctuation.bracket"],
    ],
  );
});

test("lua_pattern: repairing a balance delimiter restores both argument captures", () => {
  const parser = createParser(lua_pattern);
  const query = new Parser.Query(lua_pattern, lua_pattern.HIGHLIGHTS_QUERY);
  const broken = parser.parse("%b(");
  assert.ok(broken.rootNode.hasError);
  broken.edit({
    startIndex: 3,
    oldEndIndex: 3,
    newEndIndex: 4,
    startPosition: { row: 0, column: 3 },
    oldEndPosition: { row: 0, column: 3 },
    newEndPosition: { row: 0, column: 4 },
  });
  const repaired = parser.parse("%b()", broken).rootNode;
  assert.equal(repaired.hasError, false);
  assert.deepEqual(
    query.captures(repaired).map(({ name, node }) => [node.text, name]),
    [
      ["%b", "punctuation.special"],
      ["(", "string.regexp"],
      [")", "string.regexp"],
    ],
  );
});

const finalCaptureCases = [
  {
    name: "escapes are literal inside brackets and braces never introduce counts",
    languages: ["cmake_regex"],
    source: String.raw`\d\b\1[\d]a{2}`,
    captures: [
      [0, 6, "string.escape"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "string.regexp"],
      [9, 10, "punctuation.bracket"],
      [10, 14, "string.regexp"],
    ],
  },
  {
    name: "brackets and hyphens change role within a negated class",
    languages: ["cmake_regex"],
    source: "^([^]-a-]|.)+$",
    captures: [
      [0, 1, "operator"],
      [1, 3, "punctuation.bracket"],
      [3, 4, "operator"],
      [4, 5, "string.regexp"],
      [5, 6, "operator"],
      [6, 8, "string.regexp"],
      [8, 9, "punctuation.bracket"],
      [9, 10, "operator"],
      [10, 11, "character.special"],
      [11, 12, "punctuation.bracket"],
      [12, 14, "operator"],
    ],
  },
  {
    name: "lookahead operators and modifiers have distinct roles",
    languages: ["cpp_regex"],
    source: "(?=a)(?!b)(?:c)??",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "operator"],
      [3, 4, "string.regexp"],
      [4, 6, "punctuation.bracket"],
      [6, 7, "punctuation.special"],
      [7, 8, "operator"],
      [8, 9, "string.regexp"],
      [9, 11, "punctuation.bracket"],
      [11, 12, "punctuation.special"],
      [12, 13, "punctuation.delimiter"],
      [13, 14, "string.regexp"],
      [14, 15, "punctuation.bracket"],
      [15, 17, "operator"],
    ],
  },
  {
    name: "a question mark without an operand or group has no capture",
    languages: [
      "cpp_regex",
      "go_regex",
      "js_regex",
      "pcre2",
      "py_regex",
      "rs_regex",
    ],
    source: "?a",
    captures: [[1, 2, "string.regexp"]],
    valid: false,
  },
  {
    name: "an unfinished flag group keeps its introducer and flags",
    languages: ["go_regex", "js_regex", "pcre2", "py_regex", "rs_regex"],
    source: "(?i",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
    ],
    valid: false,
  },
  {
    name: "an unfinished group inside another group keeps its introducer",
    languages: [
      "cpp_regex",
      "go_regex",
      "js_regex",
      "pcre2",
      "py_regex",
      "rs_regex",
    ],
    source: "(a(?",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
    ],
    valid: false,
  },
  {
    name: "an unfinished group inside another escaped group keeps its introducer",
    languages: ["el_regex"],
    source: "\\(a\\(?",
    captures: [
      [0, 2, "punctuation.bracket"],
      [2, 3, "string.regexp"],
      [3, 5, "punctuation.bracket"],
      [5, 6, "punctuation.special"],
    ],
    valid: false,
  },
  {
    name: "an unfinished lookahead inside a group keeps its operator",
    languages: ["cpp_regex", "js_regex", "pcre2", "py_regex"],
    source: "(a(?=b",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "operator"],
      [5, 6, "string.regexp"],
    ],
    valid: false,
  },
  {
    name: "an unfinished name inside a group keeps its label",
    languages: ["go_regex", "pcre2", "rs_regex"],
    source: "(a(?<n",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "label"],
    ],
    valid: false,
  },
  {
    name: "an unfinished class name inside a group keeps its capture",
    languages: ["posix_ere"],
    source: "(a[[:al",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 4, "punctuation.bracket"],
      [4, 5, "punctuation.delimiter"],
      [5, 7, "character.special"],
    ],
    valid: false,
  },
  {
    name: "an unfinished flag group inside a group keeps its disabling operator",
    languages: ["go_regex", "js_regex", "pcre2", "py_regex", "rs_regex"],
    source: "(a(?i-",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "keyword.modifier"],
      [5, 6, "operator"],
    ],
    valid: false,
  },
  {
    name: "an unfinished comment inside a group is not a name",
    languages: ["pcre2", "py_regex"],
    source: "(a(?#b",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 6, "comment"],
    ],
    valid: false,
  },
  {
    name: "an unfinished condition inside a group keeps its group number",
    languages: ["pcre2", "py_regex"],
    source: "(a(?(1",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "string.special.symbol"],
    ],
    valid: false,
  },
  {
    name: "a name without a group end inside a group keeps its closing delimiter",
    languages: ["pcre2", "py_regex"],
    source: "(a(?P<n>",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 5, "punctuation.special"],
      [5, 6, "punctuation.bracket"],
      [6, 7, "label"],
      [7, 8, "punctuation.bracket"],
    ],
    valid: false,
  },
  {
    name: "an unfinished collating element inside a group keeps its delimiter",
    languages: ["cpp_regex", "posix_ere"],
    source: "(a[[.x",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 4, "punctuation.bracket"],
      [4, 5, "punctuation.delimiter"],
      [5, 6, "character.special"],
    ],
    valid: false,
  },
  {
    name: "an unfinished interval inside a group keeps its count",
    languages: ["cpp_regex", "posix_ere"],
    source: "(a{1,2",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "number"],
      [4, 5, "punctuation.delimiter"],
      [5, 6, "number"],
    ],
    valid: false,
  },
  {
    name: "an unfinished group number inside a group keeps its capture",
    languages: ["el_regex"],
    source: String.raw`\(a\(?1`,
    captures: [
      [0, 2, "punctuation.bracket"],
      [2, 3, "string.regexp"],
      [3, 5, "punctuation.bracket"],
      [5, 6, "punctuation.special"],
      [6, 7, "number"],
    ],
    valid: false,
  },
  {
    name: "an unfinished option value inside a group keeps its number",
    languages: ["pcre2"],
    source: "(a(*LIMIT_HEAP=4",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 14, "keyword.modifier"],
      [14, 15, "punctuation.delimiter"],
      [15, 16, "number"],
    ],
    valid: false,
  },
  {
    name: "an unfinished version condition inside a group keeps its operator and numbers",
    languages: ["pcre2"],
    source: "(a(?(VERSION>=10.5",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "punctuation.bracket"],
      [5, 12, "keyword"],
      [12, 14, "operator"],
      [14, 16, "number"],
      [16, 17, "punctuation.delimiter"],
      [17, 18, "number"],
    ],
    valid: false,
  },
  {
    name: "an unfinished returned group list keeps its group number",
    languages: ["pcre2"],
    source: "(a(?R(1",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "keyword"],
      [5, 6, "punctuation.bracket"],
      [6, 7, "label"],
    ],
    valid: false,
  },
  {
    name: "an unfinished property inside a group keeps its name and separator",
    languages: ["pcre2"],
    source: String.raw`(a\p{Script=`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 4, "character.special"],
      [4, 5, "punctuation.bracket"],
      [5, 11, "character.special"],
      [11, 12, "punctuation.delimiter"],
    ],
    valid: false,
  },
  {
    name: "an unfinished quote inside an extended class keeps its start",
    languages: ["pcre2"],
    source: String.raw`(?[[a]&\Q`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 4, "punctuation.bracket"],
      [4, 5, "string.regexp"],
      [5, 6, "punctuation.bracket"],
      [6, 7, "operator"],
      [7, 9, "punctuation.special"],
    ],
    valid: false,
  },
  {
    name: "an unfinished boundary name keeps its operator",
    languages: ["rs_regex"],
    source: String.raw`\b{st`,
    captures: [
      [0, 2, "operator"],
      [2, 3, "punctuation.bracket"],
      [3, 5, "operator"],
    ],
    valid: false,
  },
  {
    name: "a letter after an unsupported group introducer has no escape capture",
    languages: ["cpp_regex"],
    source: "(?i",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
    ],
    valid: false,
  },
  {
    name: "a letter in place of a count has no class name capture",
    languages: ["posix_ere"],
    source: "a{1,x}",
    captures: [
      [0, 1, "string.regexp"],
      [1, 2, "punctuation.bracket"],
      [2, 3, "number"],
      [3, 4, "punctuation.delimiter"],
      [5, 6, "punctuation.bracket"],
    ],
    valid: false,
  },
  {
    name: "an unfinished verb name has no label capture",
    languages: ["pcre2"],
    source: "(*SKI",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
    ],
    valid: false,
  },
  {
    name: "a digit outside groups, counts and references has no capture",
    languages: ["el_regex"],
    source: "\\)1",
    captures: [[0, 2, "punctuation.bracket"]],
    valid: false,
  },
  {
    name: "a digit after an unsupported backslash has no number capture",
    languages: ["rs_regex"],
    source: "\\1",
    captures: [],
    valid: false,
  },
  {
    name: "a hyphen outside classes and modifiers has no capture",
    languages: ["js_regex"],
    source: ")-",
    captures: [[0, 1, "punctuation.bracket"]],
    valid: false,
  },
  {
    name: "a number sign outside comments has no capture",
    languages: ["py_regex"],
    source: ")#",
    captures: [[0, 1, "punctuation.bracket"]],
    valid: false,
  },
  {
    name: "an unfinished atomic group keeps its operator",
    languages: ["pcre2", "py_regex"],
    source: "(?>",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "operator"],
    ],
    valid: false,
  },
  {
    name: "an unfinished callout string keeps its opening delimiter",
    languages: ["pcre2"],
    source: "(?C^a",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 3, "punctuation.special"],
      [3, 4, "punctuation.bracket"],
      [4, 5, "string"],
    ],
    valid: false,
  },
  {
    name: "verbose layout before a group introducer has no capture",
    languages: ["rs_regex"],
    source: "(?x)( ?i:a)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 5, "punctuation.bracket"],
      [6, 7, "punctuation.special"],
      [7, 8, "keyword.modifier"],
      [8, 9, "punctuation.delimiter"],
      [9, 10, "string.regexp"],
      [10, 11, "punctuation.bracket"],
    ],
  },
  {
    name: "bare parentheses are literals and escaped group delimiters are brackets",
    languages: ["el_regex"],
    source: "(a)\\(a\\)",
    captures: [
      [0, 3, "string.regexp"],
      [3, 5, "punctuation.bracket"],
      [5, 6, "string.regexp"],
      [6, 8, "punctuation.bracket"],
    ],
  },
  {
    name: "explicit group numbers, syntax codes and references have distinct captures",
    languages: ["el_regex"],
    source: "\\(?2:\\s-\\)\\2",
    captures: [
      [0, 2, "punctuation.bracket"],
      [2, 3, "punctuation.special"],
      [3, 4, "number"],
      [4, 5, "punctuation.delimiter"],
      [5, 8, "character.special"],
      [8, 10, "punctuation.bracket"],
      [10, 12, "string.special.symbol"],
    ],
  },
  {
    name: "names, flags and quantifiers keep their roles across a quoted plus",
    languages: ["go_regex"],
    source: String.raw`(?P<n>(?i-m:\Q+\E+)){1,2}?`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 3, "punctuation.special"],
      [3, 4, "punctuation.bracket"],
      [4, 5, "label"],
      [5, 7, "punctuation.bracket"],
      [7, 8, "punctuation.special"],
      [8, 9, "keyword.modifier"],
      [9, 10, "operator"],
      [10, 11, "keyword.modifier"],
      [11, 12, "punctuation.delimiter"],
      [12, 14, "punctuation.special"],
      [14, 15, "string.regexp"],
      [15, 17, "punctuation.special"],
      [17, 18, "operator"],
      [18, 21, "punctuation.bracket"],
      [21, 22, "number"],
      [22, 23, "punctuation.delimiter"],
      [23, 24, "number"],
      [24, 25, "punctuation.bracket"],
      [25, 26, "operator"],
    ],
  },
  {
    name: "ranges, literal hyphens and class negations use separate captures",
    languages: ["go_regex"],
    source: String.raw`[a-z-][[:^digit:]]\p{^Greek}`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "operator"],
      [3, 5, "string.regexp"],
      [5, 8, "punctuation.bracket"],
      [8, 9, "punctuation.delimiter"],
      [9, 10, "operator"],
      [10, 15, "character.special"],
      [15, 16, "punctuation.delimiter"],
      [16, 18, "punctuation.bracket"],
      [18, 20, "character.special"],
      [20, 21, "punctuation.bracket"],
      [21, 22, "operator"],
      [22, 27, "character.special"],
      [27, 28, "punctuation.bracket"],
    ],
  },
  {
    name: "control, hexadecimal and octal escapes retain both markers and digits",
    languages: ["go_regex"],
    source: String.raw`\r\d\x{41}\077`,
    captures: [
      [0, 2, "string.escape"],
      [2, 4, "character.special"],
      [4, 6, "string.escape"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "string.escape"],
      [9, 10, "punctuation.bracket"],
      [10, 14, "string.escape"],
    ],
  },
  {
    name: "boundaries and anchors surround wildcard and property captures",
    languages: ["go_regex"],
    source: String.raw`^\b.\PZ\z$`,
    captures: [
      [0, 3, "operator"],
      [3, 7, "character.special"],
      [7, 10, "operator"],
    ],
  },
  {
    name: "a property separator is distinct from its name and value",
    languages: ["pcre2", "rs_regex"],
    source: "\\p{Script=Greek}",
    captures: [
      [0, 2, "character.special"],
      [2, 3, "punctuation.bracket"],
      [3, 9, "character.special"],
      [9, 10, "punctuation.delimiter"],
      [10, 15, "character.special"],
      [15, 16, "punctuation.bracket"],
    ],
  },
  {
    name: "verbose hexadecimal escapes highlight only the argument fragments and introducer",
    languages: ["rs_regex"],
    source: "(?x)\\u00 41a",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.bracket"],
      [4, 8, "string.escape"],
      [9, 11, "string.escape"],
      [11, 12, "string.regexp"],
    ],
  },
  {
    name: "Rust verbose layout before a single property character keeps its own captures",
    languages: ["rs_regex"],
    source: "(?x)\\p#c\n1",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.bracket"],
      [4, 6, "character.special"],
      [6, 8, "comment"],
      [9, 10, "character.special"],
    ],
  },
  {
    name: "Rust verbose property inequality highlights both delimiters around a comment",
    languages: ["rs_regex"],
    source: "(?x)\\p{gc! #x\n=Lu}",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.bracket"],
      [4, 6, "character.special"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "character.special"],
      [9, 10, "punctuation.delimiter"],
      [11, 13, "comment"],
      [14, 15, "punctuation.delimiter"],
      [15, 17, "character.special"],
      [17, 18, "punctuation.bracket"],
    ],
  },
  {
    name: "Rust verbose class whitespace and literal whitespace retain distinct captures",
    languages: ["rs_regex"],
    source: "(?x:[a b])c d",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.delimiter"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "string.regexp"],
      [7, 8, "string.regexp"],
      [8, 10, "punctuation.bracket"],
      [10, 13, "string.regexp"],
    ],
  },
  {
    name: "Rust retains capture names, Unicode properties, set operators and comments",
    languages: ["rs_regex"],
    source: "(?x)(?<n>[\\pL&&a])#c",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 5, "punctuation.bracket"],
      [5, 6, "punctuation.special"],
      [6, 7, "punctuation.bracket"],
      [7, 8, "label"],
      [8, 10, "punctuation.bracket"],
      [10, 13, "character.special"],
      [13, 15, "operator"],
      [15, 16, "string.regexp"],
      [16, 18, "punctuation.bracket"],
      [18, 20, "comment"],
    ],
  },
  {
    name: "a match reset is an operator only outside quoted text",
    languages: ["pcre2"],
    source: String.raw`\K\Q\K\E`,
    captures: [
      [0, 2, "operator"],
      [2, 4, "punctuation.special"],
      [4, 6, "string.regexp"],
      [6, 8, "punctuation.special"],
    ],
  },
  {
    name: "relative references distinguish signs from backreference and subroutine numbers",
    languages: ["pcre2"],
    source: String.raw`\g{-12}(?+3)(?(-4)a)`,
    captures: [
      [0, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "operator"],
      [4, 6, "string.special.symbol"],
      [6, 8, "punctuation.bracket"],
      [8, 9, "punctuation.special"],
      [9, 10, "operator"],
      [10, 11, "label"],
      [11, 13, "punctuation.bracket"],
      [13, 14, "punctuation.special"],
      [14, 15, "punctuation.bracket"],
      [15, 16, "operator"],
      [16, 17, "string.special.symbol"],
      [17, 18, "punctuation.bracket"],
      [18, 19, "string.regexp"],
      [19, 20, "punctuation.bracket"],
    ],
  },
  {
    name: "callout numbers and quoted arguments have distinct captures",
    languages: ["pcre2"],
    source: '(?C42)(?C"42")',
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 3, "punctuation.special"],
      [3, 5, "number"],
      [5, 7, "punctuation.bracket"],
      [7, 9, "punctuation.special"],
      [9, 10, "punctuation.bracket"],
      [10, 12, "string"],
      [12, 14, "punctuation.bracket"],
    ],
  },
  {
    name: "UTF8 is one option name before a Unicode literal",
    languages: ["pcre2"],
    source: "(*UTF8)é",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 6, "keyword.modifier"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "string.regexp"],
    ],
  },
  {
    name: "option and verb introducers differ from repetition and value separators",
    languages: ["pcre2"],
    source: "(*UTF)(*LIMIT_MATCH=2)(*ACCEPT)*(*F)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 5, "keyword.modifier"],
      [5, 7, "punctuation.bracket"],
      [7, 8, "punctuation.special"],
      [8, 19, "keyword.modifier"],
      [19, 20, "punctuation.delimiter"],
      [20, 21, "number"],
      [21, 23, "punctuation.bracket"],
      [23, 24, "punctuation.special"],
      [24, 30, "keyword"],
      [30, 31, "punctuation.bracket"],
      [31, 32, "operator"],
      [32, 33, "punctuation.bracket"],
      [33, 34, "punctuation.special"],
      [34, 35, "keyword"],
      [35, 36, "punctuation.bracket"],
    ],
  },
  {
    name: "R condition names are labels while explicit recursion uses keywords",
    languages: ["pcre2"],
    source: "(?(R)a)(?R)(?(R&x)b)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "label"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "string.regexp"],
      [6, 8, "punctuation.bracket"],
      [8, 9, "punctuation.special"],
      [9, 10, "keyword"],
      [10, 12, "punctuation.bracket"],
      [12, 13, "punctuation.special"],
      [13, 14, "punctuation.bracket"],
      [14, 15, "keyword"],
      [15, 16, "operator"],
      [16, 17, "label"],
      [17, 18, "punctuation.bracket"],
      [18, 19, "string.regexp"],
      [19, 20, "punctuation.bracket"],
    ],
  },
  {
    name: "DEFINE and VERSION are keywords and version equality is an operator",
    languages: ["pcre2"],
    source: "(?(DEFINE)a)(?(VERSION=10)b)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 9, "keyword"],
      [9, 10, "punctuation.bracket"],
      [10, 11, "string.regexp"],
      [11, 13, "punctuation.bracket"],
      [13, 14, "punctuation.special"],
      [14, 15, "punctuation.bracket"],
      [15, 22, "keyword"],
      [22, 23, "operator"],
      [23, 25, "number"],
      [25, 26, "punctuation.bracket"],
      [26, 27, "string.regexp"],
      [27, 28, "punctuation.bracket"],
    ],
  },
  {
    name: "version separators differ from wildcard and literal dots",
    languages: ["pcre2"],
    source: "(?(VERSION>=10.50).|[.])",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 10, "keyword"],
      [10, 12, "operator"],
      [12, 14, "number"],
      [14, 15, "punctuation.delimiter"],
      [15, 17, "number"],
      [17, 18, "punctuation.bracket"],
      [18, 19, "character.special"],
      [19, 20, "operator"],
      [20, 21, "punctuation.bracket"],
      [21, 22, "string.regexp"],
      [22, 24, "punctuation.bracket"],
    ],
  },
  {
    name: "quantified escapes and boundaries leave property negation padding uncolored",
    languages: ["pcre2"],
    source: String.raw`\N{2}\p{_- ^Lu}[[:<:]]*`,
    captures: [
      [0, 2, "character.special"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "number"],
      [4, 5, "punctuation.bracket"],
      [5, 7, "character.special"],
      [7, 8, "punctuation.bracket"],
      [11, 12, "operator"],
      [12, 14, "character.special"],
      [14, 15, "punctuation.bracket"],
      [15, 23, "operator"],
    ],
  },
  {
    name: "class escapes are literals and Unicode escape padding is uncolored",
    languages: ["pcre2"],
    source: String.raw`[\g\k\N{U+ }]`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 7, "string.escape"],
      [7, 8, "punctuation.bracket"],
      [8, 10, "string.escape"],
      [11, 13, "punctuation.bracket"],
    ],
  },
  {
    name: "x after xx restores literal class whitespace highlighting",
    languages: ["pcre2"],
    source: "(?xx)(?x)[a b]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 4, "keyword.modifier"],
      [4, 6, "punctuation.bracket"],
      [6, 7, "punctuation.special"],
      [7, 8, "keyword.modifier"],
      [8, 10, "punctuation.bracket"],
      [10, 13, "string.regexp"],
      [13, 14, "punctuation.bracket"],
    ],
  },
  {
    name: "names and quote markers retain their leaf captures",
    languages: ["pcre2"],
    source: String.raw`(?<x>a)\k<x>\Q+\E`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "label"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "string.regexp"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "punctuation.special"],
      [9, 10, "punctuation.bracket"],
      [10, 11, "label"],
      [11, 12, "punctuation.bracket"],
      [12, 14, "punctuation.special"],
      [14, 15, "string.regexp"],
      [15, 17, "punctuation.special"],
    ],
  },
  {
    name: "extended layout leaves whitespace uncolored",
    languages: ["pcre2"],
    source: "(?xx)[a b] #z\n",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 4, "keyword.modifier"],
      [4, 6, "punctuation.bracket"],
      [6, 7, "string.regexp"],
      [8, 9, "string.regexp"],
      [9, 10, "punctuation.bracket"],
      [11, 13, "comment"],
    ],
  },
  {
    name: "anchors stay operators beside callout string delimiters",
    languages: ["pcre2"],
    source: "^a.$(?C$x$)",
    captures: [
      [0, 1, "operator"],
      [1, 2, "string.regexp"],
      [2, 3, "character.special"],
      [3, 4, "operator"],
      [4, 5, "punctuation.bracket"],
      [5, 7, "punctuation.special"],
      [7, 8, "punctuation.bracket"],
      [8, 9, "string"],
      [9, 11, "punctuation.bracket"],
    ],
  },
  {
    name: "comment group markers stay comments beside callout delimiters",
    languages: ["pcre2"],
    source: "a(?#c)(?C#d#)",
    captures: [
      [0, 1, "string.regexp"],
      [1, 2, "punctuation.bracket"],
      [2, 3, "punctuation.special"],
      [3, 5, "comment"],
      [5, 6, "punctuation.bracket"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "punctuation.special"],
      [9, 10, "punctuation.bracket"],
      [10, 11, "string"],
      [11, 13, "punctuation.bracket"],
    ],
  },
  {
    name: "alphabetic group stars are introducers while the non-atomic star is an operator",
    languages: ["pcre2"],
    source: ".(?*a)(*napla:b)",
    captures: [
      [0, 1, "character.special"],
      [1, 2, "punctuation.bracket"],
      [2, 3, "punctuation.special"],
      [3, 4, "operator"],
      [4, 5, "string.regexp"],
      [5, 7, "punctuation.bracket"],
      [7, 8, "punctuation.special"],
      [8, 13, "keyword"],
      [13, 14, "punctuation.delimiter"],
      [14, 15, "string.regexp"],
      [15, 16, "punctuation.bracket"],
    ],
  },
  {
    name: "anchors surround a repeated class",
    languages: ["lua_pattern"],
    source: "^%a+$",
    captures: [
      [0, 1, "operator"],
      [1, 3, "character.special"],
      [3, 5, "operator"],
    ],
  },
  {
    name: "a negated set keeps an initial bracket and an escaped f as members",
    languages: ["lua_pattern"],
    source: ".[^]%f]$x",
    captures: [
      [0, 1, "character.special"],
      [1, 2, "punctuation.bracket"],
      [2, 3, "operator"],
      [3, 4, "string.regexp"],
      [4, 6, "string.escape"],
      [6, 7, "punctuation.bracket"],
      [7, 9, "string.regexp"],
    ],
  },
  {
    name: "hyphens distinguish repetition, set members, ranges and escapes",
    languages: ["lua_pattern"],
    source: "a-[-][a-z]%-",
    captures: [
      [0, 1, "string.regexp"],
      [1, 2, "operator"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "string.regexp"],
      [4, 6, "punctuation.bracket"],
      [6, 7, "string.regexp"],
      [7, 8, "operator"],
      [8, 9, "string.regexp"],
      [9, 10, "punctuation.bracket"],
      [10, 12, "string.escape"],
    ],
  },
  {
    name: "balance arguments, position captures, frontiers and references have distinct owners",
    languages: ["lua_pattern"],
    source: "%b()()%f[%a]%1",
    captures: [
      [0, 2, "punctuation.special"],
      [2, 4, "string.regexp"],
      [4, 6, "punctuation.bracket"],
      [6, 8, "operator"],
      [8, 9, "punctuation.bracket"],
      [9, 11, "character.special"],
      [11, 12, "punctuation.bracket"],
      [12, 14, "string.special.symbol"],
    ],
  },
  {
    name: "HTML-sensitive Unicode literals retain source bytes and captures",
    languages: grammars.map(({ name }) => name),
    source: `é😀<&>"'`,
    captures: [[0, 11, "string.regexp"]],
  },

  {
    name: "empty patterns have no captures",
    languages: grammars
      .map(({ name }) => name)
      .filter((name) => name !== "posix_ere"),
    source: "",
    captures: [],
  },
  {
    name: "an empty regular expression has no captures",
    languages: ["posix_ere"],
    source: "",
    captures: [],
    valid: false,
  },
  {
    name: "UTF-8 characters and literal punctuation retain literal captures",
    languages: ["cpp_regex", "js_regex"],
    source: "é 😀-_,;:#",
    captures: [[0, 13, "string.regexp"]],
  },
  {
    name: "assertions differ from literal characters and wildcard",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`^a|.$\b\B`,
    captures: [
      [0, 1, "operator"],
      [1, 2, "string.regexp"],
      [2, 3, "operator"],
      [3, 4, "character.special"],
      [4, 9, "operator"],
    ],
  },
  {
    name: "group punctuation is split by role for all lookarounds",
    languages: ["js_regex"],
    source: "(a)(?:b)(?=c)(?!d)(?<=e)(?<!f)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 4, "punctuation.bracket"],
      [4, 5, "punctuation.special"],
      [5, 6, "punctuation.delimiter"],
      [6, 7, "string.regexp"],
      [7, 9, "punctuation.bracket"],
      [9, 10, "punctuation.special"],
      [10, 11, "operator"],
      [11, 12, "string.regexp"],
      [12, 14, "punctuation.bracket"],
      [14, 15, "punctuation.special"],
      [15, 16, "operator"],
      [16, 17, "string.regexp"],
      [17, 19, "punctuation.bracket"],
      [19, 20, "punctuation.special"],
      [20, 22, "operator"],
      [22, 23, "string.regexp"],
      [23, 25, "punctuation.bracket"],
      [25, 26, "punctuation.special"],
      [26, 28, "operator"],
      [28, 29, "string.regexp"],
      [29, 30, "punctuation.bracket"],
    ],
  },
  {
    name: "inline modifiers and quantifiers use their separate leaf roles",
    languages: ["js_regex"],
    source: "(?im-s:a+?b*?c??d{12,34}?e{2,}f{3})",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 4, "keyword.modifier"],
      [4, 5, "operator"],
      [5, 6, "keyword.modifier"],
      [6, 7, "punctuation.delimiter"],
      [7, 8, "string.regexp"],
      [8, 10, "operator"],
      [10, 11, "string.regexp"],
      [11, 13, "operator"],
      [13, 14, "string.regexp"],
      [14, 16, "operator"],
      [16, 17, "string.regexp"],
      [17, 18, "punctuation.bracket"],
      [18, 20, "number"],
      [20, 21, "punctuation.delimiter"],
      [21, 23, "number"],
      [23, 24, "punctuation.bracket"],
      [24, 25, "operator"],
      [25, 26, "string.regexp"],
      [26, 27, "punctuation.bracket"],
      [27, 28, "number"],
      [28, 29, "punctuation.delimiter"],
      [29, 30, "punctuation.bracket"],
      [30, 31, "string.regexp"],
      [31, 32, "punctuation.bracket"],
      [32, 33, "number"],
      [33, 35, "punctuation.bracket"],
    ],
  },
  {
    name: "named groups and references preserve escaped UTF-8 identifier leaves",
    languages: ["js_regex"],
    source: String.raw`(?<$_é\u0061>x)\k<$_é\u0061>`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 7, "label"],
      [7, 13, "string.escape"],
      [13, 14, "punctuation.bracket"],
      [14, 15, "string.regexp"],
      [15, 16, "punctuation.bracket"],
      [16, 18, "punctuation.special"],
      [18, 19, "punctuation.bracket"],
      [19, 23, "label"],
      [23, 29, "string.escape"],
      [29, 30, "punctuation.bracket"],
    ],
  },
  {
    name: "ordinary surrogate-pair name leaves retain labels before identifier validation",
    languages: ["js_regex"],
    source: String.raw`(?<😀𐐀>)\k<😀𐐀>`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 11, "label"],
      [11, 13, "punctuation.bracket"],
      [13, 15, "punctuation.special"],
      [15, 16, "punctuation.bracket"],
      [16, 24, "label"],
      [24, 25, "punctuation.bracket"],
    ],
  },
  {
    name: "braced Unicode identifier escapes retain their bracket captures",
    languages: ["js_regex"],
    source: String.raw`(?<\u{61}>x)\k<a>`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 5, "string.escape"],
      [5, 6, "punctuation.bracket"],
      [6, 8, "string.escape"],
      [8, 10, "punctuation.bracket"],
      [10, 11, "string.regexp"],
      [11, 12, "punctuation.bracket"],
      [12, 14, "punctuation.special"],
      [14, 15, "punctuation.bracket"],
      [15, 16, "label"],
      [16, 17, "punctuation.bracket"],
    ],
  },
  {
    name: "character escapes retain source leaves for prefixes and digits",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`\n\r\t\f\v\cA\0\x41\u0041\/`,
    captures: [[0, 27, "string.escape"]],
  },
  {
    name: "numeric backreferences use symbol captures",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`(a)\1`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 5, "string.special.symbol"],
    ],
  },
  {
    name: "escaped regex punctuation remains an escape",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`\^\$\.\*\+\?\(\)\[\]\{\}\|`,
    captures: [[0, 26, "string.escape"]],
  },
  {
    name: "classic classes separate range operators and backspace escape leaves",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`[a-z\d\b]`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "operator"],
      [3, 4, "string.regexp"],
      [4, 6, "character.special"],
      [6, 8, "string.escape"],
      [8, 9, "punctuation.bracket"],
    ],
  },
  {
    name: "all shorthand character classes keep special character captures",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`\d\D\s\S\w\W[\D\s\S\w\W]`,
    captures: [
      [0, 12, "character.special"],
      [12, 13, "punctuation.bracket"],
      [13, 23, "character.special"],
      [23, 24, "punctuation.bracket"],
    ],
  },
  {
    name: "classic class hyphens remain literal at both edges",
    languages: ["cpp_regex", "js_regex"],
    source: "[-a-]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 4, "string.regexp"],
      [4, 5, "punctuation.bracket"],
    ],
  },
  {
    name: "Annex B identity octal and literal fallback spellings differ",
    languages: ["js_regex"],
    source: String.raw`\8\11\c_\p{L}]}{`,
    captures: [
      [0, 5, "string.escape"],
      [5, 8, "string.regexp"],
      [8, 10, "string.escape"],
      [10, 16, "string.regexp"],
    ],
  },
  {
    name: "Annex B class control escapes include numeric and underscore payloads",
    languages: ["js_regex"],
    source: String.raw`[\c1\c_]`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 7, "string.escape"],
      [7, 8, "punctuation.bracket"],
    ],
  },
  {
    name: "Annex B reference markers without named groups are identity escapes",
    languages: ["js_regex"],
    source: String.raw`\k<a>`,
    captures: [
      [0, 2, "string.escape"],
      [2, 5, "string.regexp"],
    ],
  },
  {
    name: "Annex B invalid braced quantifiers keep structural token classifications",
    languages: ["js_regex"],
    source: "{2,1}a{2,1}",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "number"],
      [2, 3, "punctuation.delimiter"],
      [3, 4, "number"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "string.regexp"],
      [6, 7, "punctuation.bracket"],
      [7, 8, "number"],
      [8, 9, "punctuation.delimiter"],
      [9, 10, "number"],
      [10, 11, "punctuation.bracket"],
    ],
  },
  {
    name: "character class negation differs from a literal caret",
    languages: ["cpp_regex", "js_regex"],
    source: "[^^]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "operator"],
      [2, 3, "string.regexp"],
      [3, 4, "punctuation.bracket"],
    ],
  },
  {
    name: "multi-digit references classify the prefix and each decimal digit",
    languages: ["cpp_regex", "js_regex"],
    source: String.raw`()()()()()()()()()()\10`,
    captures: [
      [0, 20, "punctuation.bracket"],
      [20, 23, "string.special.symbol"],
    ],
  },
  {
    name: "Annex B literal backslashes in classes keep literal capture roles",
    languages: ["js_regex"],
    source: String.raw`[\c]`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 3, "string.regexp"],
      [3, 4, "punctuation.bracket"],
    ],
  },
  {
    name: "Annex B surrogate escapes remain separate fixed-width escapes",
    languages: ["js_regex"],
    source: String.raw`\uD83D\uDE00`,
    captures: [[0, 12, "string.escape"]],
  },
  {
    name: "Annex B quantifiable assertions distinguish introducer and quantifier",
    languages: ["js_regex"],
    source: "(?=a)?",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "operator"],
      [3, 4, "string.regexp"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "operator"],
    ],
  },
  {
    name: "ordinary characters retain literal punctuation and UTF-8 byte ranges",
    languages: ["py_regex"],
    source: "é -{}]:,#",
    captures: [[0, 10, "string.regexp"]],
  },
  {
    name: "wildcard, alternation, anchors and boundary escapes",
    languages: ["py_regex"],
    source: String.raw`^.|\b\B\A\z\Z$`,
    captures: [
      [0, 1, "operator"],
      [1, 2, "character.special"],
      [2, 14, "operator"],
    ],
  },
  {
    name: "character class negation, range and class escape",
    languages: ["py_regex"],
    source: String.raw`[^a-z\d\D\s\S\w\W]`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "operator"],
      [2, 3, "string.regexp"],
      [3, 4, "operator"],
      [4, 5, "string.regexp"],
      [5, 17, "character.special"],
      [17, 18, "punctuation.bracket"],
    ],
  },
  {
    name: "character class punctuation and whitespace remain literal",
    languages: ["py_regex"],
    source: "[.^$(){}|?*+ #-]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 15, "string.regexp"],
      [15, 16, "punctuation.bracket"],
    ],
  },
  {
    name: "leading closing bracket and trailing dash are class characters",
    languages: ["py_regex"],
    source: "[]-]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 3, "string.regexp"],
      [3, 4, "punctuation.bracket"],
    ],
  },
  {
    name: "backspace and split numeric escapes inside a character class",
    languages: ["py_regex"],
    source: String.raw`[\b\1\077\x41\N{SPACE}]`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 15, "string.escape"],
      [15, 16, "punctuation.bracket"],
      [16, 21, "string.escape"],
      [21, 23, "punctuation.bracket"],
    ],
  },
  {
    name: "literal and control escapes retain complete leaves",
    languages: ["py_regex"],
    source: "\\n\\a\\f\\r\\t\\v\\/\\#\\ \\\\",
    captures: [[0, 20, "string.escape"]],
  },
  {
    name: "hexadecimal, Unicode and named Unicode escapes split their payloads",
    languages: ["py_regex"],
    source: String.raw`\x41\u0041\U00000041\N{LATIN CAPITAL LETTER A}`,
    captures: [
      [0, 22, "string.escape"],
      [22, 23, "punctuation.bracket"],
      [23, 45, "string.escape"],
      [45, 46, "punctuation.bracket"],
    ],
  },
  {
    name: "octal escapes and numeric references classify each public leaf",
    languages: ["py_regex"],
    source: String.raw`\0\077\123\1\99`,
    captures: [
      [0, 10, "string.escape"],
      [10, 15, "string.special.symbol"],
    ],
  },
  {
    name: "capturing, non-capturing, lookaround and atomic groups separate marker roles",
    languages: ["py_regex"],
    source: "()(?:a)(?=b)(?!c)(?<=d)(?<!e)(?>f)",
    captures: [
      [0, 3, "punctuation.bracket"],
      [3, 4, "punctuation.special"],
      [4, 5, "punctuation.delimiter"],
      [5, 6, "string.regexp"],
      [6, 8, "punctuation.bracket"],
      [8, 9, "punctuation.special"],
      [9, 10, "operator"],
      [10, 11, "string.regexp"],
      [11, 13, "punctuation.bracket"],
      [13, 14, "punctuation.special"],
      [14, 15, "operator"],
      [15, 16, "string.regexp"],
      [16, 18, "punctuation.bracket"],
      [18, 19, "punctuation.special"],
      [19, 21, "operator"],
      [21, 22, "string.regexp"],
      [22, 24, "punctuation.bracket"],
      [24, 25, "punctuation.special"],
      [25, 27, "operator"],
      [27, 28, "string.regexp"],
      [28, 30, "punctuation.bracket"],
      [30, 31, "punctuation.special"],
      [31, 32, "operator"],
      [32, 33, "string.regexp"],
      [33, 34, "punctuation.bracket"],
    ],
  },
  {
    name: "named capture and reference preserve multibyte name ranges",
    languages: ["py_regex"],
    source: "(?P<é>a)(?P=é)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 3, "punctuation.special"],
      [3, 4, "punctuation.bracket"],
      [4, 6, "label"],
      [6, 7, "punctuation.bracket"],
      [7, 8, "string.regexp"],
      [8, 10, "punctuation.bracket"],
      [10, 12, "punctuation.special"],
      [12, 13, "operator"],
      [13, 15, "label"],
      [15, 16, "punctuation.bracket"],
    ],
  },
  {
    name: "conditional references distinguish numbers and names",
    languages: ["py_regex"],
    source: "(?(12)a|b)(?(name)c|d)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "punctuation.bracket"],
      [3, 5, "string.special.symbol"],
      [5, 6, "punctuation.bracket"],
      [6, 7, "string.regexp"],
      [7, 8, "operator"],
      [8, 9, "string.regexp"],
      [9, 11, "punctuation.bracket"],
      [11, 12, "punctuation.special"],
      [12, 13, "punctuation.bracket"],
      [13, 17, "label"],
      [17, 18, "punctuation.bracket"],
      [18, 19, "string.regexp"],
      [19, 20, "operator"],
      [20, 21, "string.regexp"],
      [21, 22, "punctuation.bracket"],
    ],
  },
  {
    name: "inline flags classify complete flag sets and disabling operators",
    languages: ["py_regex"],
    source: "(?im)(?ai-ms:a)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 4, "keyword.modifier"],
      [4, 6, "punctuation.bracket"],
      [6, 7, "punctuation.special"],
      [7, 9, "keyword.modifier"],
      [9, 10, "operator"],
      [10, 12, "keyword.modifier"],
      [12, 13, "punctuation.delimiter"],
      [13, 14, "string.regexp"],
      [14, 15, "punctuation.bracket"],
    ],
  },
  {
    name: "global verbose flags make subsequent layout and comments non-literal",
    languages: ["py_regex"],
    source: "(?imx) a # note\n b",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 5, "keyword.modifier"],
      [5, 6, "punctuation.bracket"],
      [7, 8, "string.regexp"],
      [9, 15, "comment"],
      [17, 18, "string.regexp"],
    ],
  },
  {
    name: "disabling verbose flags makes spaces and hash characters literal",
    languages: ["py_regex"],
    source: "(?-x: #)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "operator"],
      [3, 4, "keyword.modifier"],
      [4, 5, "punctuation.delimiter"],
      [5, 7, "string.regexp"],
      [7, 8, "punctuation.bracket"],
    ],
  },
  {
    name: "nested verbose scopes restore non-verbose outer layout",
    languages: ["py_regex"],
    source: "(?x:a (?-x: b#c) d # note\n e) f",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.delimiter"],
      [4, 5, "string.regexp"],
      [6, 7, "punctuation.bracket"],
      [7, 8, "punctuation.special"],
      [8, 9, "operator"],
      [9, 10, "keyword.modifier"],
      [10, 11, "punctuation.delimiter"],
      [11, 15, "string.regexp"],
      [15, 16, "punctuation.bracket"],
      [17, 18, "string.regexp"],
      [19, 25, "comment"],
      [27, 28, "string.regexp"],
      [28, 29, "punctuation.bracket"],
      [29, 31, "string.regexp"],
    ],
  },
  {
    name: "nested verbose scopes restore verbose outer layout",
    languages: ["py_regex"],
    source: "(?x)(?x:a (?-x: b#c) d # note\n e) f",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.bracket"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "punctuation.special"],
      [6, 7, "keyword.modifier"],
      [7, 8, "punctuation.delimiter"],
      [8, 9, "string.regexp"],
      [10, 11, "punctuation.bracket"],
      [11, 12, "punctuation.special"],
      [12, 13, "operator"],
      [13, 14, "keyword.modifier"],
      [14, 15, "punctuation.delimiter"],
      [15, 19, "string.regexp"],
      [19, 20, "punctuation.bracket"],
      [21, 22, "string.regexp"],
      [23, 29, "comment"],
      [31, 32, "string.regexp"],
      [32, 33, "punctuation.bracket"],
      [34, 35, "string.regexp"],
    ],
  },
  {
    name: "comment groups expose markers, content and brackets separately",
    languages: ["py_regex"],
    source: "(?#é)(?#)",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 5, "comment"],
      [5, 7, "punctuation.bracket"],
      [7, 8, "punctuation.special"],
      [8, 9, "comment"],
      [9, 10, "punctuation.bracket"],
    ],
  },
  {
    name: "verbose classes and escaped layout preserve literal roles",
    languages: ["py_regex"],
    source: String.raw`(?x)[ #] \#\  #é
`,
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.bracket"],
      [4, 5, "punctuation.bracket"],
      [5, 7, "string.regexp"],
      [7, 8, "punctuation.bracket"],
      [9, 13, "string.escape"],
      [14, 17, "comment"],
    ],
  },
  {
    name: "quantifiers separate operators, counts and interval punctuation",
    languages: ["py_regex"],
    source: "a*b+?c??d*+e{12}f{2,4}?g{,3}+h{,}",
    captures: [
      [0, 1, "string.regexp"],
      [1, 2, "operator"],
      [2, 3, "string.regexp"],
      [3, 5, "operator"],
      [5, 6, "string.regexp"],
      [6, 8, "operator"],
      [8, 9, "string.regexp"],
      [9, 11, "operator"],
      [11, 12, "string.regexp"],
      [12, 13, "punctuation.bracket"],
      [13, 15, "number"],
      [15, 16, "punctuation.bracket"],
      [16, 17, "string.regexp"],
      [17, 18, "punctuation.bracket"],
      [18, 19, "number"],
      [19, 20, "punctuation.delimiter"],
      [20, 21, "number"],
      [21, 22, "punctuation.bracket"],
      [22, 23, "operator"],
      [23, 24, "string.regexp"],
      [24, 25, "punctuation.bracket"],
      [25, 26, "punctuation.delimiter"],
      [26, 27, "number"],
      [27, 28, "punctuation.bracket"],
      [28, 29, "operator"],
      [29, 30, "string.regexp"],
      [30, 31, "punctuation.bracket"],
      [31, 32, "punctuation.delimiter"],
      [32, 33, "punctuation.bracket"],
    ],
  },
  {
    name: "verbose layout between operand and quantifier remains unhighlighted",
    languages: ["py_regex"],
    source: "(?x)a # repeat\n +?",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "punctuation.special"],
      [2, 3, "keyword.modifier"],
      [3, 4, "punctuation.bracket"],
      [4, 5, "string.regexp"],
      [6, 14, "comment"],
      [16, 18, "operator"],
    ],
  },
  {
    name: "expression operators differ from literal characters and the wildcard",
    languages: ["posix_ere"],
    source: "^a.$|b*c+d?",
    captures: [
      [0, 1, "operator"],
      [1, 2, "string.regexp"],
      [2, 3, "character.special"],
      [3, 5, "operator"],
      [5, 6, "string.regexp"],
      [6, 7, "operator"],
      [7, 8, "string.regexp"],
      [8, 9, "operator"],
      [9, 10, "string.regexp"],
      [10, 11, "operator"],
    ],
  },
  {
    name: "quoted characters are escapes",
    languages: ["cpp_regex", "posix_ere"],
    source: String.raw`\(\.\\`,
    captures: [[0, 6, "string.escape"]],
  },
  {
    name: "interval counts and the repetition modifier keep distinct roles",
    languages: ["cpp_regex", "posix_ere"],
    source: "a{1,2}?",
    captures: [
      [0, 1, "string.regexp"],
      [1, 2, "punctuation.bracket"],
      [2, 3, "number"],
      [3, 4, "punctuation.delimiter"],
      [4, 5, "number"],
      [5, 6, "punctuation.bracket"],
      [6, 7, "operator"],
    ],
  },
  {
    name: "groups own their delimiters",
    languages: ["cpp_regex", "posix_ere"],
    source: "(a|b)*",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "operator"],
      [3, 4, "string.regexp"],
      [4, 5, "punctuation.bracket"],
      [5, 6, "operator"],
    ],
  },
  {
    name: "bracket expressions separate literal hyphens from the range operator",
    languages: ["posix_ere"],
    source: "[^]a-z-]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "operator"],
      [2, 4, "string.regexp"],
      [4, 5, "operator"],
      [5, 6, "string.regexp"],
      [6, 7, "string.regexp"],
      [7, 8, "punctuation.bracket"],
    ],
  },
  {
    name: "compound bracket elements keep their delimiters and payload roles",
    languages: ["cpp_regex", "posix_ere"],
    source: "[[.ch.][=a=][:alpha:]]",
    captures: [
      [0, 2, "punctuation.bracket"],
      [2, 3, "punctuation.delimiter"],
      [3, 5, "character.special"],
      [5, 6, "punctuation.delimiter"],
      [6, 8, "punctuation.bracket"],
      [8, 9, "punctuation.delimiter"],
      [9, 10, "character.special"],
      [10, 11, "punctuation.delimiter"],
      [11, 13, "punctuation.bracket"],
      [13, 14, "punctuation.delimiter"],
      [14, 19, "character.special"],
      [19, 20, "punctuation.delimiter"],
      [20, 22, "punctuation.bracket"],
    ],
  },
  {
    name: "an unmatched closer retains its literal capture after a group",
    languages: ["posix_ere"],
    source: "(a))",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "punctuation.bracket"],
      [3, 4, "string.regexp"],
    ],
  },
  {
    name: "an opening bracket range endpoint retains its literal capture",
    languages: ["cpp_regex", "posix_ere"],
    source: "[a-[]",
    captures: [
      [0, 1, "punctuation.bracket"],
      [1, 2, "string.regexp"],
      [2, 3, "operator"],
      [3, 4, "string.regexp"],
      [4, 5, "punctuation.bracket"],
    ],
  },
  {
    name: "a collating symbol meta character retains its element capture",
    languages: ["posix_ere"],
    source: "[[.].]]",
    captures: [
      [0, 2, "punctuation.bracket"],
      [2, 3, "punctuation.delimiter"],
      [3, 4, "character.special"],
      [4, 5, "punctuation.delimiter"],
      [5, 7, "punctuation.bracket"],
    ],
  },
];

for (const {
  name,
  languages,
  source,
  captures,
  valid = true,
} of finalCaptureCases) {
  for (const language of languages) {
    const grammar = grammars.find(({ name }) => name === language);
    test(`${language}: ${name}`, () => {
      assertCaptures(source, highlight(grammar.scope, source, valid), captures);
    });
  }
}

for (const { language, source, start, expected } of [
  {
    language: "js_regex",
    source: "(?-i:a)",
    start: 2,
    expected: "operator",
  },
  {
    language: "pcre2",
    source: "(?=a)",
    start: 2,
    expected: "operator",
  },
  {
    language: "pcre2",
    source: String.raw`\k<n>`,
    start: 4,
    expected: "punctuation.bracket",
  },
]) {
  const { scope } = grammars.find(({ name }) => name === language);
  test(`${language}: a query limited to byte ${start} of ${source} keeps its capture`, () => {
    const path = join(directory, "query.txt");
    writeFileSync(path, source);
    const output = assertCommand([
      "query",
      "--captures",
      "--config-path",
      join(directory, "highlight.json"),
      "--scope",
      scope,
      "--byte-range",
      `${start}:${start + 1}`,
      join(root, language, "queries", "highlights.scm"),
      path,
    ]);
    assert.deepEqual(output.match(/(?<= - )[a-z.]+/g), [expected]);
  });
}

for (const grammar of grammars) {
  test(`${grammar.name}: incomplete patterns retain their source without error colors`, () => {
    const sources =
      grammar.name === "lua_pattern"
        ? ["(", "[a", "a%", "%b(", "%f"]
        : ["(", "[a", "a\\", "(?<"];
    for (const source of sources) {
      highlight(grammar.scope, source, false);
    }
  });
}
