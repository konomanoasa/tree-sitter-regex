#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

static int32_t take_scalar(TSLexer *lexer) {
  int32_t first = lexer->lookahead;
  lexer->advance(lexer, false);
  if (first < 0xd800 || first > 0xdfff) return first;
  int32_t low = lexer->lookahead;
  if (first > 0xdbff || low < 0xdc00 || low > 0xdfff) return -1;
  lexer->advance(lexer, false);
  return 0x10000 + ((first - 0xd800) << 10) + (low - 0xdc00);
}

static bool scan_supplementary(TSLexer *lexer, TSSymbol token) {
  int32_t c = lexer->lookahead;
  if (c <= 0xffff && (c < 0xd800 || c > 0xdbff)) return false;
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

typedef struct {
  uint32_t capture_count;
  bool has_named_capture;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool is_ascii_digit(int32_t character) {
  return character >= '0' && character <= '9';
}

static bool is_hexadecimal_digit(int32_t character) {
  return is_ascii_digit(character) ||
    (character >= 'A' && character <= 'F') ||
    (character >= 'a' && character <= 'f');
}

static uint32_t hexadecimal_value(int32_t character) {
  return character <= '9' ? (uint32_t)(character - '0')
                          : (uint32_t)((character | 32) - 'a' + 10);
}

static bool is_ascii_letter(int32_t character) {
  return (character >= 'A' && character <= 'Z') ||
    (character >= 'a' && character <= 'z');
}

static bool is_class_control_letter(int32_t character) {
  return is_ascii_digit(character) || character == '_';
}

static bool is_lead_surrogate(uint32_t value) {
  return value >= 0xd800 && value <= 0xdbff;
}

static bool is_trail_surrogate(uint32_t value) {
  return value >= 0xdc00 && value <= 0xdfff;
}

static bool is_one_of(const char *characters, int32_t character) {
  return character > 0 &&
    character < 128 &&
    memchr(characters, character, strlen(characters)) != NULL;
}

static void skip_ascii_digits(TSLexer *lexer) {
  while (is_ascii_digit(lexer->lookahead)) advance(lexer);
}

static bool
scan_hexadecimal_digits(TSLexer *lexer, unsigned length, uint32_t *value) {
  uint32_t result = 0;
  for (unsigned index = 0; index < length; index++) {
    if (!is_hexadecimal_digit(lexer->lookahead)) return false;
    result = result * 16 + hexadecimal_value(lexer->lookahead);
    advance(lexer);
  }
  *value = result;
  return true;
}

static bool emit(TSLexer *lexer, const bool *valid, enum Token token) {
  if (!valid[token]) return false;
  lexer->result_symbol = token;
  return true;
}

static bool scan_pattern_start(Scanner *scanner, TSLexer *lexer) {
  uint32_t capture_count = 0;
  bool has_named_capture = false;
  bool needs_capture_count = false;
  bool needs_named_capture = false;
  bool in_class = false;
  lexer->mark_end(lexer);
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    advance(lexer);
    if (c == '\\') {
      if (!in_class && lexer->lookahead >= '1' && lexer->lookahead <= '9')
        needs_capture_count = true;
      if (lexer->lookahead == 'k') needs_named_capture = true;
      if (!lexer->eof(lexer)) advance(lexer);
    } else if (in_class) {
      if (c == ']') in_class = false;
    } else if (c == '[') {
      in_class = true;
    } else if (c == '(') {
      bool capture = lexer->lookahead != '?';
      if (!capture) {
        advance(lexer);
        if (lexer->lookahead == '<') {
          advance(lexer);
          capture = lexer->lookahead != '=' && lexer->lookahead != '!';
          has_named_capture |= capture;
        }
      }
      if (capture && capture_count < UINT32_MAX) capture_count++;
    }
  }
  scanner->capture_count = needs_capture_count ? capture_count : 0;
  scanner->has_named_capture = needs_named_capture && has_named_capture;
  lexer->result_symbol = PATTERN_START;
  return true;
}

static bool
scan_digits(const Scanner *scanner, TSLexer *lexer, const bool *valid) {
  const int32_t first = lexer->lookahead;
  lexer->mark_end(lexer);
  advance(lexer);
  if (first == '0' && !is_ascii_digit(lexer->lookahead)) {
    lexer->mark_end(lexer);
    return emit(lexer, valid, NULL_ZERO);
  }
  if (first != '0' && valid[DECIMAL_START]) {
    uint64_t decimal = (uint64_t)(first - '0');
    while (
      is_ascii_digit(lexer->lookahead) && decimal <= scanner->capture_count
    ) {
      decimal = decimal * 10 + (uint64_t)(lexer->lookahead - '0');
      advance(lexer);
    }
    if (decimal <= scanner->capture_count)
      return emit(lexer, valid, DECIMAL_START);
  }
  return first <= '7' && emit(lexer, valid, OCTAL_START);
}

static bool scan_interval_tail(TSLexer *lexer) {
  if (!is_ascii_digit(lexer->lookahead)) return false;
  skip_ascii_digits(lexer);
  if (lexer->lookahead == '}') return true;
  if (lexer->lookahead != ',') return false;
  advance(lexer);
  skip_ascii_digits(lexer);
  return lexer->lookahead == '}';
}

static bool scan_brace(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  bool complete = scan_interval_tail(lexer);
  return emit(lexer, valid, complete ? QUANTIFIER_OPEN : LITERAL_OPEN_BRACE);
}

static bool scan_braced_code_point(TSLexer *lexer) {
  advance(lexer);
  uint32_t value = 0;
  bool found = false;
  while (is_hexadecimal_digit(lexer->lookahead)) {
    found = true;
    if (value <= 0x10ffff)
      value = value * 16 + hexadecimal_value(lexer->lookahead);
    advance(lexer);
  }
  return found && value <= 0x10ffff && lexer->lookahead == '}';
}

static bool scan_trail_surrogate_escape(TSLexer *lexer) {
  if (lexer->lookahead != '\\') return false;
  advance(lexer);
  if (lexer->lookahead != 'u') return false;
  advance(lexer);
  uint32_t value;
  return scan_hexadecimal_digits(lexer, 4, &value) && is_trail_surrogate(value);
}

static bool scan_unicode_escape(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead == '{' && valid[UNICODE_CODE_POINT_START])
    return (scan_braced_code_point(lexer) || lexer->eof(lexer)) &&
      emit(lexer, valid, UNICODE_CODE_POINT_START);
  uint32_t value;
  if (!scan_hexadecimal_digits(lexer, 4, &value))
    return emit(lexer, valid, IDENTITY_SOURCE);
  if (valid[UNICODE_FIXED_START])
    return emit(lexer, valid, UNICODE_FIXED_START);
  if (is_lead_surrogate(value))
    return emit(
      lexer,
      valid,
      scan_trail_surrogate_escape(lexer) ? UNICODE_PAIR_START
                                         : UNICODE_LEAD_START
    );
  return emit(
    lexer,
    valid,
    is_trail_surrogate(value) ? UNICODE_TRAIL_START
                              : UNICODE_NON_SURROGATE_START
  );
}

static bool scan_pair_separator(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  if (lexer->lookahead != 'u') return false;
  advance(lexer);
  lexer->mark_end(lexer);
  return emit(lexer, valid, UNICODE_PAIR_SEPARATOR);
}

static bool
scan_escape(const Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  if (lexer->eof(lexer)) return false;
  const int32_t c = lexer->lookahead;
  if (c == 'u') return scan_unicode_escape(lexer, valid);
  if (is_ascii_digit(c)) return scan_digits(scanner, lexer, valid);
  if (c == 'c') {
    lexer->mark_end(lexer);
    advance(lexer);
    const bool in_class = valid[CLASS_LITERAL_BACKSLASH];
    if (is_ascii_letter(lexer->lookahead)) {
      lexer->mark_end(lexer);
      return emit(lexer, valid, CONTROL_START);
    }
    if (in_class && is_class_control_letter(lexer->lookahead)) {
      lexer->mark_end(lexer);
      return emit(lexer, valid, CLASS_CONTROL_START);
    }
    return emit(
      lexer,
      valid,
      in_class ? CLASS_LITERAL_BACKSLASH : LITERAL_BACKSLASH
    );
  }
  if (
    is_one_of("bdDsSwWfnrtv", c) ||
    (c == 'B' && !valid[CLASS_LITERAL_BACKSLASH])
  )
    return false;
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  if (c == 'x' && is_hexadecimal_digit(lexer->lookahead)) {
    advance(lexer);
    if (is_hexadecimal_digit(lexer->lookahead))
      return emit(lexer, valid, HEX_START);
  }
  if (c == 'k' && scanner->has_named_capture)
    return (lexer->lookahead == '<' || lexer->eof(lexer)) &&
      emit(lexer, valid, NAMED_REFERENCE_START);
  return emit(lexer, valid, IDENTITY_SOURCE);
}

static bool scan_identifier(TSLexer *lexer, const bool *valid) {
  const uint32_t starts = sizeof(name_start) / sizeof(*name_start);
  const uint32_t continues = sizeof(name_continue) / sizeof(*name_continue);
  bool first = valid[IDENTIFIER_TEXT], supplementary = false;
  for (;;) {
    int32_t c = lexer->lookahead;
    const bool listed = first ? set_contains(name_start, starts, c)
                              : set_contains(name_continue, continues, c);
    if (!listed && c < 0x80) break;
    c = take_scalar(lexer);
    if (!listed && c <= 0xffff) break;
    supplementary |= c > 0xffff;
    first = false;
    lexer->mark_end(lexer);
  }
  return supplementary &&
    emit(
      lexer,
      valid,
      valid[IDENTIFIER_TEXT] ? IDENTIFIER_TEXT : IDENTIFIER_PART_TEXT
    );
}

static bool scan(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  static const bool recovery[TOKEN_COUNT] = {
    [DECIMAL_START] = true,
    [OCTAL_START] = true,
    [IDENTITY_SOURCE] = true,
    [SUPPLEMENTARY_CHARACTER] = true,
    [NULL_ZERO] = true,
    [HEX_START] = true,
    [UNICODE_FIXED_START] = true,
    [CONTROL_START] = true,
    [NAMED_REFERENCE_START] = true,
    [LITERAL_BACKSLASH] = true,
    [LITERAL_OPEN_BRACE] = true,
    [QUANTIFIER_OPEN] = true,
  };
  if (valid[ERROR_SENTINEL]) valid = recovery;
  if (valid[PATTERN_START]) return scan_pattern_start(scanner, lexer);
  if (valid[SUPPLEMENTARY_CHARACTER] && lexer->lookahead >= 0xd800)
    return scan_supplementary(lexer, SUPPLEMENTARY_CHARACTER);
  if (lexer->eof(lexer)) return false;
  const int32_t c = lexer->lookahead;
  if (c == '\\') {
    if (valid[UNICODE_PAIR_SEPARATOR]) return scan_pair_separator(lexer, valid);
    return scan_escape(scanner, lexer, valid);
  }
  if (valid[IDENTIFIER_TEXT] || valid[IDENTIFIER_PART_TEXT])
    return scan_identifier(lexer, valid);
  return c == '{' &&
    (valid[QUANTIFIER_OPEN] || valid[LITERAL_OPEN_BRACE]) &&
    scan_brace(lexer, valid);
}

void *tree_sitter_js_regex_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}

void tree_sitter_js_regex_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

unsigned
tree_sitter_js_regex_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *scanner = payload;
  if (!scanner || (scanner->capture_count == 0 && !scanner->has_named_capture))
    return 0;
  for (unsigned i = 0; i < 4; i++)
    buffer[i] = (char)(scanner->capture_count >> (8 * i));
  buffer[4] = (char)scanner->has_named_capture;
  return 5;
}

void tree_sitter_js_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (!scanner) return;
  *scanner = (Scanner){0};
  if (length == 5) {
    for (unsigned i = 0; i < 4; i++)
      scanner->capture_count |= (uint32_t)(unsigned char)buffer[i] << (8 * i);
    scanner->has_named_capture = buffer[4] != 0;
  }
}

bool tree_sitter_js_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  return payload && scan(payload, lexer, valid);
}
