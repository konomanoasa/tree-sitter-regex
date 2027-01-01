import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
import { grammars, root } from "../scripts/tree-sitter.js";
import { parseCst, selectNodes } from "./support/cst.js";
import {
  createParser,
  parse,
  pcre2Grammar,
  pyRegexGrammar,
} from "./support/parser.js";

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

test("regex: an error marker does not make the next sibling a child of ERROR", () => {
  const rows = [
    "0:0 - 0:3   •pattern",
    "0:0 - 0:1     •ERROR",
    '0:0 - 0:1        "*"',
    "0:1 - 0:3      body: alternation",
    "0:1 - 0:3        concatenation",
    "0:1 - 0:3          literal_character `é`",
  ];
  assert.deepEqual(selectNodes({ rows }, ['"*"', "body: alternation"]), [
    ['"*"', "0:0-0:1", "ERROR"],
    ["body: alternation", "0:1-0:3", "pattern"],
  ]);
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

test("regex: an incomplete name or number leaves an error or missing node", () => {
  for (const { language, source } of [
    { language: js_regex, source: "(?<>)" },
    { language: pcre2, source: "a\\g" },
  ]) {
    const nodes = [createParser(language).parse(source).rootNode];
    for (const node of nodes) nodes.push(...node.children);
    assert.ok(
      nodes.some((node) => node.isError || node.isMissing),
      source,
    );
  }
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

const corpusSources = new Map(grammars.map(({ name }) => [name, []]));
for (const file of readdirSync(join(root, "test", "corpus")).sort()) {
  if (!file.endsWith(".txt")) continue;
  const cases = parseCorpus(
    readFileSync(join(root, "test", "corpus", file), "utf8"),
  );
  for (const { name, languages, source } of cases) {
    for (const language of languages) {
      const grammar = grammars.find(({ name }) => name === language);
      assert.ok(grammar, `${file}: unknown language ${language}`);
      corpusSources.get(language).push(source);
      test(`${language}: corpus source bounds and fresh determinism: ${file}: ${name}`, () => {
        const first = parse(grammar, source);
        assert.deepEqual(parse(grammar, source), first);
      });
    }
  }
}

for (const [name, language] of Object.entries({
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
})) {
  test(`${name}: field lookups return the first direct child with the field and ignore the fields of a child`, () => {
    const fields = new Set(
      language.nodeTypeInfo.flatMap((info) =>
        "fields" in info ? Object.keys(info.fields) : [],
      ),
    );
    const parser = createParser(language);
    for (const source of corpusSources.get(name)) {
      const nodes = [parser.parse(source).rootNode];
      if (nodes[0].hasError) continue;
      for (const node of nodes) {
        nodes.push(...node.children);
        for (const field of fields) {
          const direct = node.children.find(
            (_, index) => node.fieldNameForChild(index) === field,
          );
          assert.equal(
            node.childForFieldName(field)?.id,
            direct?.id,
            `${node.type}.${field} in ${JSON.stringify(source)}`,
          );
        }
      }
    }
  });
}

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

test("pcre2: names and decimal numbers are public terminal nodes", () => {
  const types = ["condition_name", "decimal_digits", "group_name"];
  assert.deepEqual(
    publicSchema(pcre2Grammar).filter(({ type }) => types.includes(type)),
    types.map((type) => ({ named: true, type })),
  );
});
