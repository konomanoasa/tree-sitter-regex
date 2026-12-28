import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTreeSitter } from "../scripts/tree-sitter.js";
import { pcre2NameDigits, pcre2NameStart } from "../unicode/characters.js";
import data from "../unicode/properties.json" with { type: "json" };
import { characterClass } from "../unicode/ranges.js";
import {
  assertLicenses,
  configuration,
  execute,
  referencePlatform,
  root,
  unpackNpmArchive,
} from "./support/build.js";

const commandTimeoutMs = 60_000;

test("npm metadata matches the grammar, lockfile and license", {
  skip: !referencePlatform,
}, () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const lock = JSON.parse(
    readFileSync(join(root, "package-lock.json"), "utf8"),
  );
  const { metadata } = configuration;
  assert.equal(pkg.name, "@konomanoasa/tree-sitter-regex");
  for (const key of ["version", "description", "license"])
    assert.equal(pkg[key], metadata[key], key);
  assert.equal(pkg.repository, `git+${metadata.links.repository}.git`);
  assert.equal(lock.packages[""].name, pkg.name);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.ok(
    readFileSync(join(root, "LICENSE"), "utf8").startsWith(
      `${pkg.license} License`,
    ),
  );
  assert.deepEqual(configuration.bindings, {
    c: true,
    go: true,
    node: true,
    python: true,
    rust: true,
    swift: true,
  });
});

test("grammar names, scopes, paths and file types match the supported languages", () => {
  assert.deepEqual(
    configuration.grammars.map(
      ({ name, scope, path, "file-types": fileTypes }) => [
        name,
        scope,
        path,
        fileTypes,
      ],
    ),
    [
      ["el_regex", "source.regexp.elisp", "el_regex", undefined],
      ["go_regex", "source.regexp.go", "go_regex", undefined],
      ["js_regex", "source.regexp.javascript", "js_regex", undefined],
      ["pcre2", "source.regexp.pcre2", "pcre2", undefined],
      ["posix_ere", "source.regexp.posix", "posix_ere", undefined],
      ["py_regex", "source.regexp.python", "py_regex", undefined],
      ["rs_regex", "source.regexp.rust", "rs_regex", undefined],
    ],
  );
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

test("each grammar has its own highlight query and matching Swift resource", () => {
  for (const { name, path, highlights } of configuration.grammars) {
    assert.equal(highlights, posix.join(path, "queries/highlights.scm"));
    assert.deepEqual(
      readFileSync(
        join(root, "bindings/swift/queries", name, "highlights.scm"),
      ),
      readFileSync(join(root, highlights)),
    );
  }
});

function checkGenerated(directory, expectedStatus) {
  return execute(
    process.execPath,
    ["scripts/check-generated.js"],
    directory,
    expectedStatus,
  ).stderr;
}

test("generation reports stale, missing and extra files without rewriting them", {
  skip: !referencePlatform,
}, () => {
  const cache = join(root, "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  using scratch = mkdtempDisposableSync(join(cache, "generated-check-"));
  const directory = scratch.path;
  const paths = new Set([
    "bindings/swift/queries",
    "package.json",
    "scripts",
    "tree-sitter.json",
  ]);
  for (const {
    path,
    highlights,
    "external-files": files,
  } of configuration.grammars) {
    paths.add(highlights);
    paths.add(join(path, "grammar.js"));
    paths.add(join(path, "src"));
    for (const file of files) paths.add(file);
  }
  for (const path of paths)
    cpSync(join(root, path), join(directory, path), { recursive: true });

  checkGenerated(directory, 0);

  const staleFiles = configuration.grammars.flatMap(({ path }) =>
    ["node-types.json", "tokens.h"].map((file) => join(path, "src", file)),
  );
  const missingFiles = configuration.grammars.map(({ path }) =>
    join(path, "src", "parser.c"),
  );
  const swift = join("bindings", "swift", "queries");
  const [first, second] = configuration.grammars;
  staleFiles.push(join(swift, first.name, "highlights.scm"));
  missingFiles.push(join(swift, second.name, "highlights.scm"));
  const extra = join(swift, "extra.scm");
  writeFileSync(join(directory, extra), "(unexpected)\n");
  for (const file of staleFiles) appendFileSync(join(directory, file), "\n");
  for (const file of missingFiles) rmSync(join(directory, file));

  const diagnostic = checkGenerated(directory, 1);
  assert.ok(diagnostic.includes(extra), diagnostic);
  assert.ok(existsSync(join(directory, extra)));
  for (const file of staleFiles) {
    assert.ok(diagnostic.includes(file), diagnostic);
    assert.equal(
      readFileSync(join(directory, file), "utf8"),
      `${readFileSync(join(root, file), "utf8")}\n`,
    );
  }
  for (const file of missingFiles) {
    assert.ok(diagnostic.includes(file), diagnostic);
    assert.equal(existsSync(join(directory, file)), false);
  }
});

for (const args of [
  ["test", "--update"],
  ["t", "-u"],
  ["test", "-ru"],
]) {
  test(`${args.join(" ")} rejects corpus updates`, () => {
    using runner = createTreeSitter();
    assert.throws(
      () => runner.run(args, { cwd: runner.directory }),
      /Corpus updates are disabled/,
    );
  });
}

for (const fixture of [
  {
    name: "successful CLI output",
    status: 0,
    stdout: "0 test_language corpus tests failed fuzzing\n",
    stderr: "",
    expectedStatus: 0,
  },
  {
    name: "failed fuzz case with successful CLI exit status",
    status: 0,
    stdout: "1 test_language corpus tests failed fuzzing\n",
    stderr: "",
    expectedStatus: 1,
  },
  {
    name: "failed CLI exit status",
    status: 1,
    stdout: "",
    stderr: "fuzz command failed\n",
    expectedStatus: 1,
  },
  {
    name: "signal termination retains its cause",
    status: null,
    signal: "SIGTERM",
    stdout: "fuzz progress\n",
    stderr: "",
    expectedStatus: 1,
    expectedDiagnostic: "Tree-sitter CLI terminated by SIGTERM.\n",
  },
  {
    name: "timeout retains the captured output",
    status: null,
    signal: "SIGKILL",
    error: { code: "ETIMEDOUT", message: "spawnSync tree-sitter ETIMEDOUT" },
    stdout: "fuzz progress\n",
    stderr: "fuzz log\n",
    expectedStatus: 1,
    expectedDiagnostic: "spawnSync tree-sitter ETIMEDOUT\n",
  },
]) {
  test(`fuzz-all: ${fixture.name}`, () => {
    using scratch = mkdtempDisposableSync(
      join(tmpdir(), "tree-sitter-fuzz-exit-#-"),
    );
    const preload = join(scratch.path, "cli.mjs");
    writeFileSync(
      preload,
      `
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const fixture = ${JSON.stringify(fixture)};
if (fixture.error) {
  fixture.error = Object.assign(new Error(fixture.error.message), fixture.error);
}
childProcess.spawnSync = (_command, arguments_) => {
  if (arguments_.includes("build")) return { status: 0, stdout: "", stderr: "" };
  if (arguments_.includes("fuzz")) return fixture;
  throw new Error("unexpected CLI invocation");
};
syncBuiltinESMExports();
`,
    );

    const result = execute(
      process.execPath,
      [
        "--import",
        pathToFileURL(preload).href,
        "scripts/tree-sitter.js",
        "fuzz-all",
      ],
      root,
      fixture.expectedStatus,
      commandTimeoutMs,
    );
    assert.equal(
      result.stdout,
      fixture.stdout.repeat(
        fixture.expectedStatus === 0 ? configuration.grammars.length : 1,
      ),
    );
    assert.equal(
      result.stderr,
      fixture.stderr + (fixture.expectedDiagnostic ?? ""),
    );
  });
}

test("npm archives reproduce all generated files for every grammar", () => {
  using scratch = mkdtempDisposableSync(join(tmpdir(), "grammar-dist-"));
  const directory = scratch.path;
  const source = unpackNpmArchive(directory);
  assertLicenses(source);
  assert.ok(existsSync(join(source, "scripts/generate-unicode.js")));

  const modules = join(directory, "node_modules");
  mkdirSync(modules);
  symlinkSync(
    dirname(fileURLToPath(import.meta.resolve("tree-sitter-cli/package.json"))),
    join(modules, "tree-sitter-cli"),
    "junction",
  );
  const check = join("scripts", "check-generated.js");
  cpSync(join(root, check), join(source, check));
  checkGenerated(source, 0);
});
