from importlib.resources import files

from .binding import (
    language_go_regex,
    language_js_regex,
    language_pcre2,
    language_posix_bre,
    language_posix_ere,
    language_py_regex,
    language_rs_regex,
    language_swift_regex,
)

HIGHLIGHTS_QUERY_GO_REGEX: str = (
    files(__package__)
    .joinpath("queries_go_regex/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_JS_REGEX: str = (
    files(__package__)
    .joinpath("queries_js_regex/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_PCRE2: str = (
    files(__package__)
    .joinpath("queries_pcre2/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_POSIX_BRE: str = (
    files(__package__)
    .joinpath("queries_posix_bre/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_POSIX_ERE: str = (
    files(__package__)
    .joinpath("queries_posix_ere/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_PY_REGEX: str = (
    files(__package__)
    .joinpath("queries_py_regex/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_RS_REGEX: str = (
    files(__package__)
    .joinpath("queries_rs_regex/highlights.scm")
    .read_text("utf-8")
)
HIGHLIGHTS_QUERY_SWIFT_REGEX: str = (
    files(__package__)
    .joinpath("queries_swift_regex/highlights.scm")
    .read_text("utf-8")
)

__all__ = [
    "HIGHLIGHTS_QUERY_GO_REGEX",
    "HIGHLIGHTS_QUERY_JS_REGEX",
    "HIGHLIGHTS_QUERY_PCRE2",
    "HIGHLIGHTS_QUERY_POSIX_BRE",
    "HIGHLIGHTS_QUERY_POSIX_ERE",
    "HIGHLIGHTS_QUERY_PY_REGEX",
    "HIGHLIGHTS_QUERY_RS_REGEX",
    "HIGHLIGHTS_QUERY_SWIFT_REGEX",
    "language_go_regex",
    "language_js_regex",
    "language_pcre2",
    "language_posix_bre",
    "language_posix_ere",
    "language_py_regex",
    "language_rs_regex",
    "language_swift_regex",
]
