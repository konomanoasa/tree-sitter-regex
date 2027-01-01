package tree_sitter_regex_test

import (
	"testing"

	grammar "github.com/konomanoasa/tree-sitter-regex/bindings/go"
	sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestParseEmptyInput(t *testing.T) {
	for _, tc := range []struct {
		name     string
		language *sitter.Language
	}{
		{"cmake_regex", sitter.NewLanguage(grammar.LanguageCmakeRegex())},
		{"cpp_regex", sitter.NewLanguage(grammar.LanguageCppRegex())},
		{"el_regex", sitter.NewLanguage(grammar.LanguageElRegex())},
		{"go_regex", sitter.NewLanguage(grammar.LanguageGoRegex())},
		{"js_regex", sitter.NewLanguage(grammar.LanguageJsRegex())},
		{"lua_pattern", sitter.NewLanguage(grammar.LanguageLuaPattern())},
		{"pcre2", sitter.NewLanguage(grammar.LanguagePcre2())},
		{"posix_ere", sitter.NewLanguage(grammar.LanguagePosixEre())},
		{"py_regex", sitter.NewLanguage(grammar.LanguagePyRegex())},
		{"rs_regex", sitter.NewLanguage(grammar.LanguageRsRegex())},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := sitter.NewParser()
			defer parser.Close()
			if err := parser.SetLanguage(tc.language); err != nil {
				t.Fatal(err)
			}
			tree := parser.Parse([]byte{}, nil)
			if tree == nil {
				t.Fatal("parser returned no tree")
			}
			defer tree.Close()
			if tree.RootNode() == nil {
				t.Fatal("tree has no root node")
			}
		})
	}
}
