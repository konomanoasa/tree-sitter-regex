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
import { dirname, join, normalize } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copyFiles, createTreeSitter } from "../scripts/tree-sitter.js";
import {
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

test("grammar registrations match the supported languages", () => {
  assert.deepEqual(configuration.grammars, [
    {
      name: "cmake_regex",
      title: "CMake regex",
      scope: "source.regexp.cmake",
      path: "cmake_regex",
      highlights: "cmake_regex/queries/highlights.scm",
      "external-files": ["cmake_regex/src/tokens.h"],
    },
    {
      name: "cpp_regex",
      title: "C++ Modified ECMAScript",
      scope: "source.regexp.cpp",
      path: "cpp_regex",
      highlights: "cpp_regex/queries/highlights.scm",
      "external-files": ["cpp_regex/src/tokens.h"],
    },
    {
      name: "el_regex",
      title: "Emacs Lisp regexp",
      scope: "source.regexp.elisp",
      path: "el_regex",
      highlights: "el_regex/queries/highlights.scm",
      "external-files": ["el_regex/src/tokens.h"],
    },
    {
      name: "go_regex",
      title: "Go regexp package",
      scope: "source.regexp.go",
      path: "go_regex",
      highlights: "go_regex/queries/highlights.scm",
      "external-files": ["go_regex/src/tokens.h"],
    },
    {
      name: "js_regex",
      title: "JavaScript RegExp",
      scope: "source.regexp.javascript",
      path: "js_regex",
      highlights: "js_regex/queries/highlights.scm",
      "external-files": [
        "js_regex/src/tokens.h",
        "unicode/characters.js",
        "unicode/properties.json",
        "unicode/ranges.js",
      ],
    },
    {
      name: "lua_pattern",
      title: "Lua pattern",
      scope: "source.regexp.lua",
      path: "lua_pattern",
      highlights: "lua_pattern/queries/highlights.scm",
      "external-files": ["lua_pattern/src/tokens.h"],
    },
    {
      name: "pcre2",
      title: "PCRE2",
      scope: "source.regexp.pcre2",
      path: "pcre2",
      highlights: "pcre2/queries/highlights.scm",
      "external-files": [
        "pcre2/src/tokens.h",
        "unicode/characters.js",
        "unicode/properties.json",
        "unicode/ranges.js",
      ],
    },
    {
      name: "posix_ere",
      title: "POSIX ERE",
      scope: "source.regexp.posix",
      path: "posix_ere",
      highlights: "posix_ere/queries/highlights.scm",
      "external-files": ["posix_ere/src/tokens.h"],
    },
    {
      name: "py_regex",
      title: "Python re module",
      scope: "source.regexp.python",
      path: "py_regex",
      highlights: "py_regex/queries/highlights.scm",
      "external-files": ["py_regex/src/tokens.h"],
    },
    {
      name: "rs_regex",
      title: "Rust regex crate",
      scope: "source.regexp.rust",
      path: "rs_regex",
      highlights: "rs_regex/queries/highlights.scm",
      "external-files": [
        "rs_regex/src/tokens.h",
        "unicode/characters.js",
        "unicode/properties.json",
        "unicode/ranges.js",
      ],
    },
  ]);
});

test("each grammar has its own highlight query and matching Swift resource", () => {
  for (const { name, highlights } of configuration.grammars) {
    assert.deepEqual(
      readFileSync(
        join(root, "bindings/swift/queries", name, "highlights.scm"),
      ),
      readFileSync(join(root, highlights)),
      name,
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

test("generation reports changes and missing files without rewriting them", {
  skip: !referencePlatform,
}, () => {
  const cache = join(root, "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  using scratch = mkdtempDisposableSync(join(cache, "generated-check-"));
  const directory = scratch.path;
  const { grammars } = configuration;
  copyFiles(
    [
      "bindings/swift/queries",
      "package.json",
      "scripts",
      "tree-sitter.json",
      ...grammars.flatMap(({ path, highlights, "external-files": files }) => [
        join(path, "grammar.js"),
        join(path, "src"),
        highlights,
        ...files,
      ]),
    ],
    directory,
  );
  checkGenerated(directory, 0);

  const headers = [
    "cmake_regex/src/tokens.h",
    "cpp_regex/src/tokens.h",
    "el_regex/src/tokens.h",
    "go_regex/src/tokens.h",
    "js_regex/src/tokens.h",
    "lua_pattern/src/tokens.h",
    "pcre2/src/tokens.h",
    "posix_ere/src/tokens.h",
    "py_regex/src/tokens.h",
    "rs_regex/src/tokens.h",
  ].map((file) => normalize(file));
  const staleFiles = [
    ...headers,
    ...grammars.map(({ path }) => join(path, "src", "node-types.json")),
  ];
  const missingFiles = grammars.map(({ path }) =>
    join(path, "src", "parser.c"),
  );
  const swift = join("bindings", "swift", "queries");
  const [first, second] = grammars;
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

test("npm archives reproduce all generated files", () => {
  using scratch = mkdtempDisposableSync(join(tmpdir(), "grammar-dist-"));
  const directory = scratch.path;
  const source = unpackNpmArchive(directory);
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
