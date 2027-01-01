import assert from "node:assert/strict";

export function checkLeaves(root, expected) {
  assert.equal(root.hasError, false, root.text);
  const leaves = [];
  function visit(node) {
    if (node.childCount === 0)
      leaves.push([node.startIndex, node.endIndex, node.text]);
    else node.children.forEach(visit);
  }
  visit(root);
  let end = root.startIndex;
  assert.deepEqual(
    leaves,
    expected.map((part) => {
      const start = end;
      end += part.length;
      return [start, end, part];
    }),
    root.text,
  );
}

export function sourceEndPoint(source) {
  const bytes = Buffer.from(source);
  let row = 0;
  for (const byte of bytes) if (byte === 0x0a) row++;
  return `${row}:${bytes.length - bytes.lastIndexOf(0x0a) - 1}`;
}

function readRoot(cst, expectedEnd) {
  const root =
    /^[0-9]+:[0-9]+ +- +([0-9]+:[0-9]+) +(•?)([^ \n]+)(?: |\n|$)/.exec(cst);
  assert.ok(root, "parser produced no CST root");
  assert.equal(root[1], expectedEnd, "root must reach the edited source end");
  return { kind: root[3], hasError: root[2] === "•" };
}

const recoveryMarker = /^[0-9: \t-]+•/m;

export function hasRecovery(cst) {
  return recoveryMarker.test(cst);
}

const rootNodes = {
  cmake_regex: "pattern",
  cpp_regex: "pattern",
  el_regex: "pattern",
  go_regex: "pattern",
  js_regex: "pattern",
  lua_pattern: "pattern",
  pcre2: "pattern",
  posix_ere: "extended_reg_exp",
  py_regex: "pattern",
  rs_regex: "pattern",
};

export function parseCst(cst, source, language, status = 0) {
  const expectedRoot = rootNodes[language];
  assert.ok(expectedRoot, `unknown language: ${language}`);
  const root = readRoot(cst, sourceEndPoint(source));
  if (status === 0) assert.equal(root.kind, expectedRoot, cst);
  const recovery = hasRecovery(cst);
  return { status: recovery ? 1 : status, cst, recovery };
}

export function selectNodes(result, labels, owner = (path) => path.at(-1)) {
  const stack = [];
  const selected = [];
  let rootColumn;
  for (const line of result.rows) {
    const match = /^([0-9]+:[0-9]+) +- +([0-9]+:[0-9]+) +/.exec(line);
    assert.ok(match, line);
    const column = match[0].length;
    rootColumn ??= column;
    // The CLI indents two columns per level and reserves one for • on error trees.
    const depth = Math.floor((column - rootColumn) / 2);
    assert.ok(depth >= 0 && depth <= stack.length, line);
    stack.length = depth;
    const label = line.slice(column).replace(/^(\w+: )?•/, "$1");
    if (labels.includes(label)) {
      selected.push([label, `${match[1]}-${match[2]}`, owner(stack)]);
    }
    stack.push(label);
  }
  return selected;
}
