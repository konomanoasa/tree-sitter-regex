import unittest
from importlib.resources import files
from types import CapsuleType

import tree_sitter_regex as grammar
from tree_sitter import Language, Parser, Query, QueryCursor


class BindingsTest(unittest.TestCase):
    def test_languages_parse_source_and_packaged_queries_capture_literals(self):
        for name, factory, highlights, source, root in [
            (
                "go_regex",
                grammar.language_go_regex,
                grammar.HIGHLIGHTS_QUERY_GO_REGEX,
                rb"(?P<name>\Q.\E+)",
                "pattern",
            ),
            (
                "js_regex",
                grammar.language_js_regex,
                grammar.HIGHLIGHTS_QUERY_JS_REGEX,
                b"(?<name>a+)\\k<name>",
                "pattern",
            ),
            (
                "pcre2",
                grammar.language_pcre2,
                grammar.HIGHLIGHTS_QUERY_PCRE2,
                b"(?<name>a+)\\k<name>",
                "pattern",
            ),
            (
                "posix_bre",
                grammar.language_posix_bre,
                grammar.HIGHLIGHTS_QUERY_POSIX_BRE,
                b"\\(a\\)\\1",
                "basic_reg_exp",
            ),
            (
                "posix_ere",
                grammar.language_posix_ere,
                grammar.HIGHLIGHTS_QUERY_POSIX_ERE,
                b"(a|b)+",
                "extended_reg_exp",
            ),
            (
                "py_regex",
                grammar.language_py_regex,
                grammar.HIGHLIGHTS_QUERY_PY_REGEX,
                b"(?P<name>a+)(?P=name)",
                "pattern",
            ),
            (
                "rs_regex",
                grammar.language_rs_regex,
                grammar.HIGHLIGHTS_QUERY_RS_REGEX,
                b"(?x:[a-z&&[^b]]+)",
                "pattern",
            ),
            (
                "swift_regex",
                grammar.language_swift_regex,
                grammar.HIGHLIGHTS_QUERY_SWIFT_REGEX,
                rb"(?<n>\u{65 301}+)\k<n>",
                "pattern",
            ),
        ]:
            with self.subTest(language=name):
                capsule = factory()
                self.assertIsInstance(capsule, CapsuleType)
                language = Language(capsule)
                self.assertEqual(language.name, name)
                parser = Parser(language)
                tree = parser.parse(source)
                self.assertEqual(tree.root_node.type, root)
                self.assertFalse(tree.root_node.has_error)
                self.assertEqual(tree.root_node.text, source)
                query = Query(language, highlights)
                tree = parser.parse(b"a")
                captures = QueryCursor(query).captures(tree.root_node)
                self.assertEqual(
                    [node.text for node in captures["string.regexp"]], [b"a"]
                )

    def test_package_contains_python_type_files(self):
        package = files(grammar)
        for filename in ("binding.pyi", "py.typed"):
            with self.subTest(filename=filename):
                self.assertTrue(package.joinpath(filename).is_file())


if __name__ == "__main__":
    unittest.main()
