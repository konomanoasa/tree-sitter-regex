#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "tree_sitter/parser.h"

#define COUNT(array) (sizeof(array) / sizeof((array)[0]))

enum { SERIALIZATION_GUARD_BYTE = 0x5a };

#ifdef TREE_SITTER_REUSE_ALLOCATOR
static size_t reuse_calloc_calls;
static size_t reuse_free_calls;
static size_t reuse_live_allocations;
static bool reuse_fail_next_calloc;

static void *reuse_calloc(size_t count, size_t size) {
  reuse_calloc_calls += 1;
  if (reuse_fail_next_calloc) {
    reuse_fail_next_calloc = false;
    return NULL;
  }
  void *result = calloc(count, size);
  if (result != NULL) {
    reuse_live_allocations += 1;
  }
  return result;
}

static void reuse_free(void *allocation) {
  reuse_free_calls += 1;
  if (allocation != NULL) {
    assert(reuse_live_allocations > 0);
    reuse_live_allocations -= 1;
  }
  free(allocation);
}

void *(*ts_current_calloc)(size_t, size_t) = reuse_calloc;
void (*ts_current_free)(void *) = reuse_free;
#endif

typedef struct {
  TSLexer lexer;
  const char *source;
  size_t length;
  size_t offset;
  size_t mark;
} MockLexer;

static void mock_advance(TSLexer *lexer, bool skip) {
  (void)skip;
  MockLexer *mock = (MockLexer *)lexer;
  if (mock->offset < mock->length) mock->offset++;
  lexer->lookahead =
    mock->offset < mock->length ? (unsigned char)mock->source[mock->offset] : 0;
}

static void mock_mark_end(TSLexer *lexer) {
  MockLexer *mock = (MockLexer *)lexer;
  mock->mark = mock->offset;
}

static bool mock_eof(const TSLexer *lexer) {
  const MockLexer *mock = (const MockLexer *)lexer;
  return mock->offset == mock->length;
}

static MockLexer make_lexer(const char *source, size_t length) {
  return (MockLexer){
    .lexer =
      {.lookahead = length ? (unsigned char)source[0] : 0,
        .result_symbol = UINT16_MAX,
        .advance = mock_advance,
        .mark_end = mock_mark_end,
        .eof = mock_eof},
    .source = source,
    .length = length,
    .mark = SIZE_MAX,
  };
}

#include REGEX_SCANNER_SOURCE

#if defined(CMAKE_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_cmake_regex_external_scanner_##suffix
#elif defined(CPP_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_cpp_regex_external_scanner_##suffix
#elif defined(EL_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_el_regex_external_scanner_##suffix
#elif defined(GO_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_go_regex_external_scanner_##suffix
#elif defined(JS_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_js_regex_external_scanner_##suffix
#elif defined(LUA_PATTERN_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_lua_pattern_external_scanner_##suffix
#elif defined(PCRE2_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_pcre2_external_scanner_##suffix
#elif defined(POSIX_ERE_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_posix_ere_external_scanner_##suffix
#elif defined(RS_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_rs_regex_external_scanner_##suffix
#elif defined(PY_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_py_regex_external_scanner_##suffix
#endif

static unsigned serialize_state(void *scanner, char *buffer) {
  char guarded[TREE_SITTER_SERIALIZATION_BUFFER_SIZE + 2];
  memset(guarded, SERIALIZATION_GUARD_BYTE, sizeof(guarded));
  unsigned length = REGEX_SCANNER(serialize)(scanner, guarded + 1);
  assert(length <= TREE_SITTER_SERIALIZATION_BUFFER_SIZE);
  assert(guarded[0] == SERIALIZATION_GUARD_BYTE);
  for (size_t index = length + 1; index < sizeof(guarded); index++) {
    assert(guarded[index] == SERIALIZATION_GUARD_BYTE);
  }
  memcpy(buffer, guarded + 1, length);
  return length;
}

static void assert_scan_declines(
  void *scanner,
  const bool *valid_symbols,
  const char *source,
  size_t source_length
) {
  char before[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned before_length = serialize_state(scanner, before);
  MockLexer mock = make_lexer(source, source_length);
  assert(!REGEX_SCANNER(scan)(scanner, &mock.lexer, valid_symbols));
  char after[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned after_length = serialize_state(scanner, after);
  assert(after_length == before_length);
  assert(memcmp(before, after, before_length) == 0);
}

static void assert_scans_decline(void *scanner, const bool *valid_symbols) {
  const char *sources[] =
    {"(?<x>a)", "(?i)a", "3", "u0041", "#comment", "[", "*", " ", ""};
  for (size_t index = 0; index < COUNT(sources); index++) {
    assert_scan_declines(
      scanner,
      valid_symbols,
      sources[index],
      strlen(sources[index])
    );
  }
  const char nul[] = "\0";
  assert_scan_declines(scanner, valid_symbols, nul, sizeof(nul) - 1);
}

static void test_disabled_scans_preserve_state(void) {
  void *scanner = REGEX_SCANNER(create)();
#if defined(JS_REGEX_SCANNER)
  *(Scanner *)scanner =
    (Scanner){.capture_count = 2, .has_named_capture = true};
#endif
  const bool valid_symbols[TOKEN_COUNT] = {false};
  assert_scans_decline(scanner, valid_symbols);
  REGEX_SCANNER(destroy)(scanner);
}

enum { DECLINED = TOKEN_COUNT };

static void check_recovery(
  void *scanner,
  const char *source,
  size_t length,
  TSSymbol token,
  size_t end
) {
  bool valid[TOKEN_COUNT];
  for (size_t index = 0; index < TOKEN_COUNT; index++) valid[index] = true;
  if (token == DECLINED) {
    assert_scan_declines(scanner, valid, source, length);
    return;
  }
  MockLexer mock = make_lexer(source, length);
  assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
  assert(mock.lexer.result_symbol == token);
  assert((mock.mark == SIZE_MAX ? mock.offset : mock.mark) == end);
}

#if !defined(PCRE2_SCANNER)
static void test_recovery_supplies_characters_and_escapes(void) {
  static const struct {
    const char *source;
    TSSymbol token;
    size_t end;
  } cases[] = {
#if defined(CMAKE_REGEX_SCANNER)
    {"\xe9", SOURCE_CHARACTER, 1},
    {"\\\xe9", LITERAL_ESCAPE, 2},
    {"\\d", LITERAL_ESCAPE, 2},
    {"\\", DECLINED, 0},
    {"-a", DECLINED, 0},
#elif defined(CPP_REGEX_SCANNER)
    {"\\_a", IDENTITY_ESCAPE, 2},
    {"\\\xe9", IDENTITY_ESCAPE, 2},
    {"(", DECLINED, 0},
    {"[:a:]", DECLINED, 0},
    {"\\d", DECLINED, 0},
#elif defined(EL_REGEX_SCANNER)
    {"\xe9", SOURCE_CHARACTER, 1},
    {"\\\xe9", ESCAPED_CHARACTER, 2},
    {"\\(", DECLINED, 0},
    {"[:a:]", DECLINED, 0},
    {"^", DECLINED, 0},
#elif defined(GO_REGEX_SCANNER)
    {"\xe9", SOURCE_CHARACTER, 1},
    {"(", DECLINED, 0},
    {"[:a:]", DECLINED, 0},
    {"\\-", DECLINED, 0},
#elif defined(JS_REGEX_SCANNER)
    {"\\-a", IDENTITY_SOURCE, 2},
    {"\\x41", HEX_START, 2},
    {"\\u0041", UNICODE_FIXED_START, 2},
    {"\\cA", CONTROL_START, 2},
    {"\\c1", LITERAL_BACKSLASH, 1},
    {"\\0", NULL_ZERO, 2},
    {"\\2", DECIMAL_START, 1},
    {"\\7", OCTAL_START, 1},
    {"\\k<a>", NAMED_REFERENCE_START, 2},
    {"\\k", NAMED_REFERENCE_START, 2},
    {"\\ka", DECLINED, 0},
    {"{2}", QUANTIFIER_OPEN, 1},
    {"{a", LITERAL_OPEN_BRACE, 1},
    {"(", DECLINED, 0},
    {"[a", DECLINED, 0},
    {"\\d", DECLINED, 0},
#elif defined(LUA_PATTERN_SCANNER)
    {"\xe9", SOURCE_CHARACTER, 1},
    {"%\xe9", ESCAPED_CHARACTER, 2},
    {"%b()", DECLINED, 0},
    {"%a", DECLINED, 0},
    {"%", DECLINED, 0},
    {"$", DECLINED, 0},
    {"-a", DECLINED, 0},
#elif defined(POSIX_ERE_SCANNER)
    {"\xe9", SOURCE_CHARACTER, 1},
    {"(", DECLINED, 0},
    {"[:a:]", DECLINED, 0},
    {"\\(", DECLINED, 0},
#elif defined(PY_REGEX_SCANNER)
    {"\xe9", SOURCE_CHARACTER, 1},
    {"\\\xe9", ESCAPED_SOURCE_CHARACTER, 2},
    {"\\01", NUMERIC_ESCAPE_START, 1},
    {"(", DECLINED, 0},
    {"[a", DECLINED, 0},
    {"{2}", DECLINED, 0},
    {"#a", DECLINED, 0},
    {"\\b", DECLINED, 0},
#elif defined(RS_REGEX_SCANNER)
    {"(", OPEN_NORMAL, 1},
    {"[a", CLASS_OPEN, 1},
    {"\xe9", SOURCE_CHARACTER, 1},
    {"\\)a", LITERAL_ESCAPE, 2},
    {"\\\r\n", LITERAL_ESCAPE, 3},
    {"\\x41", HEX_BYTE, 2},
    {"\\\xe9", RECOVERY_BACKSLASH, 1},
    {"\\", DECLINED, 0},
    {"\\1", DECLINED, 0},
    {"\\b{start}", DECLINED, 0},
    {"\\x{110000}", DECLINED, 0},
    {")", DECLINED, 0},
#endif
    {"a", DECLINED, 0},
    {" a", DECLINED, 0},
    {"*", DECLINED, 0},
    {"", DECLINED, 0},
  };
  for (size_t index = 0; index < COUNT(cases); index++) {
    void *scanner = REGEX_SCANNER(create)();
#if defined(JS_REGEX_SCANNER)
    *(Scanner *)scanner =
      (Scanner){.capture_count = 2, .has_named_capture = true};
#endif
    check_recovery(
      scanner,
      cases[index].source,
      strlen(cases[index].source),
      cases[index].token,
      cases[index].end
    );
    REGEX_SCANNER(destroy)(scanner);
  }
}
#endif

#if defined(CMAKE_REGEX_SCANNER) || \
  defined(CPP_REGEX_SCANNER) || \
  defined(EL_REGEX_SCANNER) || \
  defined(GO_REGEX_SCANNER) || \
  defined(LUA_PATTERN_SCANNER) || \
  defined(POSIX_ERE_SCANNER) || \
  defined(PY_REGEX_SCANNER) || \
  defined(RS_REGEX_SCANNER)
static void test_recovery_supplies_an_actual_nul(void) {
  void *scanner = REGEX_SCANNER(create)();
  check_recovery(scanner, "\0a", 2, SOURCE_CHARACTER, 1);
  REGEX_SCANNER(destroy)(scanner);
}
#endif

#if defined(JS_REGEX_SCANNER) || defined(PCRE2_SCANNER)
static void test_unallocated_payload_declines_without_state(void) {
  void *scanner = REGEX_SCANNER(create)();
#if defined(JS_REGEX_SCANNER)
  ((Scanner *)scanner)->capture_count = 1;
#endif
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned length = serialize_state(scanner, buffer);
  assert(length > 0);
  REGEX_SCANNER(destroy)(scanner);
  REGEX_SCANNER(deserialize)(NULL, buffer, length);
  REGEX_SCANNER(deserialize)(NULL, NULL, 0);
  bool valid_symbols[TOKEN_COUNT] = {false};
  for (size_t index = 0; index < ERROR_SENTINEL; index++) {
    valid_symbols[index] = true;
  }
  assert_scans_decline(NULL, valid_symbols);
  REGEX_SCANNER(destroy)(NULL);
}
#endif

#if defined(CMAKE_REGEX_SCANNER) || \
  defined(CPP_REGEX_SCANNER) || \
  defined(LUA_PATTERN_SCANNER) || \
  defined(POSIX_ERE_SCANNER) || \
  defined(PY_REGEX_SCANNER)
static void test_stateless_lifecycle_and_serialization(void) {
  void *scanner = REGEX_SCANNER(create)();
  assert(scanner == NULL);
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  memset(buffer, SERIALIZATION_GUARD_BYTE, sizeof(buffer));
  assert(serialize_state(scanner, buffer) == 0);
  for (unsigned index = 0; index < sizeof(buffer); index += 1) {
    assert(buffer[index] == SERIALIZATION_GUARD_BYTE);
  }
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  REGEX_SCANNER(deserialize)(scanner, buffer, sizeof(buffer));
  REGEX_SCANNER(destroy)(scanner);
}
#endif

#if defined(CMAKE_REGEX_SCANNER) || \
  defined(CPP_REGEX_SCANNER) || \
  defined(EL_REGEX_SCANNER) || \
  defined(GO_REGEX_SCANNER) || \
  defined(JS_REGEX_SCANNER) || \
  defined(LUA_PATTERN_SCANNER)
static void check_token_bytes(
  void *scanner,
  const char *source,
  size_t length,
  TSSymbol token,
  bool accepted,
  size_t end
) {
  MockLexer mock = make_lexer(source, length);
  bool valid[TOKEN_COUNT] = {false};
  valid[token] = true;
  assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid) == accepted);
  if (accepted) {
    assert(mock.lexer.result_symbol == token);
    assert((mock.mark == SIZE_MAX ? mock.offset : mock.mark) == end);
  }
}

static void check_token(
  void *scanner,
  const char *source,
  TSSymbol token,
  bool accepted,
  size_t end
) {
  check_token_bytes(scanner, source, strlen(source), token, accepted, end);
}
#endif

#if defined(CMAKE_REGEX_SCANNER)
static void test_cmake_token_boundaries(void) {
  check_token(NULL, "-a", RANGE_OPERATOR, true, 1);
  check_token(NULL, "-]", RANGE_OPERATOR, false, 0);
  check_token(NULL, "-", RANGE_OPERATOR, false, 0);
  check_token_bytes(NULL, "-\0", 2, RANGE_OPERATOR, true, 1);
  check_token_bytes(NULL, "\\\0a", 3, LITERAL_ESCAPE, true, 2);
  check_token(NULL, "\\\xe9", SOURCE_CHARACTER, false, 0);
}
#elif defined(CPP_REGEX_SCANNER)
static void test_cpp_identity_escape_boundaries(void) {
  check_token(NULL, "\\_a", IDENTITY_ESCAPE, true, 2);
  check_token(NULL, "\\\r\n+", IDENTITY_ESCAPE, true, 3);
  check_token(NULL, "\\\ra", IDENTITY_ESCAPE, true, 2);
  check_token(NULL, "\\q", IDENTITY_ESCAPE, false, 0);
  check_token(NULL, "\\1", IDENTITY_ESCAPE, false, 0);
  check_token(NULL, "\\", IDENTITY_ESCAPE, false, 0);
  check_token_bytes(NULL, "\\\0a", 3, IDENTITY_ESCAPE, true, 2);
}

static void test_cpp_compound_boundaries(void) {
  check_token(NULL, "[a]", SET_OPENING, false, 0);
  check_token(NULL, "[:", SET_OPENING, true, 1);
  check_token(NULL, "[=", SET_OPENING, true, 1);
  check_token(NULL, "[.", COLLATING_OPENING, true, 1);
  check_token(NULL, "[:", COLLATING_OPENING, false, 0);
  check_token(NULL, "[=", COLLATING_OPENING, false, 0);
  check_token(NULL, "digit:]]", CLASS_NAME, true, 5);
  check_token(NULL, "x:]y:]", CLASS_NAME, true, 1);
  check_token(NULL, ":]", CLASS_NAME, false, 0);
  check_token(NULL, "..]]", COLLATING_NAME, true, 1);
  check_token(NULL, "a.]b=]", EQUIVALENCE_NAME, true, 4);
  check_token(NULL, "a.]", CLASS_NAME, true, 3);
  check_token(NULL, "", COLLATING_NAME, false, 0);
}
#endif

#if defined(EL_REGEX_SCANNER)
static void test_emacs_contextual_token_boundaries(void) {
  void *scanner = REGEX_SCANNER(create)();
  check_token(scanner, "$", END_ANCHOR, true, 1);
  check_token(scanner, "$\\|a", END_ANCHOR, true, 1);
  check_token(scanner, "$a", END_ANCHOR, false, 0);
  check_token(scanner, "\\(?2:", SPECIAL_GROUP_OPEN, true, 2);
  check_token(scanner, "\\(a", SPECIAL_GROUP_OPEN, false, 0);
  check_token(scanner, "\\{,02\\}", LITERAL_INTERVAL_OPEN, true, 2);
  check_token(scanner, "\\{,x\\}", LITERAL_INTERVAL_OPEN, false, 0);
  check_token(scanner, "-]", RANGE_OPERATOR, false, 0);
  check_token_bytes(scanner, "\\\0", 2, ESCAPED_CHARACTER, true, 2);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_emacs_class_closer_is_searched_once(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool valid[TOKEN_COUNT] = {[CLASS_OPEN] = true, [CLASS_LITERAL_OPEN] = true};
  const struct {
    const char *source;
    enum Token token;
    size_t offset;
  } searches[] = {
    {"[:a[:b]", CLASS_LITERAL_OPEN, 7},
    {"[:a[:b] :]", CLASS_OPEN, 9},
  };
  for (size_t i = 0; i < sizeof(searches) / sizeof(searches[0]); i++) {
    const char *source = searches[i].source;
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    MockLexer first = make_lexer(source, strlen(source));
    assert(REGEX_SCANNER(scan)(scanner, &first.lexer, valid));
    assert(first.lexer.result_symbol == searches[i].token);
    assert(first.mark == 1 && first.offset == searches[i].offset);
    char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned length = serialize_state(scanner, buffer);
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    REGEX_SCANNER(deserialize)(scanner, buffer, length);
    MockLexer next = make_lexer("[:b] :]", 7);
    assert(REGEX_SCANNER(scan)(scanner, &next.lexer, valid));
    assert(next.lexer.result_symbol == CLASS_LITERAL_OPEN);
    assert(next.mark == 1 && next.offset == 3);
    MockLexer named = make_lexer("[:word:]", 8);
    assert(REGEX_SCANNER(scan)(scanner, &named.lexer, valid));
    assert(named.lexer.result_symbol == CLASS_OPEN && named.mark == 1);
  }
  REGEX_SCANNER(destroy)(scanner);
}
#endif

#if defined(GO_REGEX_SCANNER)
static void test_go_class_boundaries(void) {
  void *scanner = REGEX_SCANNER(create)();
  check_token(scanner, "[\r:alpha:\r]", ASCII_OPEN, true, 1);
  check_token(scanner, "[:unknown:]", ASCII_OPEN, true, 1);
  check_token(scanner, "[:alpha]\r", ASCII_OPEN, false, 0);
  check_token(scanner, "-\r]", RANGE_OPERATOR, false, 0);
  check_token(scanner, "-\r\\x41", RANGE_OPERATOR, true, 1);
  check_token(scanner, "\\\r-", LITERAL_ESCAPE, true, 3);
  check_token(scanner, "\\\r", LITERAL_ESCAPE, false, 0);
  check_token_bytes(scanner, "\\\0", 2, LITERAL_ESCAPE, true, 2);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_go_ascii_closer_is_searched_once(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool valid[TOKEN_COUNT] = {[ASCII_OPEN] = true, [CLASS_CHARACTER] = true};
  const struct {
    const char *source;
    enum Token token;
    size_t offset;
  } searches[] = {
    {"[:a[:b]", CLASS_CHARACTER, 7},
    {"[:a[:b] :\r]", ASCII_OPEN, 10},
  };
  for (size_t i = 0; i < sizeof(searches) / sizeof(searches[0]); i++) {
    const char *source = searches[i].source;
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    MockLexer first = make_lexer(source, strlen(source));
    assert(REGEX_SCANNER(scan)(scanner, &first.lexer, valid));
    assert(first.lexer.result_symbol == searches[i].token);
    assert(first.mark == 1 && first.offset == searches[i].offset);
    char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned length = serialize_state(scanner, buffer);
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    REGEX_SCANNER(deserialize)(scanner, buffer, length);
    MockLexer next = make_lexer("[:b] :]", 7);
    assert(REGEX_SCANNER(scan)(scanner, &next.lexer, valid));
    assert(next.lexer.result_symbol == CLASS_CHARACTER);
    assert(next.mark == 1 && next.offset == 3);
    check_token(scanner, "[:^alpha\r:]", ASCII_OPEN, true, 1);
  }
  REGEX_SCANNER(destroy)(scanner);
}

static void test_go_flag_setting_ends_before_the_body(void) {
  void *scanner = REGEX_SCANNER(create)();
  check_token(scanner, "(\r?i\r-m\r)", FLAG_OPEN, true, 1);
  check_token(scanner, "(?)", FLAG_OPEN, true, 1);
  check_token(scanner, "(?i:a)", FLAG_OPEN, false, 0);
  check_token(scanner, "(?P<n>a)", FLAG_OPEN, false, 0);
  check_token(scanner, "(a)", FLAG_OPEN, false, 0);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_go_python_mark_may_contain_ignored_returns(void) {
  void *scanner = REGEX_SCANNER(create)();
  check_token(scanner, "?\r\rP\r<n>", PYTHON_QUESTION, true, 4);
  check_token(scanner, "?\r:P", PYTHON_QUESTION, false, 0);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_go_count_lookahead_and_quote_state(void) {
  void *scanner = REGEX_SCANNER(create)();
  assert(scanner);
  check_token(scanner, "{1\r2,\r3\r4\r}", LITERAL_BRACE, false, 0);
  check_token(scanner, "{0\r1}", LITERAL_BRACE, true, 1);
  check_token(scanner, "{1,02}", LITERAL_BRACE, true, 1);
  check_token(scanner, "\\\rQ", QUOTE_START, true, 3);
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned length = serialize_state(scanner, buffer);
  assert(length > 0);
  check_token(scanner, "{2}", QUOTED_CHARACTER, true, 1);
  check_token(scanner, "\\\rQ", QUOTED_CHARACTER, true, 1);
  check_token(scanner, "\\\rE", QUOTE_END, true, 3);
  check_token(scanner, "+", QUOTED_CHARACTER, false, 0);
  REGEX_SCANNER(deserialize)(scanner, buffer, length);
  check_token(scanner, "+", QUOTED_CHARACTER, true, 1);
  check_token(scanner, "\\E", QUOTED_CHARACTER, false, 0);
  check_token(scanner, "*", QUOTED_CHARACTER, true, 1);
  check_recovery(scanner, "+", 1, QUOTED_CHARACTER, 1);
  check_recovery(scanner, "\\E", 2, DECLINED, 0);
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  check_token(scanner, "\\E", QUOTE_END, false, 0);
  check_token_bytes(scanner, "\0", 1, SOURCE_CHARACTER, true, 1);
  REGEX_SCANNER(destroy)(scanner);
}
#elif defined(JS_REGEX_SCANNER)
static void test_serialization_and_reset(void) {
  Scanner *scanner = REGEX_SCANNER(create)();
  assert(scanner != NULL);
  const uint32_t counts[] = {
    0,
    1,
    UINT8_MAX,
    (uint32_t)UINT8_MAX + 1,
    UINT16_MAX,
    (uint32_t)UINT16_MAX + 1,
    UINT32_MAX
  };
  for (size_t index = 0; index < COUNT(counts); index++) {
    for (unsigned flags = 0; flags < 2; flags++) {
      *scanner = (Scanner){
        .capture_count = counts[index],
        .has_named_capture = flags != 0
      };
      char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
      unsigned length = serialize_state(scanner, buffer);
      assert((length == 0) == (counts[index] == 0 && flags == 0));
      Scanner restored = {
        .capture_count = UINT32_MAX,
        .has_named_capture = true
      };
      REGEX_SCANNER(deserialize)(&restored, buffer, length);
      assert(restored.capture_count == counts[index]);
      assert(restored.has_named_capture == scanner->has_named_capture);
    }
  }
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  assert(scanner->capture_count == 0 && !scanner->has_named_capture);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_capture_context_and_failed_scan(void) {
  Scanner scanner = {0};
  const char source[] = "\\1[(a)](?<x>b)(?:c)(?<=d)(e)\\k<x>";
  check_token_bytes(
    &scanner,
    source,
    sizeof(source) - 1,
    PATTERN_START,
    true,
    0
  );
  assert(scanner.capture_count == 2 && scanner.has_named_capture);
  check_token(&scanner, "\\2", DECIMAL_START, true, 1);
  Scanner expected = scanner;
  check_token(&scanner, "\\3", DECIMAL_START, false, 0);
  check_token(&scanner, "\\377", OCTAL_START, true, 1);
  check_token(&scanner, "\\0a", NULL_ZERO, true, 2);
  check_token(&scanner, "\\x41", HEX_START, true, 2);
  check_token(&scanner, "\\cZ", CONTROL_START, true, 2);
  check_token(&scanner, "\\.", IDENTITY_SOURCE, true, 2);
  assert(scanner.capture_count == expected.capture_count);
  assert(scanner.has_named_capture == expected.has_named_capture);
  check_token(&scanner, "", PATTERN_START, true, 0);
  assert(scanner.capture_count == 0 && !scanner.has_named_capture);
}

static void test_capture_context_stops_at_the_lexer_boundary(void) {
  Scanner scanner = {0};
  const char nul_before_capture[] = "\\1\\k<x>\0(?<x>a)";
  const struct {
    const char *source;
    size_t length;
    uint32_t captures;
    bool named;
  } cases[] = {
    {"\\1/; /(?<outside>a)/", 2, 0, false},
    {nul_before_capture, sizeof(nul_before_capture) - 1, 1, true},
    {nul_before_capture, 0, 0, false},
    {"(?<x>a)/; /\\1\\k<x>/", 7, 0, false},
    {"\\1(?<x>a)/; /(b)/", 9, 1, false},
    {"[\\k](?<x>a)", 11, 0, true},
    {"(a)[\\1]\\\\1\\0", 12, 0, false},
    {"\\1()/; /(?<outside>a)/", 4, 1, false},
  };
  for (size_t i = 0; i < COUNT(cases); i++) {
    check_token_bytes(
      &scanner,
      cases[i].source,
      cases[i].length,
      PATTERN_START,
      true,
      0
    );
    assert(scanner.capture_count == cases[i].captures);
    assert(scanner.has_named_capture == cases[i].named);
  }
}
static void test_identifier_unicode_tokens(void) {
  Scanner scanner = {0};
  check_token(&scanner, "\\uD800\\uDC00", UNICODE_PAIR_START, true, 2);
  check_token(&scanner, "\\uD800", UNICODE_LEAD_START, true, 2);
  check_token(&scanner, "\\uDC00", UNICODE_TRAIL_START, true, 2);
  check_token(&scanner, "\\u0041", UNICODE_NON_SURROGATE_START, true, 2);
  check_token(&scanner, "\\u{000010FFFF}", UNICODE_CODE_POINT_START, true, 2);
  check_token(&scanner, "\\u{6", UNICODE_CODE_POINT_START, true, 2);
  check_token(&scanner, "\\u{6x", UNICODE_CODE_POINT_START, false, 0);
  check_token(&scanner, "\\u{110000}", UNICODE_CODE_POINT_START, false, 0);
  check_token(
    &scanner,
    "\\u{999999999999999999999}",
    UNICODE_CODE_POINT_START,
    false,
    0
  );
  check_token(&scanner, "\\uDC00", UNICODE_PAIR_SEPARATOR, true, 2);
}

static void test_identifier_text_lookahead_stops_at_the_name_boundary(void) {
  Scanner scanner = {0};
  static const struct {
    const char *source;
    enum Token token;
    size_t end;
  } cases[] = {
    {"1a>", IDENTIFIER_TEXT, 0},
    {"1a>", IDENTIFIER_PART_TEXT, 2},
    {"$_a1>x", IDENTIFIER_TEXT, 4},
    {"\xe9_1\xd7x>", IDENTIFIER_TEXT, 4},
    {"a1", IDENTIFIER_TEXT, 2},
  };
  for (unsigned i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    bool valid[TOKEN_COUNT] = {false};
    valid[cases[i].token] = true;
    assert(!REGEX_SCANNER(scan)(&scanner, &mock.lexer, valid));
    assert(mock.offset == cases[i].end);
  }
}

#elif defined(LUA_PATTERN_SCANNER)
static void test_lua_token_boundaries(void) {
  check_token(NULL, "$", END_ANCHOR, true, 1);
  check_token_bytes(NULL, "$\0", 2, END_ANCHOR, false, 0);
  check_token(NULL, "-a", RANGE_OPERATOR, true, 1);
  check_token_bytes(NULL, "-\0", 2, RANGE_OPERATOR, true, 1);
  check_token(NULL, "-]", RANGE_OPERATOR, false, 0);
  check_token(NULL, "-", RANGE_OPERATOR, false, 0);
  check_token_bytes(NULL, "%\0a", 3, ESCAPED_CHARACTER, true, 2);
  check_token_bytes(NULL, "%\0a", 3, SOURCE_CHARACTER, false, 0);
}

#elif defined(PCRE2_SCANNER)
static bool scan_pcre2(void *scanner, const char *source, TSSymbol token) {
  MockLexer mock = make_lexer(source, strlen(source));
  bool valid[TOKEN_COUNT] = {false};
  valid[token] = true;
  bool emitted = REGEX_SCANNER(scan)(scanner, &mock.lexer, valid);
  if (emitted) assert(mock.lexer.result_symbol == token);
  return emitted;
}

static void check_pcre2_recovery(
  void *scanner,
  const char *source,
  TSSymbol token,
  size_t end
) {
  check_recovery(scanner, source, strlen(source), token, end);
}

static void test_pcre2_recovery_in_a_header_preserves_state(void) {
  void *scanner = REGEX_SCANNER(create)();
  ((Scanner *)scanner)->context = IN_HEADER;
  bool valid[TOKEN_COUNT];
  for (size_t index = 0; index < TOKEN_COUNT; index++) valid[index] = true;
  assert_scans_decline(scanner, valid);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_pcre2_recovery_respects_serialized_lexical_context(void) {
  void *scanner = REGEX_SCANNER(create)();
  void *restored = REGEX_SCANNER(create)();
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  const struct {
    const char *source;
    TSSymbol token;
  } openers[] = {
    {"(?<name>", SCOPE_OPEN},
    {"(?(1)", CONDITION_OPEN},
    {"(?C", ITEM_OPEN},
    {"(?#", COMMENT_OPEN},
  };
  for (unsigned i = 0; i < COUNT(openers); i++) {
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    assert(scan_pcre2(scanner, "(", CAPTURE_OPEN));
    assert(scan_pcre2(scanner, "a", LITERAL_CHARACTER));
    assert(scan_pcre2(scanner, openers[i].source, openers[i].token));
    unsigned length = serialize_state(scanner, buffer);
    REGEX_SCANNER(deserialize)(restored, buffer, length);
    check_pcre2_recovery(restored, "|", DECLINED, 0);
    check_pcre2_recovery(restored, "x", DECLINED, 0);
    check_pcre2_recovery(restored, " ", DECLINED, 0);
    check_pcre2_recovery(restored, ")", ITEM_CLOSE, 1);
    check_pcre2_recovery(restored, "|", PIPE, 1);
    check_pcre2_recovery(restored, ")", SCOPE_CLOSE, 1);
    check_pcre2_recovery(restored, ")", ITEM_CLOSE, 1);

    REGEX_SCANNER(deserialize)(restored, buffer, length);
    bool valid[TOKEN_COUNT] = {false};
    valid[PATTERN_CONTEXT] = true;
    assert_scan_declines(restored, valid, "", 0);
    MockLexer mock = make_lexer("*", 1);
    assert(REGEX_SCANNER(scan)(restored, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == PATTERN_CONTEXT);
    assert(mock.offset == 0);
    assert_scan_declines(restored, valid, "*", 1);
    ((Scanner *)scanner)->context = IN_PATTERN;
    char expected[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned expected_length = serialize_state(scanner, expected);
    length = serialize_state(restored, buffer);
    assert(length == expected_length);
    assert(memcmp(buffer, expected, length) == 0);
    check_pcre2_recovery(restored, "|", PIPE, 1);
    check_pcre2_recovery(restored, ")", SCOPE_CLOSE, 1);
  }

  for (unsigned in_class = 0; in_class < 2; in_class++) {
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    assert(scan_pcre2(scanner, "(", CAPTURE_OPEN));
    if (in_class) assert(scan_pcre2(scanner, "[", CLASS_OPEN));
    bool valid[TOKEN_COUNT] = {false};
    valid[HEX_SHORT_PREFIX] = true;
    valid[CLASS_CHARACTER] = in_class;
    MockLexer mock = make_lexer("\\xG", 3);
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == HEX_SHORT_PREFIX);
    assert(mock.mark == 2);
    unsigned length = serialize_state(scanner, buffer);
    REGEX_SCANNER(deserialize)(restored, buffer, length);
    const TSSymbol character = in_class ? CLASS_CHARACTER : LITERAL_CHARACTER;
    check_pcre2_recovery(restored, "G", character, 1);
    check_pcre2_recovery(restored, "4", character, 1);
    check_pcre2_recovery(restored, "|", in_class ? CLASS_CHARACTER : PIPE, 1);
    check_pcre2_recovery(
      restored,
      ")",
      in_class ? CLASS_CHARACTER : SCOPE_CLOSE,
      1
    );
  }

  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  assert(scan_pcre2(scanner, "(?|", SCOPE_OPEN));
  assert(scan_pcre2(scanner, "nxx", ENABLE_FLAGS));
  assert(scan_pcre2(scanner, "(?<name>", SCOPE_OPEN));
  assert(scan_pcre2(scanner, "a", LITERAL_CHARACTER));
  unsigned length = serialize_state(scanner, buffer);
  REGEX_SCANNER(deserialize)(restored, buffer, length);
  check_pcre2_recovery(restored, "\\j", DECLINED, 0);
  check_pcre2_recovery(restored, "\\Q", QUOTE_START, 2);
  length = serialize_state(restored, buffer);
  REGEX_SCANNER(deserialize)(scanner, buffer, length);
  check_pcre2_recovery(scanner, ")", LITERAL_CHARACTER, 1);
  check_pcre2_recovery(scanner, "|", LITERAL_CHARACTER, 1);
  check_pcre2_recovery(scanner, "\\E", QUOTE_END, 2);
  check_pcre2_recovery(scanner, ")", SCOPE_CLOSE, 1);
  check_pcre2_recovery(scanner, "|", PIPE, 1);
  assert(((Scanner *)scanner)->captures == 0);
  assert(((Scanner *)scanner)->flags == (NO_CAPTURE | EXTENDED_MORE));
  check_pcre2_recovery(scanner, ")", SCOPE_CLOSE, 1);
  assert(((Scanner *)scanner)->captures == 1);
  assert(((Scanner *)scanner)->flags == 0);
  REGEX_SCANNER(destroy)(scanner);
  REGEX_SCANNER(destroy)(restored);
}

static void test_pcre2_only_an_outer_class_returns_to_the_pattern(void) {
  for (unsigned nested = 0; nested < 2; nested++) {
    void *scanner = REGEX_SCANNER(create)();
    void *restored = REGEX_SCANNER(create)();
    const bool valid[TOKEN_COUNT] = {
      [CLASS_OPEN] = true,
      [CLASS_WHITESPACE] = nested
    };
    MockLexer mock = make_lexer("[a]", 3);
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == CLASS_OPEN);
    char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned length = serialize_state(scanner, buffer);
    REGEX_SCANNER(deserialize)(restored, buffer, length);
    check_pcre2_recovery(restored, "^", CLASS_CHARACTER, 1);
    check_pcre2_recovery(restored, "-", CLASS_HYPHEN, 1);
    check_pcre2_recovery(restored, "]", CLASS_CLOSE, 1);
    check_pcre2_recovery(restored, "|", nested ? DECLINED : PIPE, 1);
    REGEX_SCANNER(destroy)(scanner);
    REGEX_SCANNER(destroy)(restored);
  }
}

static void test_pcre2_recovery_supplies_pattern_tokens(void) {
  const struct {
    const char *flags;
    const char *source;
    TSSymbol token;
    size_t end;
  } cases[] = {
    {"", "xyz", LITERAL_CHARACTER, 1},
    {"", "#text", LITERAL_CHARACTER, 1},
    {"", " \t", LITERAL_CHARACTER, 1},
    {"", "{text", LITERAL_CHARACTER, 1},
    {"xx", " \t\nabc", VERBOSE_WHITESPACE, 3},
    {"x", "#text\nabc", COMMENT_MARKER, 1},
  };
  void *scanner = REGEX_SCANNER(create)();
  void *restored = REGEX_SCANNER(create)();
  for (unsigned i = 0; i < COUNT(cases); i++) {
    REGEX_SCANNER(deserialize)(scanner, NULL, 0);
    if (*cases[i].flags)
      assert(scan_pcre2(scanner, cases[i].flags, ENABLE_FLAGS));
    assert(scan_pcre2(scanner, "a", LITERAL_CHARACTER));
    char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned length = serialize_state(scanner, buffer);
    REGEX_SCANNER(deserialize)(restored, buffer, length);
    check_pcre2_recovery(
      restored,
      cases[i].source,
      cases[i].token,
      cases[i].end
    );
    assert(scan_pcre2(scanner, cases[i].source, cases[i].token));
    char expected[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned expected_length = serialize_state(scanner, expected);
    length = serialize_state(restored, buffer);
    assert(length == expected_length);
    assert(memcmp(buffer, expected, length) == 0);
  }
  check_pcre2_recovery(restored, "", DECLINED, 0);
  check_pcre2_recovery(restored, "{2,3}", DECLINED, 0);
  REGEX_SCANNER(destroy)(scanner);
  REGEX_SCANNER(destroy)(restored);
}

static void test_pcre2_lookahead_preserves_escape_and_class_openers(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool valid[TOKEN_COUNT] = {
    [CLASS_OPEN] = true,
    [NAMED_UNICODE_PREFIX] = true,
    [PROPERTY_PREFIX] = true,
    [G_PREFIX] = true,
    [K_PREFIX] = true
  };
  const char *const declined[] = {
    "[:a:]",
    "\\p1",
    "\\p{L.}",
    "\\ga",
    "\\g<n.>",
    "\\k1",
    "\\k'n>",
  };
  for (unsigned i = 0; i < COUNT(declined); i++)
    assert_scan_declines(scanner, valid, declined[i], strlen(declined[i]));
  valid[POSIX_OPEN] = true;
  const struct {
    const char *source;
    TSSymbol token;
    size_t end;
  } cases[] = {
    {"[:a:]", POSIX_OPEN, 1},
    {"[:a]", CLASS_OPEN, 1},
    {"\\N{U+ \t}", NAMED_UNICODE_PREFIX, 2},
    {"\\pL", PROPERTY_PREFIX, 2},
    {"\\p{ ^sc:L_1 }", PROPERTY_PREFIX, 2},
    {"\\g-1", G_PREFIX, 2},
    {"\\g{ n }", G_PREFIX, 2},
    {"\\k<\xe9>", K_PREFIX, 2},
  };
  for (unsigned i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == cases[i].token);
    assert(mock.mark == cases[i].end);
    assert(mock.offset == mock.length - 1);
  }
  REGEX_SCANNER(destroy)(scanner);
}

static void test_pcre2_introducers_are_supplied_at_the_input_end(void) {
  void *scanner = REGEX_SCANNER(create)();
  const bool valid[TOKEN_COUNT] = {
    [CONTROL_PREFIX] = true,
    [HEX_BRACE_PREFIX] = true,
    [OCTAL_BRACE_PREFIX] = true,
    [NAMED_UNICODE_PREFIX] = true,
    [CHARACTER_CLASS_ESCAPE] = true,
    [PROPERTY_PREFIX] = true,
    [G_PREFIX] = true,
    [K_PREFIX] = true
  };
  const struct {
    const char *source;
    TSSymbol token;
  } cases[] = {
    {"\\c", CONTROL_PREFIX},
    {"\\x{4", HEX_BRACE_PREFIX},
    {"\\o{", OCTAL_BRACE_PREFIX},
    {"\\N{U+4", NAMED_UNICODE_PREFIX},
    {"\\p", PROPERTY_PREFIX},
    {"\\p{L", PROPERTY_PREFIX},
    {"\\g{-", G_PREFIX},
    {"\\k<n", K_PREFIX},
  };
  for (unsigned i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == cases[i].token);
    assert(mock.mark == 2);
  }
  assert_scan_declines(scanner, valid, "\\N{2", 4);
  REGEX_SCANNER(destroy)(scanner);
}

static void
test_pcre2_question_mark_joins_only_callouts_and_python_groups(void) {
  void *scanner = REGEX_SCANNER(create)();
  const bool valid[TOKEN_COUNT] = {
    [CALLOUT_QUESTION] = true,
    [PYTHON_QUESTION] = true
  };
  const struct {
    const char *source;
    TSSymbol token;
  } cases[] = {
    {"?C1", CALLOUT_QUESTION},
    {"?P<n>", PYTHON_QUESTION},
  };
  for (unsigned i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == cases[i].token);
    assert(mock.offset == 2);
  }
  assert_scan_declines(scanner, valid, "?:P", 3);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_pcre2_group_name_lookahead_stops_at_the_name_boundary(void) {
  void *scanner = REGEX_SCANNER(create)();
  const bool valid[TOKEN_COUNT] = {[GROUP_NAME] = true};
  static const struct {
    const char *source;
    size_t end;
  } cases[] = {
    {"1name", 0},
    {"_a1>x", 3},
    {"\xe9_1\xd7x>", 4},
    {"a\xd7x\xd7x", 2},
    {"a1", 2},
  };
  for (unsigned i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    assert(!REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.offset == cases[i].end);
  }
  REGEX_SCANNER(destroy)(scanner);
}

static void test_pcre2_complete_state_roundtrip_and_reset(void) {
  void *scanner = REGEX_SCANNER(create)();
  void *restored = REGEX_SCANNER(create)();
  assert(scan_pcre2(scanner, "(?|", SCOPE_OPEN));
  assert(scan_pcre2(scanner, "nxx", ENABLE_FLAGS));
  assert(scan_pcre2(scanner, "(?<name>", SCOPE_OPEN));
  assert(scan_pcre2(scanner, "\\Q", QUOTE_START));
  char before[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  char after[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned length = serialize_state(scanner, before);
  REGEX_SCANNER(deserialize)(restored, before, length);
  assert(serialize_state(restored, after) == length);
  assert(memcmp(before, after, length) == 0);
  bool disabled[TOKEN_COUNT] = {false};
  assert_scans_decline(restored, disabled);
  const bool closing[TOKEN_COUNT] = {[QUOTE_END] = true};
  assert_scan_declines(restored, closing, "x", 1);
  assert_scan_declines(restored, closing, "\\x", 2);
  assert(scan_pcre2(restored, "\\E", QUOTE_END));
  assert(scan_pcre2(restored, ")", SCOPE_CLOSE));
  assert(scan_pcre2(restored, "|", PIPE));
  assert(scan_pcre2(restored, ")", SCOPE_CLOSE));
  REGEX_SCANNER(deserialize)(restored, NULL, 0);
  assert(serialize_state(restored, after) == SERIAL_HEADER);
  assert(!scan_pcre2(restored, ")", SCOPE_CLOSE));
  assert(scan_pcre2(restored, "(", CAPTURE_OPEN));
  REGEX_SCANNER(destroy)(scanner);
  REGEX_SCANNER(destroy)(restored);
}

static void test_pcre2_scope_restoration_across_deep_plain_groups(void) {
  Scanner *scanner = REGEX_SCANNER(create)();
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  const unsigned depth = 2000;
  for (unsigned i = 0; i < depth; i++)
    assert(scan_pcre2(scanner, "(", CAPTURE_OPEN));
  assert(serialize_state(scanner, buffer) == SERIAL_HEADER);
  assert(scan_pcre2(scanner, "(?|", SCOPE_OPEN));
  assert(scan_pcre2(scanner, "(", CAPTURE_OPEN));
  assert(scan_pcre2(scanner, ")", SCOPE_CLOSE));
  assert(scan_pcre2(scanner, "n", ENABLE_FLAGS));
  assert(scan_pcre2(scanner, "|", PIPE));
  assert(scanner->captures == depth);
  assert(scanner->flags == NO_CAPTURE);
  for (unsigned i = 0; i < depth; i++)
    assert(scan_pcre2(scanner, "(", NO_CAPTURE_OPEN));
  assert(scan_pcre2(scanner, "xx", ENABLE_FLAGS));
  unsigned length = serialize_state(scanner, buffer);
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  REGEX_SCANNER(deserialize)(scanner, buffer, length);
  assert(scanner->flags == (NO_CAPTURE | EXTENDED_MORE));
  for (unsigned i = 0; i < depth; i++)
    assert(scan_pcre2(scanner, ")", SCOPE_CLOSE));
  assert(scanner->flags == NO_CAPTURE);
  assert(scan_pcre2(scanner, ")", SCOPE_CLOSE));
  assert(scanner->flags == 0);
  assert(scanner->captures == depth + 1);
  assert(scanner->plain_depth == depth);
  assert(serialize_state(scanner, buffer) == SERIAL_HEADER);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_pcre2_flag_changes_fill_the_last_scope_byte(void) {
  Scanner *scanner = REGEX_SCANNER(create)();
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  const unsigned capacity = sizeof(scanner->scopes);
  for (unsigned i = 0; i < capacity; i++) {
    assert(scan_pcre2(scanner, "(?:", SCOPE_OPEN));
    assert(scan_pcre2(scanner, "x", i % 2 ? DISABLE_FLAGS : ENABLE_FLAGS));
  }
  assert(serialize_state(scanner, buffer) == sizeof(buffer));
  assert(scan_pcre2(scanner, "(?:", SCOPE_OPEN));
  const bool change[TOKEN_COUNT] = {[DISABLE_FLAGS] = true};
  assert_scan_declines(scanner, change, "x", 1);
  assert(scan_pcre2(scanner, ")", SCOPE_CLOSE));
  REGEX_SCANNER(deserialize)(scanner, buffer, sizeof(buffer));
  for (unsigned i = capacity; i > 0; i--) {
    assert(scanner->flags == (i % 2 ? EXTENDED : 0));
    assert(scan_pcre2(scanner, ")", SCOPE_CLOSE));
  }
  assert(scanner->flags == 0);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_pcre2_full_scope_buffer_preserves_pending_restorations(void) {
  Scanner *scanner = REGEX_SCANNER(create)();
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned count = 0;
  while (count < sizeof(buffer) && scan_pcre2(scanner, "(?|", SCOPE_OPEN))
    count++;
  assert(count == sizeof(scanner->scopes) / 3);
  const bool open[TOKEN_COUNT] = {[SCOPE_OPEN] = true};
  assert_scan_declines(scanner, open, "(?|", 3);
  unsigned length = serialize_state(scanner, buffer);
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  REGEX_SCANNER(deserialize)(scanner, buffer, length);
  for (unsigned i = 0; i < count; i++)
    assert(scan_pcre2(scanner, ")", SCOPE_CLOSE));
  assert(!scan_pcre2(scanner, ")", SCOPE_CLOSE));
  assert(serialize_state(scanner, buffer) == SERIAL_HEADER);
  REGEX_SCANNER(destroy)(scanner);
}
#elif defined(POSIX_ERE_SCANNER)
static void enable_compound_payload(bool *valid_symbols, bool collating) {
  if (collating) {
    valid_symbols[COLLATING_SYMBOL_SINGLE] = true;
    valid_symbols[COLLATING_SYMBOL_MULTI] = true;
    valid_symbols[COLLATING_SYMBOL_META] = true;
  } else {
    valid_symbols[EQUIVALENCE_CLASS_SINGLE] = true;
    valid_symbols[EQUIVALENCE_CLASS_MULTI] = true;
  }
}

static void test_compound_payloads_end_at_their_closer_or_the_input_end(void) {
  static const struct {
    const char *source;
    bool collating;
    TSSymbol token;
    size_t length;
  } cases[] = {
    {"a.]", true, COLLATING_SYMBOL_SINGLE, 1},
    {"ch.]", true, COLLATING_SYMBOL_MULTI, 2},
    {"a.b.]", true, COLLATING_SYMBOL_MULTI, 3},
    {"].]", true, COLLATING_SYMBOL_META, 1},
    {"^.]", true, COLLATING_SYMBOL_META, 1},
    {"-.]", true, COLLATING_SYMBOL_META, 1},
    {"a=]", false, EQUIVALENCE_CLASS_SINGLE, 1},
    {"ch=]", false, EQUIVALENCE_CLASS_MULTI, 2},
    {"^=]", false, EQUIVALENCE_CLASS_SINGLE, 1},
    {"a", true, COLLATING_SYMBOL_SINGLE, 1},
    {"^", true, COLLATING_SYMBOL_META, 1},
    {"abc", true, COLLATING_SYMBOL_MULTI, 3},
    {"a.", true, COLLATING_SYMBOL_MULTI, 2},
    {"a=]", true, COLLATING_SYMBOL_MULTI, 3},
    {"^", false, EQUIVALENCE_CLASS_SINGLE, 1},
    {"a=", false, EQUIVALENCE_CLASS_MULTI, 2},
    {"a.]", false, EQUIVALENCE_CLASS_MULTI, 3},
  };
  for (unsigned index = 0; index < COUNT(cases); index += 1) {
    bool valid_symbols[TOKEN_COUNT] = {false};
    enable_compound_payload(valid_symbols, cases[index].collating);
    MockLexer mock =
      make_lexer(cases[index].source, strlen(cases[index].source));
    assert(REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols));
    assert(mock.lexer.result_symbol == cases[index].token);
    assert(mock.mark == cases[index].length);
  }
}

static void test_empty_payloads_are_not_emitted(void) {
  static const struct {
    const char *source;
    bool collating;
  } cases[] = {
    {".]", true},
    {"=]", false},
    {"", true},
    {"", false},
  };
  for (unsigned index = 0; index < COUNT(cases); index += 1) {
    bool valid_symbols[TOKEN_COUNT] = {false};
    enable_compound_payload(valid_symbols, cases[index].collating);
    MockLexer mock =
      make_lexer(cases[index].source, strlen(cases[index].source));
    assert(!REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols));
  }
}

static void test_compound_payloads_respect_enabled_token_types(void) {
  static const struct {
    const char *source;
    TSSymbol enabled;
    bool emitted;
  } cases[] = {
    {"^.]", COLLATING_SYMBOL_META, true},
    {"a.]", COLLATING_SYMBOL_SINGLE, true},
    {"ab.]", COLLATING_SYMBOL_MULTI, true},
    {"ab.]", COLLATING_SYMBOL_SINGLE, false},
    {"a.]", COLLATING_SYMBOL_MULTI, false},
    {"^.]", COLLATING_SYMBOL_SINGLE, false},
    {"a=]", EQUIVALENCE_CLASS_SINGLE, true},
    {"ab=]", EQUIVALENCE_CLASS_SINGLE, false},
    {"a=]", EQUIVALENCE_CLASS_MULTI, false},
  };
  for (size_t index = 0; index < COUNT(cases); index++) {
    bool valid_symbols[TOKEN_COUNT] = {false};
    valid_symbols[cases[index].enabled] = true;
    MockLexer mock =
      make_lexer(cases[index].source, strlen(cases[index].source));
    assert(
      REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols) ==
      cases[index].emitted
    );
    if (cases[index].emitted)
      assert(mock.lexer.result_symbol == cases[index].enabled);
  }
}

static void test_trailing_bracket_hyphen_requires_a_closing_bracket(void) {
  static const struct {
    const char *source;
    bool emitted;
  } cases[] = {
    {"-]", true},
    {"-a", false},
    {"-", false},
    {"--]", false},
    {"a]", false},
  };
  for (unsigned index = 0; index < COUNT(cases); index += 1) {
    bool valid_symbols[TOKEN_COUNT] = {false};
    valid_symbols[TRAILING_BRACKET_HYPHEN] = true;
    MockLexer mock =
      make_lexer(cases[index].source, strlen(cases[index].source));
    if (!cases[index].emitted) {
      assert(!REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols));
      continue;
    }
    assert(REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols));
    assert(mock.lexer.result_symbol == TRAILING_BRACKET_HYPHEN);
    assert(mock.mark == 1);
  }
}

static void test_literal_bracket_does_not_split_compound_openers(void) {
  static const struct {
    const char *source;
    bool emitted;
  } cases[] = {
    {"[", true},
    {"[]", true},
    {"[x", true},
    {"[.", false},
    {"[=", false},
    {"[:", false},
  };
  for (size_t index = 0; index < COUNT(cases); index++) {
    bool valid_symbols[TOKEN_COUNT] = {false};
    valid_symbols[BRACKET_OPEN_CHARACTER] = true;
    MockLexer mock =
      make_lexer(cases[index].source, strlen(cases[index].source));
    assert(
      REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols) ==
      cases[index].emitted
    );
    if (cases[index].emitted) {
      assert(mock.lexer.result_symbol == BRACKET_OPEN_CHARACTER);
      assert(mock.offset == 1);
    }
  }
}

#elif defined(PY_REGEX_SCANNER)
static void assert_token(const char *source, TSSymbol token, size_t length) {
  MockLexer mock = make_lexer(source, strlen(source));
  bool valid_symbols[TOKEN_COUNT] = {false};
  valid_symbols[token] = true;
  assert(REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols));
  assert(mock.lexer.result_symbol == token);
  assert((mock.mark == SIZE_MAX ? mock.offset : mock.mark) == length);
}

static void test_token_ranges_follow_the_grammar_context(void) {
  static const struct {
    const char *source;
    TSSymbol token;
    size_t length;
  } cases[] = {
    {"(?#text)", COMMENT_OPEN, 1},
    {"?P<n>", PYTHON_QUESTION, 2},
    {"{", LITERAL_OPEN_BRACE, 1},
    {"{1", LITERAL_OPEN_BRACE, 1},
    {"{ 1}", LITERAL_OPEN_BRACE, 1},
    {"\\0", NUMERIC_ESCAPE_START, 1},
    {"\\377", NUMERIC_ESCAPE_START, 1},
    {"\\3770", NUMERIC_ESCAPE_START, 1},
    {"\\40", NUMERIC_ESCAPE_START, 1},
    {"\\40x", NUMERIC_ESCAPE_START, 1},
    {"\\408", NUMERIC_ESCAPE_START, 1},
    {"\\77", NUMERIC_ESCAPE_START, 1},
    {"\\8", NUMERIC_ESCAPE_START, 1},
    {"\\99", NUMERIC_ESCAPE_START, 1},
  };
  for (unsigned index = 0; index < COUNT(cases); index += 1) {
    assert_token(cases[index].source, cases[index].token, cases[index].length);
  }
  const char nul_source[] = "\0x";
  const char escaped_nul_source[] = "\\\0x";
  const struct {
    const char *source;
    size_t length;
    TSSymbol token;
    size_t end;
  } nul_cases[] = {
    {nul_source, sizeof(nul_source) - 1, SOURCE_CHARACTER, 1},
    {escaped_nul_source,
      sizeof(escaped_nul_source) - 1,
      ESCAPED_SOURCE_CHARACTER,
      2},
  };
  for (size_t i = 0; i < COUNT(nul_cases); i++) {
    MockLexer mock = make_lexer(nul_cases[i].source, nul_cases[i].length);
    bool valid[TOKEN_COUNT] = {false};
    valid[nul_cases[i].token] = true;
    assert(REGEX_SCANNER(scan)(NULL, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == nul_cases[i].token);
    assert(mock.mark == nul_cases[i].end);
    assert(mock.offset == nul_cases[i].end);
  }
}

static void test_invalid_tokens_are_not_emitted(void) {
  static const struct {
    const char *source;
    TSSymbol token;
  } cases[] = {
    {"(a)", COMMENT_OPEN},
    {"(?", COMMENT_OPEN},
    {"(?:", COMMENT_OPEN},
    {"?:P", PYTHON_QUESTION},
    {"{,}", LITERAL_OPEN_BRACE},
    {"{12}", LITERAL_OPEN_BRACE},
    {"{12,}", LITERAL_OPEN_BRACE},
    {"{,12}", LITERAL_OPEN_BRACE},
    {"{1,2}", LITERAL_OPEN_BRACE},
    {"", SOURCE_CHARACTER},
    {"", ESCAPED_SOURCE_CHARACTER},
    {"\\", ESCAPED_SOURCE_CHARACTER},
    {"\\a", ESCAPED_SOURCE_CHARACTER},
    {"\\400", NUMERIC_ESCAPE_START},
    {"\\777", NUMERIC_ESCAPE_START},
    {"\\4000", NUMERIC_ESCAPE_START},
    {"\\7777", NUMERIC_ESCAPE_START},
    {"", NUMERIC_ESCAPE_START},
    {"\\", NUMERIC_ESCAPE_START},
    {"\\a", NUMERIC_ESCAPE_START},
    {"\\ 400", NUMERIC_ESCAPE_START},
  };
  for (unsigned index = 0; index < COUNT(cases); index += 1) {
    bool valid_symbols[TOKEN_COUNT] = {false};
    valid_symbols[cases[index].token] = true;
    MockLexer mock =
      make_lexer(cases[index].source, strlen(cases[index].source));
    assert(!REGEX_SCANNER(scan)(NULL, &mock.lexer, valid_symbols));
  }
}

#elif defined(RS_REGEX_SCANNER)
static void test_rust_flag_lookahead_and_restoration(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool valid[TOKEN_COUNT] = {[FLAG_QUESTION] = true};
  assert_scan_declines(scanner, valid, "?x--:", 5);
  MockLexer flags = make_lexer("?ix:", 4);
  assert(REGEX_SCANNER(scan)(scanner, &flags.lexer, valid));
  assert(flags.lexer.result_symbol == FLAG_QUESTION && flags.mark == 1);
  char state[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned length = serialize_state(scanner, state);
  assert(length > 0);
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  bool layout[TOKEN_COUNT] = {[VERBOSE_WHITESPACE] = true};
  assert_scan_declines(scanner, layout, " ", 1);
  REGEX_SCANNER(deserialize)(scanner, state, length);
  MockLexer whitespace = make_lexer(" x", 2);
  assert(REGEX_SCANNER(scan)(scanner, &whitespace.lexer, layout));
  assert(
    whitespace.lexer.result_symbol == VERBOSE_WHITESPACE &&
    whitespace.offset == 1
  );
  bool close[TOKEN_COUNT] = {[RESTORE_NORMAL] = true};
  MockLexer closer = make_lexer(")", 1);
  assert(REGEX_SCANNER(scan)(scanner, &closer.lexer, close));
  assert_scan_declines(scanner, layout, " ", 1);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_rust_group_name_does_not_disable_later_layout(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool flag[TOKEN_COUNT] = {[FLAG_QUESTION] = true};
  MockLexer flags = make_lexer("?x)", 3);
  assert(REGEX_SCANNER(scan)(scanner, &flags.lexer, flag));
  bool group[TOKEN_COUNT] = {[GROUP_QUESTION] = true};
  MockLexer opener = make_lexer("?<n ", 4);
  assert(REGEX_SCANNER(scan)(scanner, &opener.lexer, group));
  assert(opener.lexer.result_symbol == GROUP_QUESTION && opener.mark == 1);
  static const enum Token name_tokens[] = {GROUP_NAME, NAME_CLOSE};
  for (size_t i = 0; i < COUNT(name_tokens); i++) {
    bool name[TOKEN_COUNT] = {
      [VERBOSE_WHITESPACE] = true,
      [COMMENT_MARKER] = true,
    };
    name[name_tokens[i]] = true;
    assert_scan_declines(scanner, name, " n>", 3);
    assert_scan_declines(scanner, name, "#n>", 3);
  }
  bool layout[TOKEN_COUNT] = {
    [VERBOSE_WHITESPACE] = true,
    [COMMENT_MARKER] = true,
  };
  MockLexer whitespace = make_lexer(" a", 2);
  assert(REGEX_SCANNER(scan)(scanner, &whitespace.lexer, layout));
  assert(whitespace.lexer.result_symbol == VERBOSE_WHITESPACE);
  MockLexer comment = make_lexer("#a", 2);
  assert(REGEX_SCANNER(scan)(scanner, &comment.lexer, layout));
  assert(comment.lexer.result_symbol == COMMENT_MARKER);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_rust_comment_ends_before_its_newline(void) {
  void *scanner = REGEX_SCANNER(create)();
  const bool valid[TOKEN_COUNT] = {
    [COMMENT_BODY] = true,
    [COMMENT_END] = true,
  };
  static const struct {
    const char *source;
    enum Token token;
    size_t end;
  } cases[] = {
    {"", COMMENT_END, 0},
    {"\na", COMMENT_END, 0},
    {"\r\na", COMMENT_END, 0},
    {"\ra", COMMENT_BODY, 2},
    {" a\r\n", COMMENT_BODY, 2},
  };
  for (size_t i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == cases[i].token);
    assert(mock.mark == cases[i].end);
  }
  REGEX_SCANNER(destroy)(scanner);
}

static void test_rust_introducers_are_supplied_at_the_input_end(void) {
  void *scanner = REGEX_SCANNER(create)();
  const bool valid[TOKEN_COUNT] =
    {[PYTHON_QUESTION] = true, [FLAG_QUESTION] = true, [BOUNDARY_START] = true};
  static const struct {
    const char *source;
    enum Token token;
    size_t end;
  } cases[] = {
    {"?i", FLAG_QUESTION, 1},
    {"?i-", FLAG_QUESTION, 1},
    {"?P", PYTHON_QUESTION, 2},
    {"\\b{st", BOUNDARY_START, 2},
  };
  for (size_t i = 0; i < COUNT(cases); i++) {
    MockLexer mock = make_lexer(cases[i].source, strlen(cases[i].source));
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == cases[i].token);
    assert(mock.mark == cases[i].end);
  }
  assert_scan_declines(scanner, valid, "\\b{", 3);
  REGEX_SCANNER(destroy)(scanner);
}

static void test_rust_recovery_keeps_the_verbose_context(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool flag[TOKEN_COUNT] = {[FLAG_QUESTION] = true};
  MockLexer flags = make_lexer("?x)", 3);
  assert(REGEX_SCANNER(scan)(scanner, &flags.lexer, flag));
  check_recovery(scanner, "(", 1, OPEN_VERBOSE, 1);
  check_recovery(scanner, "\\x{ 41}", 7, HEX_BYTE, 2);
  check_recovery(scanner, " a", 2, DECLINED, 0);
  check_recovery(scanner, "#a", 2, DECLINED, 0);
  REGEX_SCANNER(destroy)(scanner);
}
#endif

#ifdef TREE_SITTER_REUSE_ALLOCATOR
static void test_reuse_allocator_contract(void) {
  assert(reuse_calloc_calls > 0);
  reuse_fail_next_calloc = true;
  assert(REGEX_SCANNER(create)() == NULL);
  assert(!reuse_fail_next_calloc);
  assert(reuse_free_calls > 0);
  assert(reuse_live_allocations == 0);
}
#endif

int main(void) {
  test_disabled_scans_preserve_state();
#if !defined(PCRE2_SCANNER)
  test_recovery_supplies_characters_and_escapes();
#endif
#if defined(CMAKE_REGEX_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_stateless_lifecycle_and_serialization();
  test_cmake_token_boundaries();
#elif defined(CPP_REGEX_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_stateless_lifecycle_and_serialization();
  test_cpp_identity_escape_boundaries();
  test_cpp_compound_boundaries();
#elif defined(EL_REGEX_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_emacs_contextual_token_boundaries();
  test_emacs_class_closer_is_searched_once();
#elif defined(JS_REGEX_SCANNER)
  test_unallocated_payload_declines_without_state();
  test_serialization_and_reset();
  test_capture_context_and_failed_scan();
  test_capture_context_stops_at_the_lexer_boundary();
  test_identifier_unicode_tokens();
  test_identifier_text_lookahead_stops_at_the_name_boundary();
#elif defined(GO_REGEX_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_go_class_boundaries();
  test_go_ascii_closer_is_searched_once();
  test_go_flag_setting_ends_before_the_body();
  test_go_python_mark_may_contain_ignored_returns();
  test_go_count_lookahead_and_quote_state();
#elif defined(LUA_PATTERN_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_stateless_lifecycle_and_serialization();
  test_lua_token_boundaries();
#elif defined(PCRE2_SCANNER)
  test_unallocated_payload_declines_without_state();
  test_pcre2_recovery_in_a_header_preserves_state();
  test_pcre2_recovery_respects_serialized_lexical_context();
  test_pcre2_only_an_outer_class_returns_to_the_pattern();
  test_pcre2_recovery_supplies_pattern_tokens();
  test_pcre2_lookahead_preserves_escape_and_class_openers();
  test_pcre2_introducers_are_supplied_at_the_input_end();
  test_pcre2_question_mark_joins_only_callouts_and_python_groups();
  test_pcre2_group_name_lookahead_stops_at_the_name_boundary();
  test_pcre2_complete_state_roundtrip_and_reset();
  test_pcre2_scope_restoration_across_deep_plain_groups();
  test_pcre2_flag_changes_fill_the_last_scope_byte();
  test_pcre2_full_scope_buffer_preserves_pending_restorations();
#elif defined(POSIX_ERE_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_stateless_lifecycle_and_serialization();
  test_compound_payloads_end_at_their_closer_or_the_input_end();
  test_empty_payloads_are_not_emitted();
  test_compound_payloads_respect_enabled_token_types();
  test_trailing_bracket_hyphen_requires_a_closing_bracket();
  test_literal_bracket_does_not_split_compound_openers();
#elif defined(PY_REGEX_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_stateless_lifecycle_and_serialization();
  test_token_ranges_follow_the_grammar_context();
  test_invalid_tokens_are_not_emitted();
#elif defined(RS_REGEX_SCANNER)
  test_recovery_supplies_an_actual_nul();
  test_rust_flag_lookahead_and_restoration();
  test_rust_group_name_does_not_disable_later_layout();
  test_rust_comment_ends_before_its_newline();
  test_rust_introducers_are_supplied_at_the_input_end();
  test_rust_recovery_keeps_the_verbose_context();
#endif
#ifdef TREE_SITTER_REUSE_ALLOCATOR
  test_reuse_allocator_contract();
#endif
  return 0;
}
