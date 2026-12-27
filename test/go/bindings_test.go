package tree_sitter_regex_test

import (
	"testing"

	grammar "github.com/konomanoasa/tree-sitter-regex/bindings/go"
	sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestLanguagesParseRegularExpressions(t *testing.T) {
	for _, tc := range []struct {
		name     string
		language *sitter.Language
		source   string
		rootKind string
		start    uint
		kind     string
		text     string
	}{
		{"el_regex", sitter.NewLanguage(grammar.LanguageElRegex()), `\(?2:a\)\2`, "pattern", 3, "decimal_digits", "2"},
		{"go_regex", sitter.NewLanguage(grammar.LanguageGoRegex()), `(?P<name>\Q.\E+)`, "pattern", 9, "quote_start", `\Q`},
		{"js_regex", sitter.NewLanguage(grammar.LanguageJsRegex()), `(?<name>a+)\k<name>`, "pattern", 14, "identifier_text", "name"},
		{"pcre2", sitter.NewLanguage(grammar.LanguagePcre2()), "(?|a|b)+", "pattern", 3, "literal_character", "a"},
		{"posix_ere", sitter.NewLanguage(grammar.LanguagePosixEre()), "(a|b)+", "extended_reg_exp", 3, "ordinary_character", "b"},
		{"py_regex", sitter.NewLanguage(grammar.LanguagePyRegex()), "(?P<name>a+)(?P=name)", "pattern", 16, "group_name", "name"},
		{"rs_regex", sitter.NewLanguage(grammar.LanguageRsRegex()), "(?x:[a-z&&[^b]]+)", "pattern", 2, "flag_set", "x"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := sitter.NewParser()
			defer parser.Close()
			if err := parser.SetLanguage(tc.language); err != nil {
				t.Fatal(err)
			}
			source := []byte(tc.source)
			tree := parser.Parse(source, nil)
			if tree == nil {
				t.Fatal("parser returned no tree")
			}
			defer tree.Close()
			root := tree.RootNode()
			if root.Kind() != tc.rootKind || root.HasError() || root.Utf8Text(source) != tc.source {
				t.Fatalf("expected a complete %s, got %s", tc.rootKind, root.ToSexp())
			}
			node := root.DescendantForByteRange(tc.start, tc.start+uint(len(tc.text)))
			if node == nil || node.Kind() != tc.kind || node.Utf8Text(source) != tc.text {
				t.Fatalf("expected %s %q, got %s", tc.kind, tc.text, root.ToSexp())
			}
		})
	}
}
