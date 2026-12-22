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

#if defined(GO_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_go_regex_external_scanner_##suffix
#elif defined(JS_REGEX_SCANNER)
#define REGEX_SCANNER(suffix) tree_sitter_js_regex_external_scanner_##suffix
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

static void test_disabled_and_blocked_recovery_scans_preserve_state(void) {
  void *scanner = REGEX_SCANNER(create)();
#if defined(JS_REGEX_SCANNER)
  *(Scanner *)scanner =
    (Scanner){.capture_count = 2, .has_named_capture = true};
#endif
  bool valid_symbols[TOKEN_COUNT] = {false};
  assert_scans_decline(scanner, valid_symbols);
  for (size_t index = 0; index < TOKEN_COUNT; index++) {
    valid_symbols[index] = true;
  }
  assert_scans_decline(scanner, valid_symbols);
  REGEX_SCANNER(destroy)(scanner);
}

#if defined(JS_REGEX_SCANNER)
static void test_unallocated_payload_declines_without_state(void) {
  void *scanner = REGEX_SCANNER(create)();
  ((Scanner *)scanner)->capture_count = 1;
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

#if defined(POSIX_ERE_SCANNER) || defined(PY_REGEX_SCANNER)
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

#if defined(GO_REGEX_SCANNER) || defined(JS_REGEX_SCANNER)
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

static void test_go_missing_ascii_closer_is_scanned_once(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool valid[TOKEN_COUNT] = {[ASCII_OPEN] = true, [CLASS_CHARACTER] = true};
  const char source[] = "[:a[:b]";
  MockLexer first = make_lexer(source, sizeof(source) - 1);
  assert(REGEX_SCANNER(scan)(scanner, &first.lexer, valid));
  assert(first.lexer.result_symbol == CLASS_CHARACTER);
  assert(first.mark == 1);
  assert(first.offset == first.length);
  char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned length = serialize_state(scanner, buffer);
  REGEX_SCANNER(deserialize)(scanner, NULL, 0);
  check_token(scanner, "[:alpha:]", ASCII_OPEN, true, 1);
  REGEX_SCANNER(deserialize)(scanner, buffer, length);
  MockLexer next = make_lexer("[:b]", 4);
  assert(!REGEX_SCANNER(scan)(scanner, &next.lexer, valid));
  assert(next.offset == 0);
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

static void test_go_count_lookahead_and_quote_state(void) {
  void *scanner = REGEX_SCANNER(create)();
  assert(scanner);
  check_token(scanner, "{1\r2,\r3\r4\r}", COUNT_OPEN, true, 1);
  check_token(scanner, "{0\r1}", LITERAL_BRACE, true, 1);
  check_token(scanner, "{1,02}", COUNT_OPEN, false, 0);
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
  assert(mock.mark == length);
}

static void test_token_ranges_follow_the_grammar_context(void) {
  static const struct {
    const char *source;
    TSSymbol token;
    size_t length;
  } cases[] = {
    {"(?#text)", COMMENT_OPEN, 1},
    {"{,}", OPEN_BRACE, 1},
    {"{12}", OPEN_BRACE, 1},
    {"{12,}", OPEN_BRACE, 1},
    {"{,12}", OPEN_BRACE, 1},
    {"{1,2}", OPEN_BRACE, 1},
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
    {"{1}", LITERAL_OPEN_BRACE},
    {"{ 1}", OPEN_BRACE},
    {"", OPEN_BRACE},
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
  assert_scan_declines(scanner, valid, "?x-x:", 5);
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

static void test_rust_recovery_supplies_only_escapes(void) {
  void *scanner = REGEX_SCANNER(create)();
  bool flag[TOKEN_COUNT] = {[FLAG_QUESTION] = true};
  MockLexer flags = make_lexer("?x)", 3);
  assert(REGEX_SCANNER(scan)(scanner, &flags.lexer, flag));
  bool valid[TOKEN_COUNT];
  for (size_t i = 0; i < TOKEN_COUNT; i++) valid[i] = true;
  static const struct {
    const char *source;
    enum Token token;
    size_t end;
  } escapes[] = {
    {"\\)a", LITERAL_ESCAPE, 2},
    {"\\\r\n", LITERAL_ESCAPE, 3},
    {"\\x{ 41}", HEX_BYTE, 2},
  };
  for (size_t i = 0; i < COUNT(escapes); i++) {
    MockLexer mock = make_lexer(escapes[i].source, strlen(escapes[i].source));
    assert(REGEX_SCANNER(scan)(scanner, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == escapes[i].token);
    assert(mock.mark == escapes[i].end);
  }
  static const char *const declined[] =
    {"\\", "\\1", "\\b{start}", "\\x{110000}", "(", ")", "[", " a", "#a"};
  for (size_t i = 0; i < COUNT(declined); i++)
    assert_scan_declines(scanner, valid, declined[i], strlen(declined[i]));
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
  test_disabled_and_blocked_recovery_scans_preserve_state();
#if defined(JS_REGEX_SCANNER)
  test_unallocated_payload_declines_without_state();
  test_serialization_and_reset();
  test_capture_context_and_failed_scan();
  test_capture_context_stops_at_the_lexer_boundary();
  test_identifier_unicode_tokens();
#elif defined(GO_REGEX_SCANNER)
  test_go_class_boundaries();
  test_go_missing_ascii_closer_is_scanned_once();
  test_go_flag_setting_ends_before_the_body();
  test_go_count_lookahead_and_quote_state();
#elif defined(POSIX_ERE_SCANNER)
  test_stateless_lifecycle_and_serialization();
  test_compound_payloads_end_at_their_closer_or_the_input_end();
  test_empty_payloads_are_not_emitted();
  test_compound_payloads_respect_enabled_token_types();
  test_trailing_bracket_hyphen_requires_a_closing_bracket();
  test_literal_bracket_does_not_split_compound_openers();
#elif defined(PY_REGEX_SCANNER)
  test_stateless_lifecycle_and_serialization();
  test_token_ranges_follow_the_grammar_context();
  test_invalid_tokens_are_not_emitted();
#elif defined(RS_REGEX_SCANNER)
  test_rust_flag_lookahead_and_restoration();
  test_rust_group_name_does_not_disable_later_layout();
  test_rust_recovery_supplies_only_escapes();
#endif
#ifdef TREE_SITTER_REUSE_ALLOCATOR
  test_reuse_allocator_contract();
#endif
  return 0;
}
