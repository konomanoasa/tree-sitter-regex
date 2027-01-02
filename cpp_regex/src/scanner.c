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

static bool scan_identity(TSLexer *lexer) {
  lexer->advance(lexer, false);
  int32_t c = lexer->lookahead;
  if (
    lexer->eof(lexer) ||
    (c >= 'a' && c <= 'z') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9') ||
    take_scalar(lexer) < 0
  )
    return false;
  if (c == '\r' && lexer->lookahead == '\n') lexer->advance(lexer, false);
  lexer->mark_end(lexer);
  lexer->result_symbol = IDENTITY_ESCAPE;
  return true;
}

static bool scan_name(TSLexer *lexer, int32_t marker, enum Token token) {
  bool found = false;
  while (!lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    if (c < 0 || (c == marker && lexer->lookahead == ']')) break;
    lexer->mark_end(lexer);
    found = true;
  }
  lexer->result_symbol = token;
  return found;
}

void *tree_sitter_cpp_regex_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_cpp_regex_external_scanner_destroy(void *payload) {
  (void)payload;
}

bool tree_sitter_cpp_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  static const bool recovery[TOKEN_COUNT] = {
    [IDENTITY_ESCAPE] = true,
    [SOURCE_CHARACTER] = true,
  };
  (void)payload;
  if (valid[ERROR_SENTINEL]) valid = recovery;
  int32_t c = lexer->lookahead;
  if (valid[IDENTITY_ESCAPE] && c == '\\') return scan_identity(lexer);
  if (
    valid[SOURCE_CHARACTER] &&
    (c > 0xffff ||
      (c >= 0xd800 && c <= 0xdbff) ||
      (c == 0 && !lexer->eof(lexer)))
  ) {
    if (take_scalar(lexer) < 0) return false;
    lexer->mark_end(lexer);
    lexer->result_symbol = SOURCE_CHARACTER;
    return true;
  }
  if (c == '[' && (valid[SET_OPENING] || valid[COLLATING_OPENING])) {
    lexer->advance(lexer, false);
    int32_t marker = lexer->lookahead;
    if (marker == '.' && valid[COLLATING_OPENING])
      lexer->result_symbol = COLLATING_OPENING;
    else if ((marker == '=' || marker == ':') && valid[SET_OPENING])
      lexer->result_symbol = SET_OPENING;
    else return false;
    lexer->mark_end(lexer);
    return true;
  }
  if (valid[CLASS_NAME]) return scan_name(lexer, ':', CLASS_NAME);
  if (valid[COLLATING_NAME]) return scan_name(lexer, '.', COLLATING_NAME);
  if (valid[EQUIVALENCE_NAME]) return scan_name(lexer, '=', EQUIVALENCE_NAME);
  return false;
}

unsigned
tree_sitter_cpp_regex_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_cpp_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}
