import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import load from "node-gyp-build";

const binding = load(fileURLToPath(new URL("../..", import.meta.url)));

function read(path) {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

function language(name) {
  const result = binding[name];
  result.nodeTypeInfo = JSON.parse(read(`${name}/src/node-types.json`));
  result.HIGHLIGHTS_QUERY = read(`${name}/queries/highlights.scm`);
  return result;
}

export const cmake_regex = language("cmake_regex");
export const cpp_regex = language("cpp_regex");
export const el_regex = language("el_regex");
export const go_regex = language("go_regex");
export const js_regex = language("js_regex");
export const lua_pattern = language("lua_pattern");
export const pcre2 = language("pcre2");
export const posix_ere = language("posix_ere");
export const py_regex = language("py_regex");
export const rs_regex = language("rs_regex");
