package tree_sitter_regex

// #cgo CFLAGS: -std=c17 -I${SRCDIR}/../../js_regex/src
// #include "../c/tree_sitter/tree-sitter-regex.h"
import "C"

import "unsafe"

func LanguageElRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_el_regex())
}

func LanguageGoRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_go_regex())
}

func LanguageJsRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_js_regex())
}

func LanguagePcre2() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_pcre2())
}

func LanguagePosixEre() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_posix_ere())
}

func LanguagePyRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_py_regex())
}

func LanguageRsRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_rs_regex())
}
