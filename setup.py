import sys
from pathlib import Path

from setuptools import Extension, setup

Path("dist/metadata").mkdir(parents=True, exist_ok=True)

setup(
    options={
        "build": {"build_base": "dist/build"},
        "egg_info": {"egg_base": "dist/metadata"},
    },
    ext_modules=[
        Extension(
            "tree_sitter_regex.binding",
            sources=[
                "bindings/python/binding.c",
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
                "rs_regex/src/scanner.c",
            ],
            depends=[
                "cmake_regex/src/tokens.h",
                "cmake_regex/src/tree_sitter/parser.h",
                "cpp_regex/src/tokens.h",
                "cpp_regex/src/tree_sitter/parser.h",
                "el_regex/src/tokens.h",
                "el_regex/src/tree_sitter/alloc.h",
                "el_regex/src/tree_sitter/parser.h",
                "go_regex/src/tokens.h",
                "go_regex/src/tree_sitter/alloc.h",
                "go_regex/src/tree_sitter/parser.h",
                "js_regex/src/tokens.h",
                "js_regex/src/tree_sitter/alloc.h",
                "js_regex/src/tree_sitter/parser.h",
                "lua_pattern/src/tokens.h",
                "lua_pattern/src/tree_sitter/parser.h",
                "pcre2/src/tokens.h",
                "pcre2/src/tree_sitter/alloc.h",
                "pcre2/src/tree_sitter/parser.h",
                "posix_ere/src/tokens.h",
                "posix_ere/src/tree_sitter/parser.h",
                "py_regex/src/tokens.h",
                "py_regex/src/tree_sitter/parser.h",
                "rs_regex/src/tokens.h",
                "rs_regex/src/tree_sitter/alloc.h",
                "rs_regex/src/tree_sitter/parser.h",
            ],
            extra_compile_args=["/std:c17", "/utf-8"]
            if sys.platform == "win32"
            else ["-std=c17"],
        )
    ],
)
