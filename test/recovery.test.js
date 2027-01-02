import assert from "node:assert/strict";
import { test } from "node:test";
import { grammars } from "../scripts/tree-sitter.js";
import { selectNodes } from "./support/cst.js";
import { applyEdits, parse } from "./support/parser.js";

function checkEdit(
  language,
  { prefix, remove = "", insert = "", suffix = "", recovery = true },
  inspect,
) {
  const grammar = grammars.find(({ name }) => name === language);
  assert.ok(grammar, language);
  const source = prefix + remove + suffix;
  const damaged = prefix + insert + suffix;
  const byte = Buffer.byteLength(prefix);
  const edit = { byte, deleteBytes: Buffer.byteLength(remove), insert };
  const repair = {
    byte,
    deleteBytes: Buffer.byteLength(insert),
    insert: remove,
  };
  assert.equal(applyEdits(source, [edit]).toString(), damaged);
  assert.equal(applyEdits(damaged, [repair]).toString(), source);

  const original = parse(grammar, source);
  assert.equal(original.status, 0, source);
  const fresh = parse(grammar, damaged);
  assert.deepEqual(parse(grammar, damaged), fresh, damaged);
  const incremental = parse(grammar, source, [edit]);
  if (!recovery) assert.deepEqual(incremental, fresh, damaged);
  for (const { stage, result } of [
    { stage: "fresh", result: fresh },
    { stage: "incremental", result: incremental },
  ]) {
    const message = `${stage}: ${damaged}\n${result.rows.join("\n")}`;
    assert.equal(result.status, recovery ? 1 : 0, message);
    assert.equal(result.recovery, recovery, message);
    inspect(result, message);
  }
  assert.deepEqual(parse(grammar, damaged, [repair]), original, "repair");
  assert.deepEqual(parse(grammar, source, [edit, repair]), original, "undo");
}

function branchKind(language) {
  if (language === "posix_ere") return ["ere_branch", "extended_reg_exp"];
  if (language === "cpp_regex" || language === "js_regex")
    return ["alternative", "pattern/body: disjunction"];
  return ["concatenation", "pattern/body: alternation"];
}

function ownerOf(result, label, start, end) {
  const nodes = selectNodes(result, [label], (path) => path.join("/"));
  return nodes.find(([, range]) => range === `0:${start}-0:${end}`)?.[2];
}

for (const [language, insert, operand, kind] of [
  ["cmake_regex", "*", "^", "anchor `^`"],
  ["cmake_regex", "*", "]", "literal_character `]`"],
  ["cmake_regex", "*", "é", "literal_character `é`"],
  ["cmake_regex", "*", "\\d", "literal_escape `\\\\d`"],
  ["cpp_regex", "*", "i", "source_character `i`"],
  ["el_regex", "\\)", "é", "literal_character `é`"],
  ["go_regex", "*", "1", "literal_character `1`"],
  ["go_regex", "*", "é", "literal_character `é`"],
  ["js_regex", "*", "\\x41", "hex_escape_sequence"],
  ["pcre2", "*", "é", "literal_character `é`"],
  ["posix_ere", "*", "é", "ordinary_character `é`"],
  ["py_regex", "*", "\\b", "word_boundary_escape `\\\\b`"],
  ["py_regex", "*", "\\01", "octal_escape"],
  ["py_regex", "*", "é", "literal_character `é`"],
  ["rs_regex", "*", "#", "literal_character `#`"],
  ["rs_regex", "*", "é", "literal_character `é`"],
  ["rs_regex", "\\", "é", "literal_character `é`"],
  ["rs_regex", "\\1", "(x)", "capturing_group"],
  ["rs_regex", "\\1", "[x]", "character_class"],
]) {
  test(`${language}: ${insert} leaves ${operand} and both later branches at the top level`, () => {
    const bar = language === "el_regex" ? "\\|" : "|";
    const prefix = `a${bar}`;
    const suffix = `${operand}${bar}b${bar}c`;
    const [branch, outer] = branchKind(language);
    const start = Buffer.byteLength(prefix + insert);
    const end = start + Buffer.byteLength(operand);
    const b = end + bar.length;
    const c = b + 1 + bar.length;
    checkEdit(language, { prefix, insert, suffix }, (result, message) => {
      const first = ownerOf(result, branch, 0, 1);
      if (language === "el_regex")
        assert.ok(first?.startsWith("pattern/"), message);
      else assert.equal(first, outer, message);
      const operandOwner = ownerOf(result, kind, start, end);
      assert.ok(operandOwner?.startsWith(`${outer}/${branch}`), message);
      assert.doesNotMatch(operandOwner, /ERROR/, message);
      for (const [from, to] of [
        [start, end],
        [b, b + 1],
        [c, c + 1],
      ])
        assert.equal(ownerOf(result, branch, from, to), outer, message);
    });
  });
}

for (const { name: language } of grammars) {
  if (language === "lua_pattern") continue;
  const backslash = language === "el_regex" ? "\\" : "";
  const bar = `${backslash}|`;
  const [branch, outer] = branchKind(language);
  const suffix = `${bar}b${bar}c`;
  for (const [name, opening, remove] of [
    ["group", `${backslash}(`, `${backslash})`],
    ["character class", "[", "]"],
  ]) {
    test(`${language}: an unclosed ${name} keeps the first branch and repairs exactly`, () => {
      const prefix = `a${bar}${opening}x`;
      const b = prefix.length + bar.length;
      const c = b + 1 + bar.length;
      checkEdit(language, { prefix, remove, suffix }, (result, message) => {
        assert.equal(ownerOf(result, branch, 0, 1), outer, message);
        const owners = [b, c].map((offset) =>
          ownerOf(result, branch, offset, offset + 1),
        );
        if (owners.every((owner) => owner === outer)) return;
        if (name === "character class") {
          const kind =
            language === "posix_ere" ? "bracket_expression" : "character_class";
          const owner = ownerOf(result, kind, 1 + bar.length, c + 1);
          assert.ok(owner?.startsWith(`${outer}/`), message);
          assert.doesNotMatch(owner, /ERROR/, message);
          return;
        }
        for (const owner of owners) {
          assert.ok(owner === outer || owner?.startsWith(`${outer}/`), message);
          assert.doesNotMatch(owner, /ERROR/, message);
        }
      });
    });
  }
}

for (const [prefix, remove, kind, owner] of [
  ["a(x", ")", "pattern_item", "body: pattern"],
  ["a[x", "]", "set_character", "character_set"],
  ["a%f[x", "]", "set_character", "set: character_set"],
  ["a%f", "[x]", "pattern_item", "pattern"],
]) {
  test(`lua_pattern: removing ${remove} after ${prefix} preserves the first item and repairs exactly`, () => {
    checkEdit(
      "lua_pattern",
      { prefix, remove, suffix: "bc" },
      (result, message) => {
        assert.equal(ownerOf(result, "pattern_item", 0, 1), "pattern", message);
        for (const [index, letter] of ["b", "c"].entries()) {
          const start = prefix.length + index;
          const label =
            kind === "pattern_item" ? kind : `set_character \`${letter}\``;
          const path = ownerOf(result, label, start, start + 1);
          assert.equal(path?.split("/").at(-1), owner, message);
        }
      },
    );
  });
}

for (const operand of ["1", "-", "]", "^", "é"]) {
  test(`lua_pattern: a stray ) leaves ${operand} and the items around it at the top level`, () => {
    const start = 3;
    const end = start + Buffer.byteLength(operand);
    checkEdit(
      "lua_pattern",
      { prefix: "a+", insert: ")", suffix: `${operand}bc` },
      (result, message) => {
        assert.equal(
          ownerOf(result, `literal_character \`${operand}\``, start, end),
          "pattern/pattern_item/operand: character_class",
          message,
        );
        for (const [from, to] of [
          [0, 2],
          [start, end],
          [end, end + 1],
          [end + 1, end + 2],
        ])
          assert.equal(
            ownerOf(result, "pattern_item", from, to),
            "pattern",
            message,
          );
      },
    );
  });
}

test("lua_pattern: an incomplete balance pair preserves the opening argument", () => {
  checkEdit(
    "lua_pattern",
    { prefix: "a%b(", remove: ")" },
    (result, message) => {
      assert.equal(ownerOf(result, "pattern_item", 0, 1), "pattern", message);
      assert.equal(
        ownerOf(result, "opening: balance_character `(`", 3, 4),
        "pattern/pattern_item/balanced_match",
        message,
      );
    },
  );
});

test("lua_pattern: deleting a balance delimiter consumes the next character as its replacement", () => {
  checkEdit(
    "lua_pattern",
    { prefix: "a%b(", remove: ")", suffix: "bc", recovery: false },
    (result, message) => {
      assert.equal(
        ownerOf(result, "closing: balance_character `b`", 4, 5),
        "pattern/pattern_item/balanced_match",
        message,
      );
      assert.equal(ownerOf(result, "pattern_item", 5, 6), "pattern", message);
    },
  );
});

test("rs_regex: two missing flag group closers leave the first branch outside ERROR", () => {
  const edit = { prefix: "a|(?x:(?i:x", remove: "))", suffix: "|b|c" };
  const [branch, outer] = branchKind("rs_regex");
  checkEdit("rs_regex", edit, (result, message) => {
    assert.equal(ownerOf(result, branch, 0, 1), outer, message);
    for (const offset of [10, 12, 14]) {
      assert.ok(ownerOf(result, branch, offset, offset + 1), message);
    }
  });
});

for (const language of ["go_regex", "pcre2"]) {
  test(`${language}: a quote extending to EOF makes both later bars literal`, () => {
    const edit = {
      prefix: "a|\\Qx",
      remove: "\\E",
      suffix: "|b|c",
      recovery: false,
    };
    const bar = "literal_character `|`";
    checkEdit(language, edit, (result, message) => {
      assert.deepEqual(
        selectNodes(result, [bar]),
        [
          [bar, "0:5-0:6", "concatenation"],
          [bar, "0:7-0:8", "concatenation"],
        ],
        message,
      );
    });
  });
}

for (const [name, prefix, remove] of [
  ["count", "a|x{2", "}"],
  ["group name", "a|(?<", "n>x)"],
]) {
  test(`rs_regex: a class opener in a ${name} retains the first branch and the trailing characters`, () => {
    const edit = { prefix, remove, insert: "[", suffix: "|b|c" };
    const [branch, outer] = branchKind("rs_regex");
    checkEdit("rs_regex", edit, (result, message) => {
      const first = ownerOf(result, branch, 0, 1);
      if (name === "count") assert.equal(first, outer, message);
      else assert.ok(first, message);
      for (const { letter, start } of [
        { letter: "b", start: 7 },
        { letter: "c", start: 9 },
      ]) {
        const owner = ownerOf(result, branch, start, start + 1);
        if (owner?.startsWith(outer) && !owner.includes("ERROR")) continue;
        const label = `class_character \`${letter}\``;
        assert.ok(ownerOf(result, label, start, start + 1), message);
      }
    });
  });
}

test("cmake_regex: an undecodable byte preserves the class and its following literal", () => {
  const grammar = grammars.find(({ name }) => name === "cmake_regex");
  assert.ok(grammar);
  const source = "[aébc]d";
  const original = parse(grammar, source);
  assert.equal(original.status, 0);
  const cut = { byte: 3, deleteBytes: 1, insert: "" };
  const repair = { byte: 2, deleteBytes: 1, insert: "é" };
  const split = Buffer.from("[a\xc3bc]d", "latin1");
  assert.deepEqual(applyEdits(source, [cut]), split);
  const expected = [
    ["character_class", "0:0-0:6", "concatenation"],
    ["class_character `a`", "0:1-0:2", "character_class"],
    ["class_character `b`", "0:3-0:4", "character_class"],
    ["class_character `c`", "0:4-0:5", "character_class"],
    ['"]"', "0:5-0:6", "character_class"],
    ["literal_character `d`", "0:6-0:7", "concatenation"],
  ];
  const labels = expected.map(([label]) => label);
  function inspect(result) {
    assert.equal(result.recovery, true);
    assert.deepEqual(selectNodes(result, labels), expected);
  }
  for (const damaged of [Buffer.from("[a\xffbc]d", "latin1"), split]) {
    const fresh = parse(grammar, damaged);
    assert.deepEqual(parse(grammar, damaged), fresh);
    inspect(fresh);
    assert.deepEqual(parse(grammar, damaged, [repair]), original);
  }
  inspect(parse(grammar, source, [cut]));
  assert.deepEqual(parse(grammar, source, [cut, repair]), original);
});

for (const { name, language, edit, expected } of [
  {
    name: "an invalid hex escape leaves the quoted delimiters inside the group",
    language: "pcre2",
    edit: { prefix: "(a\\x", remove: "41", insert: "G", suffix: "\\Q)|b\\E)c" },
    expected: [
      ["literal_character `)`", "0:7-0:8", "concatenation"],
      ["literal_character `|`", "0:8-0:9", "concatenation"],
      ['")"', "0:12-0:13", "capturing_group"],
      ["literal_character `c`", "0:13-0:14", "concatenation"],
    ],
  },
  {
    name: "an invalid hex escape leaves the class delimiters inside the class",
    language: "pcre2",
    edit: { prefix: "([a\\x", remove: "41", insert: "G", suffix: ")|x])b" },
    expected: [
      ["class_character `)`", "0:6-0:7", "character_class"],
      ["class_character `|`", "0:7-0:8", "character_class"],
      ['"]"', "0:9-0:10", "character_class"],
      ['")"', "0:10-0:11", "capturing_group"],
      ["literal_character `b`", "0:11-0:12", "concatenation"],
    ],
  },
  {
    name: "a repeated star preserves a comment and both real closers",
    language: "pcre2",
    edit: { prefix: "(a*", insert: "*", suffix: "(?#|)b)c" },
    expected: [
      ["comment_content `|`", "0:7-0:8", "comment_group"],
      ['")"', "0:8-0:9", "comment_group"],
      ['")"', "0:10-0:11", "capturing_group"],
      ["literal_character `c`", "0:11-0:12", "concatenation"],
    ],
  },
  {
    name: "a broken count preserves escapes and the end of verbose mode",
    language: "rs_regex",
    edit: { prefix: "(?x:a{", remove: "2}", suffix: "\\)\\# ) b" },
    expected: [
      ["literal_escape `\\\\)`", "0:6-0:8", "concatenation"],
      ["literal_escape `\\\\#`", "0:8-0:10", "concatenation"],
      ["verbose_whitespace ` `", "0:10-0:11", "scoped_flags_group"],
      ['")"', "0:11-0:12", "scoped_flags_group"],
      ["literal_character ` `", "0:12-0:13", "concatenation"],
    ],
  },
]) {
  test(`${language}: ${name}`, () => {
    const labels = expected.map(([label]) => label);
    checkEdit(language, edit, (result, message) => {
      assert.deepEqual(selectNodes(result, labels), expected, message);
    });
  });
}

for (const { language, lead = "", partial, remove, marker, construct } of [
  {
    language: "js_regex",
    lead: "(?<n>a)",
    partial: "\\k",
    remove: "<n>",
    marker: '"\\\\k"',
  },
  {
    language: "pcre2",
    partial: "\\p{Script=",
    remove: "Greek}",
    marker: "property_escape `\\\\p`",
  },
  {
    language: "pcre2",
    partial: "\\p{Script=G",
    remove: "reek}",
    marker: "property_escape `\\\\p`",
    construct: "unicode_property",
  },
  {
    language: "rs_regex",
    partial: "\\b{st",
    remove: "art}",
    marker: '"\\\\b"',
    construct: "word_boundary",
  },
]) {
  for (const grouped of [false, true]) {
    const start = (grouped ? "a|(x" : "a|") + lead;
    const edit = {
      prefix: start + partial,
      remove: remove + (grouped ? ")" : ""),
    };
    test(`${language}: truncation at ${edit.prefix} preserves ${marker}`, () => {
      const offset = Buffer.byteLength(start);
      const [branch, outer] = branchKind(language);
      checkEdit(language, edit, (result, message) => {
        const first = ownerOf(result, branch, 0, 1);
        if (grouped && language === "js_regex") assert.ok(first, message);
        else assert.equal(first, outer, message);
        assert.ok(ownerOf(result, marker, offset, offset + 2), message);
        if (language === "pcre2") {
          const name = "property_name `Script`";
          const parts = selectNodes(result, [name, `name: ${name}`, '"="']);
          assert.deepEqual(
            parts.map(([, range]) => range),
            [
              `0:${offset + 3}-0:${offset + 9}`,
              `0:${offset + 9}-0:${offset + 10}`,
            ],
            message,
          );
        }
        if (!grouped && construct) {
          const end = Buffer.byteLength(edit.prefix);
          assert.ok(ownerOf(result, construct, offset, end), message);
        }
      });
    });
  }
}
