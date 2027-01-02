#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>

static int32_t take_scalar(TSLexer *lexer) {
  int32_t first = lexer->lookahead;
  lexer->advance(lexer, false);
  if (first < 0xd800 || first > 0xdfff) return first;
  int32_t low = lexer->lookahead;
  if (first > 0xdbff || low < 0xdc00 || low > 0xdfff) return -1;
  lexer->advance(lexer, false);
  return 0x10000 + ((first - 0xd800) << 10) + (low - 0xdc00);
}

typedef struct {
  bool quoted;
  bool searched_ascii_closer;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static void skip_cr(TSLexer *lexer) {
  while (lexer->lookahead == '\r') advance(lexer);
}

static bool consume(TSLexer *lexer, int32_t c) {
  if (lexer->lookahead != c) return false;
  advance(lexer);
  skip_cr(lexer);
  return true;
}

static bool emit(TSLexer *lexer, const bool *valid, enum Token token) {
  if (!valid[token]) return false;
  lexer->result_symbol = token;
  return true;
}

static bool is_ascii_digit(int32_t c) {
  return '0' <= c && c <= '9';
}

static bool is_ascii_letter(int32_t c) {
  return ('A' <= c && c <= 'Z') || ('a' <= c && c <= 'z');
}

static bool scan_flag_setting(TSLexer *lexer) {
  skip_cr(lexer);
  if (lexer->lookahead != '?') return false;
  do {
    advance(lexer);
    skip_cr(lexer);
  } while (is_ascii_letter(lexer->lookahead) || lexer->lookahead == '-');
  return lexer->lookahead == ')';
}

static bool scan_number(TSLexer *lexer) {
  if (!is_ascii_digit(lexer->lookahead)) return false;
  bool zero = lexer->lookahead == '0';
  do {
    advance(lexer);
    skip_cr(lexer);
  } while (!zero && is_ascii_digit(lexer->lookahead));
  return true;
}

static bool scan_count(TSLexer *lexer) {
  skip_cr(lexer);
  if (!scan_number(lexer)) return false;
  if (lexer->lookahead == ',') {
    advance(lexer);
    skip_cr(lexer);
    scan_number(lexer);
  }
  return lexer->lookahead == '}';
}

static bool has_ascii_closer(Scanner *scanner, TSLexer *lexer) {
  consume(lexer, '^');
  while (
    is_ascii_letter(lexer->lookahead) || is_ascii_digit(lexer->lookahead)
  ) {
    advance(lexer);
    skip_cr(lexer);
  }
  if (consume(lexer, ':') && lexer->lookahead == ']') return true;
  if (scanner->searched_ascii_closer) return false;
  scanner->searched_ascii_closer = true;
  while (!lexer->eof(lexer)) {
    if (!consume(lexer, ':')) advance(lexer);
    else if (lexer->lookahead == ']') return true;
  }
  return false;
}

static bool scan_property_name(TSLexer *lexer, const bool *valid) {
  bool has_name = false;
  while (!lexer->eof(lexer) && lexer->lookahead != '}') {
    int32_t c = take_scalar(lexer);
    if (c < 0) break;
    if (is_ascii_letter(c) || is_ascii_digit(c) || c >= 0x80) has_name = true;
    lexer->mark_end(lexer);
    skip_cr(lexer);
  }
  return has_name && emit(lexer, valid, PROPERTY_NAME);
}

static bool scan_escape(TSLexer *lexer, const bool *valid, bool *quoted) {
  advance(lexer);
  lexer->mark_end(lexer);
  skip_cr(lexer);
  int32_t c = lexer->lookahead;
  if (c == (*quoted ? 'E' : 'Q')) {
    if (!emit(lexer, valid, *quoted ? QUOTE_END : QUOTE_START)) return false;
    *quoted = !*quoted;
  } else if (*quoted) {
    return emit(lexer, valid, QUOTED_CHARACTER);
  } else if (
    lexer->eof(lexer) ||
    c < 0 ||
    c >= 128 ||
    is_ascii_digit(c) ||
    is_ascii_letter(c) ||
    !emit(lexer, valid, LITERAL_ESCAPE)
  ) {
    return false;
  }
  advance(lexer);
  lexer->mark_end(lexer);
  return true;
}

void *tree_sitter_go_regex_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}

void tree_sitter_go_regex_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

bool tree_sitter_go_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  static const bool recovery[TOKEN_COUNT] = {
    [SOURCE_CHARACTER] = true,
    [QUOTED_CHARACTER] = true,
  };
  Scanner *scanner = payload;
  if (!scanner || lexer->eof(lexer)) return false;
  if (valid[ERROR_SENTINEL]) valid = recovery;
  int32_t c = lexer->lookahead;
  if (c == '\r') return false;
  if (c == '^' && valid[PROPERTY_NEGATION]) {
    advance(lexer);
    return emit(lexer, valid, PROPERTY_NEGATION);
  }
  if (valid[PROPERTY_NAME]) return scan_property_name(lexer, valid);
  if (c == '\\') return scan_escape(lexer, valid, &scanner->quoted);
  if (scanner->quoted || c == 0 || c >= 128) {
    enum Token token = scanner->quoted ? QUOTED_CHARACTER : SOURCE_CHARACTER;
    if (!valid[token] || take_scalar(lexer) < 0) return false;
    lexer->mark_end(lexer);
    return emit(lexer, valid, token);
  }
  if (c == '(' && valid[FLAG_OPEN]) {
    advance(lexer);
    lexer->mark_end(lexer);
    return scan_flag_setting(lexer) && emit(lexer, valid, FLAG_OPEN);
  }
  if (valid[PYTHON_QUESTION] && consume(lexer, '?')) {
    if (lexer->lookahead != 'P') return false;
    advance(lexer);
    return emit(lexer, valid, PYTHON_QUESTION);
  }
  if (c == '[' && valid[ASCII_OPEN]) {
    advance(lexer);
    lexer->mark_end(lexer);
    skip_cr(lexer);
    if (!consume(lexer, ':')) return false;
    return emit(
      lexer,
      valid,
      has_ascii_closer(scanner, lexer) ? ASCII_OPEN : CLASS_CHARACTER
    );
  }
  if (c == '-') {
    advance(lexer);
    lexer->mark_end(lexer);
    skip_cr(lexer);
    return lexer->lookahead != ']' && emit(lexer, valid, RANGE_OPERATOR);
  }
  if (c == '{' && valid[LITERAL_BRACE]) {
    advance(lexer);
    lexer->mark_end(lexer);
    return !scan_count(lexer) && emit(lexer, valid, LITERAL_BRACE);
  }
  return false;
}

unsigned
tree_sitter_go_regex_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *scanner = payload;
  if (!scanner || (!scanner->quoted && !scanner->searched_ascii_closer))
    return 0;
  buffer[0] = scanner->quoted | (scanner->searched_ascii_closer << 1);
  return 1;
}

void tree_sitter_go_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (!scanner) return;
  const unsigned flags = length == 1 ? (unsigned char)buffer[0] : 0;
  scanner->quoted = (flags & 1) != 0;
  scanner->searched_ascii_closer = (flags & 2) != 0;
}
