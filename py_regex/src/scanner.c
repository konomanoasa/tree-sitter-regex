#include "tokens.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stddef.h>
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

static bool scan_supplementary(TSLexer *lexer, TSSymbol token) {
  int32_t c = lexer->lookahead;
  if (c <= 0xffff && (c < 0xd800 || c > 0xdbff)) return false;
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

static bool scan_supplementary_or_escape(
  TSLexer *lexer,
  TSSymbol character,
  TSSymbol escape
) {
  if (lexer->lookahead != '\\') return scan_supplementary(lexer, character);
  lexer->advance(lexer, false);
  return scan_supplementary(lexer, escape);
}

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool is_ascii_digit(int32_t character) {
  return character >= '0' && character <= '9';
}

static bool skip_ascii_digits(TSLexer *lexer) {
  bool found = false;
  while (is_ascii_digit(lexer->lookahead)) {
    found = true;
    advance(lexer);
  }
  return found;
}

static bool emit(TSLexer *lexer, const bool *valid, enum Token token) {
  if (!valid[token]) return false;
  lexer->result_symbol = token;
  return true;
}

static bool scan_interval_tail(TSLexer *lexer) {
  bool has_minimum = skip_ascii_digits(lexer);
  if (lexer->lookahead == '}') return has_minimum;
  if (lexer->lookahead != ',') return false;
  advance(lexer);
  skip_ascii_digits(lexer);
  return lexer->lookahead == '}';
}

static bool scan_brace(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  bool complete = scan_interval_tail(lexer);
  return emit(lexer, valid, complete ? OPEN_BRACE : LITERAL_OPEN_BRACE);
}

static bool scan_source_character(TSLexer *lexer, enum Token token) {
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

static bool scan_escape(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  if (lexer->eof(lexer)) return false;
  if (
    (lexer->lookahead == 0 || lexer->lookahead >= 128) &&
    valid[ESCAPED_SOURCE_CHARACTER]
  )
    return scan_source_character(lexer, ESCAPED_SOURCE_CHARACTER);
  if (!valid[NUMERIC_ESCAPE_START] || !is_ascii_digit(lexer->lookahead))
    return false;
  lexer->mark_end(lexer);
  const int32_t first = lexer->lookahead;
  unsigned count = 0;
  while (count < 3 && lexer->lookahead >= '0' && lexer->lookahead <= '7') {
    count++;
    advance(lexer);
  }
  return (count < 3 || first <= '3') &&
    emit(lexer, valid, NUMERIC_ESCAPE_START);
}

static bool scan_text(TSLexer *lexer, const bool *valid, enum Token token) {
  bool found = false, numeric = token == CONDITIONAL_GROUP_NAME;
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    if (
      token == COMMENT_BODY               ? c == '\r' || c == '\n'
        : token == ANGLE_GROUP_NAME       ? c == '>'
        : token == UNICODE_CHARACTER_NAME ? c == '}'
                                          : c == ')'
    )
      break;
    if (c == '\\') {
      advance(lexer);
      if (lexer->eof(lexer)) break;
      int32_t escaped = take_scalar(lexer);
      if (escaped < 0) return false;
      if (escaped == '\r' && lexer->lookahead == '\n') advance(lexer);
    } else if (take_scalar(lexer) < 0) return false;
    numeric = numeric && is_ascii_digit(c);
    found = true;
    lexer->mark_end(lexer);
  }
  return found && !numeric && emit(lexer, valid, token);
}

static bool scan(TSLexer *lexer, const bool *valid) {
  if (valid[ERROR_SENTINEL])
    return scan_supplementary_or_escape(
      lexer,
      SOURCE_CHARACTER,
      ESCAPED_SOURCE_CHARACTER
    );
  if (lexer->eof(lexer)) return false;
  for (enum Token token = ANGLE_GROUP_NAME; token <= COMMENT_BODY; token++) {
    if (valid[token]) return scan_text(lexer, valid, token);
  }
  if (lexer->lookahead == '#' && valid[EMPTY_COMMENT]) {
    advance(lexer);
    return (lexer->eof(lexer) ||
             lexer->lookahead == '\r' ||
             lexer->lookahead == '\n') &&
      emit(lexer, valid, EMPTY_COMMENT);
  }
  if (lexer->lookahead == '(' && valid[COMMENT_OPEN]) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (lexer->lookahead != '?') return false;
    advance(lexer);
    return lexer->lookahead == '#' && emit(lexer, valid, COMMENT_OPEN);
  }
  if (
    lexer->lookahead == '{' && (valid[OPEN_BRACE] || valid[LITERAL_OPEN_BRACE])
  )
    return scan_brace(lexer, valid);
  if (
    (lexer->lookahead == 0 || lexer->lookahead >= 128) &&
    valid[SOURCE_CHARACTER]
  )
    return scan_source_character(lexer, SOURCE_CHARACTER);
  if (
    lexer->lookahead == '\\' &&
    (valid[ESCAPED_SOURCE_CHARACTER] || valid[NUMERIC_ESCAPE_START])
  )
    return scan_escape(lexer, valid);
  return false;
}

void *tree_sitter_py_regex_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_py_regex_external_scanner_destroy(void *payload) {
  (void)payload;
}

bool tree_sitter_py_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  (void)payload;
  return scan(lexer, valid);
}

unsigned
tree_sitter_py_regex_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_py_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}
