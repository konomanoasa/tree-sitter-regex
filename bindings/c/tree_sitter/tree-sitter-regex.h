#ifndef TREE_SITTER_REGEX_H_
#define TREE_SITTER_REGEX_H_

typedef struct TSLanguage TSLanguage;

#ifdef __cplusplus
extern "C" {
#endif

const TSLanguage *tree_sitter_cmake_regex(void);
const TSLanguage *tree_sitter_cpp_regex(void);
const TSLanguage *tree_sitter_el_regex(void);
const TSLanguage *tree_sitter_go_regex(void);
const TSLanguage *tree_sitter_js_regex(void);
const TSLanguage *tree_sitter_lua_pattern(void);
const TSLanguage *tree_sitter_pcre2(void);
const TSLanguage *tree_sitter_posix_ere(void);
const TSLanguage *tree_sitter_py_regex(void);
const TSLanguage *tree_sitter_rs_regex(void);

#ifdef __cplusplus
}
#endif

#endif
