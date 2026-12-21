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
                "go_regex/src/parser.c",
                "go_regex/src/scanner.c",
                "js_regex/src/parser.c",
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
                "swift_regex/src/scanner.c",
            ],
            include_dirs=[
                "go_regex/src",
                "js_regex/src",
                "pcre2/src",
                "posix_bre/src",
                "posix_ere/src",
                "py_regex/src",
                "rs_regex/src",
                "swift_regex/src",
            ],
            depends=[
                "common/posix/scanner.h",
                "common/scanner.h",
                "go_regex/src/tokens.h",
                "go_regex/src/tree_sitter/alloc.h",
                "go_regex/src/tree_sitter/parser.h",
                "js_regex/src/tokens.h",
                "js_regex/src/tree_sitter/alloc.h",
                "js_regex/src/tree_sitter/parser.h",
                "pcre2/src/tokens.h",
                "pcre2/src/tree_sitter/alloc.h",
                "pcre2/src/tree_sitter/parser.h",
                "posix_bre/src/tokens.h",
                "posix_bre/src/tree_sitter/parser.h",
                "posix_ere/src/tokens.h",
                "posix_ere/src/tree_sitter/parser.h",
                "py_regex/src/tokens.h",
                "py_regex/src/tree_sitter/parser.h",
                "rs_regex/src/tokens.h",
                "rs_regex/src/tree_sitter/alloc.h",
                "rs_regex/src/tree_sitter/parser.h",
                "swift_regex/src/tokens.h",
                "swift_regex/src/tree_sitter/alloc.h",
                "swift_regex/src/tree_sitter/parser.h",
            ],
            extra_compile_args=["/std:c17", "/utf-8"]
            if sys.platform == "win32"
            else ["-std=c17"],
        )
    ],
)
