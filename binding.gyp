{
  "targets": [
    {
      "target_name": "tree_sitter_regex_binding",
      "sources": [
        "bindings/node/binding.cc",
        "go_regex/src/parser.c",
        "js_regex/src/parser.c",
        "go_regex/src/scanner.c",
        "js_regex/src/scanner.c",
        "pcre2/src/parser.c",
        "pcre2/src/scanner.c",
        "posix_bre/src/parser.c",
        "posix_bre/src/scanner.c",
        "posix_ere/src/parser.c",
        "posix_ere/src/scanner.c",
        "py_regex/src/parser.c",
        "py_regex/src/scanner.c",
        "rs_regex/src/parser.c",
        "rs_regex/src/scanner.c",
        "swift_regex/src/parser.c",
        "swift_regex/src/scanner.c"
      ],
      "include_dirs": [
        "go_regex/src",
        "js_regex/src",
        "pcre2/src",
        "posix_bre/src",
        "posix_ere/src",
        "py_regex/src",
        "rs_regex/src",
        "swift_regex/src"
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
