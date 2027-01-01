import unittest
from importlib.resources import files
from types import CapsuleType

import tree_sitter_regex as grammar
from tree_sitter import Language, Parser, Query, QueryCursor


class BindingsTest(unittest.TestCase):
    def test_parse_empty_input_and_run_highlights(self):
        for name, factory, highlights in [
            (
                "cmake_regex",
                grammar.language_cmake_regex,
                grammar.HIGHLIGHTS_QUERY_CMAKE_REGEX,
            ),
            (
                "cpp_regex",
                grammar.language_cpp_regex,
                grammar.HIGHLIGHTS_QUERY_CPP_REGEX,
            ),
            (
                "el_regex",
                grammar.language_el_regex,
                grammar.HIGHLIGHTS_QUERY_EL_REGEX,
            ),
            (
                "go_regex",
                grammar.language_go_regex,
                grammar.HIGHLIGHTS_QUERY_GO_REGEX,
            ),
            (
                "js_regex",
                grammar.language_js_regex,
                grammar.HIGHLIGHTS_QUERY_JS_REGEX,
            ),
            (
                "lua_pattern",
                grammar.language_lua_pattern,
                grammar.HIGHLIGHTS_QUERY_LUA_PATTERN,
            ),
            ("pcre2", grammar.language_pcre2, grammar.HIGHLIGHTS_QUERY_PCRE2),
            (
                "posix_ere",
                grammar.language_posix_ere,
                grammar.HIGHLIGHTS_QUERY_POSIX_ERE,
            ),
            (
                "py_regex",
                grammar.language_py_regex,
                grammar.HIGHLIGHTS_QUERY_PY_REGEX,
            ),
            (
                "rs_regex",
                grammar.language_rs_regex,
                grammar.HIGHLIGHTS_QUERY_RS_REGEX,
            ),
        ]:
            with self.subTest(name=name):
                capsule = factory()
                self.assertIsInstance(capsule, CapsuleType)
                language = Language(capsule)
                self.assertEqual(language.name, name)
                root = Parser(language).parse(b"").root_node
                self.assertIsNotNone(root)
                query = Query(language, highlights)
                QueryCursor(query).captures(root)

    def test_package_contains_python_type_files(self):
        package = files(grammar)
        for filename in ("binding.pyi", "py.typed"):
            with self.subTest(filename=filename):
                self.assertTrue(package.joinpath(filename).is_file())


if __name__ == "__main__":
    unittest.main()
