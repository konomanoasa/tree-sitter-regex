NAME := tree-sitter-regex
VERSION := 0.23.0
DESCRIPTION := Tree-sitter grammars for regex and Lua patterns.
HOMEPAGE_URL := https://github.com/konomanoasa/tree-sitter-regex

PREFIX ?= /usr/local
BINDIR ?= $(PREFIX)/bin
DATADIR ?= $(PREFIX)/share
INCLUDEDIR ?= $(PREFIX)/include
LIBDIR ?= $(PREFIX)/lib
PCLIBDIR ?= $(LIBDIR)/pkgconfig
NODE ?= node

BUILD := bindings/c/build
GRAMMARS := cmake_regex cpp_regex el_regex go_regex js_regex lua_pattern pcre2 posix_ere py_regex rs_regex
PARSERS := $(GRAMMARS:%=$(BUILD)/%_parser.o)
SCANNERS := $(GRAMMARS:%=$(BUILD)/%_scanner.o)
OBJECTS := $(PARSERS) $(SCANNERS)
STATIC := $(BUILD)/lib$(NAME).a
PC := $(BUILD)/$(NAME).pc
HEADER := tree_sitter/$(NAME).h
QUERYDIR := $(DATADIR)/tree-sitter/queries
ABI := $(shell sed -n 's/^\#define LANGUAGE_VERSION //p' $(firstword $(GRAMMARS))/src/parser.c)
MAJOR := $(firstword $(subst ., ,$(VERSION)))
MACHINE := $(shell $(CC) -dumpmachine)
override CFLAGS += -std=c17 -fPIC -fvisibility=hidden

ifneq ($(findstring darwin,$(MACHINE)),)
  SHARED := lib$(NAME).dylib
  SONAME := lib$(NAME).$(ABI).dylib
  VERSIONED := lib$(NAME).$(ABI).$(MAJOR).dylib
  SHARED_FLAGS := -dynamiclib -Wl,-install_name,@rpath/$(VERSIONED)
else ifneq ($(filter %mingw32 %windows-gnu,$(MACHINE)),)
  SHARED := lib$(NAME).dll
  SHARED_FLAGS := -shared -Wl,--out-implib,$(BUILD)/$(SHARED).a
else
  SHARED := lib$(NAME).so
  SONAME := $(SHARED).$(ABI)
  VERSIONED := $(SONAME).$(MAJOR)
  SHARED_FLAGS := -shared -Wl,-soname,$(VERSIONED)
endif

.PHONY: all install uninstall clean test $(PC)
all: $(STATIC) $(BUILD)/$(SHARED) $(PC)

$(BUILD):
	mkdir -p $@

$(PARSERS): $(BUILD)/%_parser.o: %/src/parser.c %/src/tree_sitter/parser.h
$(SCANNERS): $(BUILD)/%_scanner.o: %/src/scanner.c %/src/tokens.h %/src/tree_sitter/parser.h
$(BUILD)/el_regex_scanner.o: el_regex/src/tree_sitter/alloc.h
$(BUILD)/go_regex_scanner.o: go_regex/src/tree_sitter/alloc.h
$(BUILD)/js_regex_scanner.o: js_regex/src/tree_sitter/alloc.h
$(BUILD)/pcre2_scanner.o: pcre2/src/tree_sitter/alloc.h
$(BUILD)/rs_regex_scanner.o: rs_regex/src/tree_sitter/alloc.h

$(OBJECTS): | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -I$(dir $<) -c $< -o $@

$(STATIC): $(OBJECTS)
	$(AR) rcs $@ $^

$(BUILD)/$(SHARED): $(OBJECTS)
	$(CC) $(LDFLAGS) $(SHARED_FLAGS) $^ $(LDLIBS) -o $@

$(PC): bindings/c/$(NAME).pc.in | $(BUILD)
	sed -e 's|@PROJECT_NAME@|$(NAME)|g' \
	    -e 's|@PREFIX@|$(PREFIX)|g' \
	    -e 's|@LIBDIR@|$(LIBDIR)|g' \
	    -e 's|@INCLUDEDIR@|$(INCLUDEDIR)|g' \
	    -e 's|@DESCRIPTION@|$(DESCRIPTION)|g' \
	    -e 's|@HOMEPAGE_URL@|$(HOMEPAGE_URL)|g' \
	    -e 's|@VERSION@|$(VERSION)|g' $< > $@

install: all
	install -d "$(DESTDIR)$(INCLUDEDIR)/tree_sitter" "$(DESTDIR)$(PCLIBDIR)" "$(DESTDIR)$(LIBDIR)"
	install -m644 bindings/c/$(HEADER) "$(DESTDIR)$(INCLUDEDIR)/$(HEADER)"
	install -m644 $(PC) "$(DESTDIR)$(PCLIBDIR)/$(NAME).pc"
	install -m644 $(STATIC) "$(DESTDIR)$(LIBDIR)/lib$(NAME).a"
	set -e; for grammar in $(GRAMMARS); do \
		install -d "$(DESTDIR)$(QUERYDIR)/$$grammar"; \
		install -m644 "$$grammar/queries/highlights.scm" "$(DESTDIR)$(QUERYDIR)/$$grammar/highlights.scm"; \
	done
ifdef SONAME
	install -m755 $(BUILD)/$(SHARED) "$(DESTDIR)$(LIBDIR)/$(VERSIONED)"
	ln -sf $(VERSIONED) "$(DESTDIR)$(LIBDIR)/$(SONAME)"
	ln -sf $(SONAME) "$(DESTDIR)$(LIBDIR)/$(SHARED)"
else
	install -d "$(DESTDIR)$(BINDIR)"
	install -m755 $(BUILD)/$(SHARED) "$(DESTDIR)$(BINDIR)/$(SHARED)"
	install -m644 $(BUILD)/$(SHARED).a "$(DESTDIR)$(LIBDIR)/$(SHARED).a"
endif

uninstall:
	$(RM) "$(DESTDIR)$(INCLUDEDIR)/$(HEADER)" "$(DESTDIR)$(PCLIBDIR)/$(NAME).pc" \
	      "$(DESTDIR)$(LIBDIR)/lib$(NAME).a"
	for grammar in $(GRAMMARS); do \
		$(RM) "$(DESTDIR)$(QUERYDIR)/$$grammar/highlights.scm" || exit; \
	done
ifdef SONAME
	$(RM) "$(DESTDIR)$(LIBDIR)/$(VERSIONED)" "$(DESTDIR)$(LIBDIR)/$(SONAME)" "$(DESTDIR)$(LIBDIR)/$(SHARED)"
else
	$(RM) "$(DESTDIR)$(BINDIR)/$(SHARED)" "$(DESTDIR)$(LIBDIR)/$(SHARED).a"
endif

clean:
	$(RM) $(OBJECTS) $(STATIC) $(BUILD)/$(SHARED) $(BUILD)/$(SHARED).a $(PC)

test:
	$(NODE) scripts/tree-sitter.js test-corpus --rebuild
