import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { root } from "../scripts/tree-sitter.js";
import data from "../unicode/properties.json" with { type: "json" };
import { characterClass } from "../unicode/ranges.js";
import {
  configuration,
  execute,
  referencePlatform,
  run,
  unpackNpmArchive,
} from "./support/build.js";

test("npm metadata matches the grammar and license", {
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
});

test("Grammar names, scopes, paths and file types match the supported languages", () => {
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
      ["go_regex", "source.go.regex", "go_regex", undefined],
      ["js_regex", "source.js.regex", "js_regex", undefined],
      ["pcre2", "source.pcre2", "pcre2", undefined],
      ["posix_bre", "source.posix.bre", "posix_bre", undefined],
      ["posix_ere", "source.posix.ere", "posix_ere", undefined],
      ["py_regex", "source.py.regex", "py_regex", undefined],
      ["rs_regex", "source.rs.regex", "rs_regex", undefined],
      ["swift_regex", "source.swift.regex", "swift_regex", undefined],
    ],
  );
});

function checkGenerated(directory, expectedStatus) {
  return execute(
    process.execPath,
    ["scripts/check-generated.js"],
    directory,
    expectedStatus,
  ).stderr;
}

test("generation reports stale and missing files without rewriting them", {
  skip: !referencePlatform,
}, () => {
  const cache = join(root, "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  const directory = mkdtempSync(join(cache, "generated-check-"));
  try {
    const paths = new Set(["package.json", "scripts", "tree-sitter.json"]);
    for (const { path, "external-files": files } of configuration.grammars) {
      paths.add(join(path, "grammar.js"));
      paths.add(join(path, "src"));
      for (const file of files ?? []) paths.add(file);
    }
    for (const path of paths)
      cpSync(join(root, path), join(directory, path), { recursive: true });

    checkGenerated(directory, 0);
    const unicode = join(directory, "unicode/properties.json");
    const original = readFileSync(unicode, "utf8");
    appendFileSync(unicode, "\n");
    assert.match(
      checkGenerated(directory, 1),
      /unicode\/properties\.json is stale/,
    );
    assert.equal(readFileSync(unicode, "utf8"), `${original}\n`);
    writeFileSync(unicode, original);
    const staleFiles = configuration.grammars.map(({ path }) =>
      join(path, "src", "node-types.json"),
    );
    const missingFiles = configuration.grammars.map(({ path }) =>
      join(path, "src", "parser.c"),
    );
    for (const file of staleFiles) appendFileSync(join(directory, file), "\n");
    for (const file of missingFiles) rmSync(join(directory, file));

    const diagnostic = checkGenerated(directory, 1);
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
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("fuzz-all reports failed corpus cases and CLI failures", () => {
  const directory = mkdtempSync(join(tmpdir(), "tree-sitter-fuzz-exit-#-"));
  const preload = join(directory, "cli.mjs");
  const script = join(root, "scripts", "tree-sitter.js");
  const fixtures = [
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
  ];
  try {
    for (const fixture of fixtures) {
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
      const result = spawnSync(
        process.execPath,
        ["--import", pathToFileURL(preload).href, script, "fuzz-all"],
        {
          encoding: "utf8",
          timeout: 60_000,
          killSignal: "SIGKILL",
        },
      );
      assert.ifError(result.error);
      assert.equal(
        result.status,
        fixture.expectedStatus,
        `${fixture.name}\n${result.stdout}${result.stderr}`,
      );
      assert.equal(
        result.stdout,
        fixture.stdout.repeat(
          fixture.expectedStatus === 0 ? configuration.grammars.length : 1,
        ),
        `${fixture.name}: CLI stdout differs`,
      );
      assert.equal(
        result.stderr,
        fixture.stderr + (fixture.expectedDiagnostic ?? ""),
        `${fixture.name}: CLI stderr differs`,
      );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function assertArchiveGrammars(source, directory) {
  const generated = join(directory, "generated");
  const cliPackage = dirname(
    fileURLToPath(import.meta.resolve("tree-sitter-cli/package.json")),
  );
  const modules = join(directory, "node_modules");
  mkdirSync(modules);
  symlinkSync(cliPackage, join(modules, "tree-sitter-cli"), "junction");
  run(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      "import { generateParsers } from './scripts/tree-sitter.js'; generateParsers(process.argv[1]);",
      generated,
    ],
    source,
  );
  for (const { path } of configuration.grammars) {
    for (const file of ["grammar.json", "node-types.json", "parser.c"]) {
      const relative = join(path, "src", file);
      assert.ok(
        readFileSync(join(generated, relative)).equals(
          readFileSync(join(source, relative)),
        ),
        `npm archive differs after generation: ${relative}`,
      );
    }
  }
}

test("npm archives contain reproducible grammars for every language", () => {
  const directory = mkdtempSync(join(tmpdir(), "grammar-dist-"));
  try {
    const source = unpackNpmArchive(directory);
    assertArchiveGrammars(source, directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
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
