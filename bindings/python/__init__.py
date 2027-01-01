from importlib.resources import files

from .binding import (
    language_cmake_regex,
    language_cpp_regex,
    language_el_regex,
    language_go_regex,
    language_js_regex,
    language_lua_pattern,
    language_pcre2,
    language_posix_ere,
    language_py_regex,
    language_rs_regex,
)

_queries = files(__package__).joinpath("queries")
HIGHLIGHTS_QUERY_CMAKE_REGEX: str = _queries.joinpath(
    "cmake_regex/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_CPP_REGEX: str = _queries.joinpath(
    "cpp_regex/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_EL_REGEX: str = _queries.joinpath(
    "el_regex/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_GO_REGEX: str = _queries.joinpath(
    "go_regex/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_JS_REGEX: str = _queries.joinpath(
    "js_regex/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_LUA_PATTERN: str = _queries.joinpath(
    "lua_pattern/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_PCRE2: str = _queries.joinpath(
    "pcre2/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_POSIX_ERE: str = _queries.joinpath(
    "posix_ere/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_PY_REGEX: str = _queries.joinpath(
    "py_regex/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_RS_REGEX: str = _queries.joinpath(
    "rs_regex/highlights.scm"
).read_text("utf-8")

__all__ = [
    "HIGHLIGHTS_QUERY_CMAKE_REGEX",
    "HIGHLIGHTS_QUERY_CPP_REGEX",
    "HIGHLIGHTS_QUERY_EL_REGEX",
    "HIGHLIGHTS_QUERY_GO_REGEX",
    "HIGHLIGHTS_QUERY_JS_REGEX",
    "HIGHLIGHTS_QUERY_LUA_PATTERN",
    "HIGHLIGHTS_QUERY_PCRE2",
    "HIGHLIGHTS_QUERY_POSIX_ERE",
    "HIGHLIGHTS_QUERY_PY_REGEX",
    "HIGHLIGHTS_QUERY_RS_REGEX",
    "language_cmake_regex",
    "language_cpp_regex",
    "language_el_regex",
    "language_go_regex",
    "language_js_regex",
    "language_lua_pattern",
    "language_pcre2",
    "language_posix_ere",
    "language_py_regex",
    "language_rs_regex",
]
