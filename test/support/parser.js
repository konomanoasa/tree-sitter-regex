import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before } from "node:test";
import Parser from "tree-sitter";
import { createTreeSitter, grammars } from "../../scripts/tree-sitter.js";
import { parseCst } from "./cst.js";

export function createParser(language) {
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}

export function applyEdits(source, edits) {
  let bytes = Buffer.from(source);
  for (const edit of edits) {
    const { byte, deleteBytes, insert } = edit;
    const description = JSON.stringify(edit);
    assert.ok(
      Number.isSafeInteger(byte) && byte >= 0,
      `invalid byte offset: ${description}`,
    );
    assert.ok(
      Number.isSafeInteger(deleteBytes) && deleteBytes >= 0,
      `invalid deletion length: ${description}`,
    );
    assert.equal(typeof insert, "string", `invalid insertion: ${description}`);
    assert.ok(
      byte <= bytes.length && deleteBytes <= bytes.length - byte,
      `edit exceeds ${bytes.length} source bytes: ${description}`,
    );
    bytes = Buffer.concat([
      bytes.subarray(0, byte),
      Buffer.from(insert),
      bytes.subarray(byte + deleteBytes),
    ]);
  }
  return bytes;
}

function formatEdit({ byte, deleteBytes, insert }) {
  return `${byte} ${deleteBytes} ${insert}`;
}

let runner;
export let cache;

before(() => {
  runner = createTreeSitter();
  cache = runner.directory;
});
after(() => runner?.close());

const commandTimeoutMs = 60_000;
const cstOutputLimitBytes = 16 * 1024 * 1024;

export function runParserCommand(args, options = {}) {
  const result = runner.run(args, {
    timeout: commandTimeoutMs,
    ...options,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.ok(
    result.status === 0 || result.status === 1,
    (result.stdout ?? "") + result.stderr,
  );
  return result;
}

export const goGrammar = grammars.find(({ name }) => name === "go_regex");

export const pcre2Grammar = grammars.find(({ name }) => name === "pcre2");

export const pyRegexGrammar = grammars.find(({ name }) => name === "py_regex");

export function runParse(paths, language, edits) {
  const grammar = grammars.find(({ name }) => name === language);
  assert.ok(grammar, language);
  const args = [
    "parse",
    "--scope",
    grammar.scope,
    "--encoding",
    "utf8",
    "--cst",
    ...paths,
  ];
  if (edits.length > 0) {
    args.push("--edits", ...edits.map(formatEdit));
  }
  const result = runParserCommand(args, {
    maxBuffer: cstOutputLimitBytes,
  });
  const cst = result.stdout
    .split("\n")
    .filter((line) => /^[0-9]/.test(line))
    .join("\n");
  assert.ok(cst.length > 0, result.stderr || result.stdout);
  return { cst, status: result.status };
}

export function parseFile(path, language, edits = []) {
  const { cst, status } = runParse([path], language, edits);
  return parseCst(cst, applyEdits(readFileSync(path), edits), language, status);
}

export function parse(grammar, source, edits = []) {
  const path = join(cache, "input.txt");
  writeFileSync(path, source);
  const result = parseFile(path, grammar.name, edits);
  return {
    status: result.status,
    rows: result.cst.split("\n"),
    recovery: result.recovery,
  };
}
