import type { Language } from "tree-sitter";

type RegexLanguage = Language & {
  HIGHLIGHTS_QUERY: string;
};

export declare const js_regex: RegexLanguage;
export declare const pcre2: RegexLanguage;
export declare const posix_bre: RegexLanguage;
export declare const posix_ere: RegexLanguage;
export declare const py_regex: RegexLanguage;
export declare const rs_regex: RegexLanguage;
