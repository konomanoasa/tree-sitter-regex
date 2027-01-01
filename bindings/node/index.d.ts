import type { Language } from "tree-sitter";

type Grammar = Language & {
  HIGHLIGHTS_QUERY: string;
};

export declare const cmake_regex: Grammar;
export declare const cpp_regex: Grammar;
export declare const el_regex: Grammar;
export declare const go_regex: Grammar;
export declare const js_regex: Grammar;
export declare const lua_pattern: Grammar;
export declare const pcre2: Grammar;
export declare const posix_ere: Grammar;
export declare const py_regex: Grammar;
export declare const rs_regex: Grammar;
