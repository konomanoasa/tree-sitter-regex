import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import load from "node-gyp-build";

const binding = load(fileURLToPath(new URL("../..", import.meta.url)));

function language(name) {
  const result = binding[name];
  result.nodeTypeInfo = JSON.parse(
    readFileSync(
      new URL(`../../${name}/src/node-types.json`, import.meta.url),
      "utf8",
    ),
  );
  result.HIGHLIGHTS_QUERY = readFileSync(
    new URL(`../../${name}/queries/highlights.scm`, import.meta.url),
    "utf8",
  );
  return result;
}

export const js_regex = language("js_regex");
export const pcre2 = language("pcre2");
export const posix_bre = language("posix_bre");
export const posix_ere = language("posix_ere");
export const py_regex = language("py_regex");
export const rs_regex = language("rs_regex");
