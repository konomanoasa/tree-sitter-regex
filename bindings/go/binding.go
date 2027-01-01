package tree_sitter_regex

// #cgo CFLAGS: -std=c17
// #include "../c/tree_sitter/tree-sitter-regex.h"
import "C"

import "unsafe"

func LanguageCmakeRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_cmake_regex())
}

func LanguageCppRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_cpp_regex())
}

func LanguageElRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_el_regex())
}

func LanguageGoRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_go_regex())
}

func LanguageJsRegex() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_js_regex())
}

func LanguageLuaPattern() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_lua_pattern())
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
