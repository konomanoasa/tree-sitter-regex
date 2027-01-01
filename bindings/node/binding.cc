#include <napi.h>

struct TSLanguage;
extern "C" const TSLanguage *tree_sitter_cmake_regex();
extern "C" const TSLanguage *tree_sitter_cpp_regex();
extern "C" const TSLanguage *tree_sitter_el_regex();
extern "C" const TSLanguage *tree_sitter_go_regex();
extern "C" const TSLanguage *tree_sitter_js_regex();
extern "C" const TSLanguage *tree_sitter_lua_pattern();
extern "C" const TSLanguage *tree_sitter_pcre2();
extern "C" const TSLanguage *tree_sitter_posix_ere();
extern "C" const TSLanguage *tree_sitter_py_regex();
extern "C" const TSLanguage *tree_sitter_rs_regex();

namespace {

constexpr napi_type_tag language_type_tag = {
  0x8AF2E5212AD58ABF,
  0xD5006CAD83ABBA16
};

struct Grammar {
  const char *name;
  const TSLanguage *(*language)();
};

constexpr Grammar grammars[] = {
  {"cmake_regex", tree_sitter_cmake_regex},
  {"cpp_regex", tree_sitter_cpp_regex},
  {"el_regex", tree_sitter_el_regex},
  {"go_regex", tree_sitter_go_regex},
  {"js_regex", tree_sitter_js_regex},
  {"lua_pattern", tree_sitter_lua_pattern},
  {"pcre2", tree_sitter_pcre2},
  {"posix_ere", tree_sitter_posix_ere},
  {"py_regex", tree_sitter_py_regex},
  {"rs_regex", tree_sitter_rs_regex}
};

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  for (const auto &grammar : grammars) {
    auto language = Napi::External<TSLanguage>::New(
      env,
      const_cast<TSLanguage *>(grammar.language())
    );
    language.TypeTag(&language_type_tag);
    auto binding = Napi::Object::New(env);
    binding["language"] = language;
    exports[grammar.name] = binding;
  }
  return exports;
}

}

NODE_API_MODULE(tree_sitter_regex_binding, Init)
