{
  "targets": [
    {
      "target_name": "tree_sitter_regex_binding",
      "sources": [
        "bindings/node/binding.cc",
        "cmake_regex/src/parser.c",
        "cmake_regex/src/scanner.c",
        "cpp_regex/src/parser.c",
        "cpp_regex/src/scanner.c",
        "el_regex/src/parser.c",
        "el_regex/src/scanner.c",
        "go_regex/src/parser.c",
        "go_regex/src/scanner.c",
        "js_regex/src/parser.c",
        "js_regex/src/scanner.c",
        "lua_pattern/src/parser.c",
        "lua_pattern/src/scanner.c",
        "pcre2/src/parser.c",
        "pcre2/src/scanner.c",
        "posix_ere/src/parser.c",
        "posix_ere/src/scanner.c",
        "py_regex/src/parser.c",
        "py_regex/src/scanner.c",
        "rs_regex/src/parser.c",
        "rs_regex/src/scanner.c"
      ],
      "dependencies": [
        "<!(node -p \"require('node-addon-api').targets\"):node_addon_api_except"
      ],
      "cflags_c": ["-std=c17"],
      "cflags_cc": ["-std=c++17"],
      "msvs_settings": {
        "VCCLCompilerTool": {
          "AdditionalOptions": ["/utf-8"],
          "AdditionalOptions!": ["-std:c++20"],
          "LanguageStandard": "stdcpp17",
          "LanguageStandard_C": "stdc17"
        }
      },
      "target_conditions": [
        [
          "OS==\"mac\"",
          {
            "xcode_settings": {
              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
              "GCC_C_LANGUAGE_STANDARD": "c17",
              "MACOSX_DEPLOYMENT_TARGET": "14.0"
            }
          }
        ]
      ]
    }
  ]
}
