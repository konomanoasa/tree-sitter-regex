#include "tokens.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

void *tree_sitter_lua_pattern_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_lua_pattern_external_scanner_destroy(void *payload) {
  (void)payload;
}

bool tree_sitter_lua_pattern_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  static const bool recovery[TOKEN_COUNT] = {
    [SOURCE_CHARACTER] = true,
    [ESCAPED_CHARACTER] = true,
  };
  (void)payload;
  if (valid[ERROR_SENTINEL]) valid = recovery;
  if (valid[END_ANCHOR] && lexer->lookahead == '$') {
    lexer->advance(lexer, false);
    if (!lexer->eof(lexer)) return false;
    lexer->result_symbol = END_ANCHOR;
    return true;
  }
  if (valid[RANGE_OPERATOR] && lexer->lookahead == '-') {
    lexer->advance(lexer, false);
    if (lexer->eof(lexer) || lexer->lookahead == ']') return false;
    lexer->result_symbol = RANGE_OPERATOR;
    return true;
  }

  enum Token token = SOURCE_CHARACTER;
  if (valid[ESCAPED_CHARACTER] && lexer->lookahead == '%') {
    lexer->advance(lexer, false);
    token = ESCAPED_CHARACTER;
  }
  int32_t c = lexer->lookahead;
  if (!valid[token] || lexer->eof(lexer) || c < 0 || (c > 0 && c < 128))
    return false;
  lexer->advance(lexer, false);
  if (c >= 0xd800 && c <= 0xdfff) {
    if (c > 0xdbff || lexer->lookahead < 0xdc00 || lexer->lookahead > 0xdfff)
      return false;
    lexer->advance(lexer, false);
  }
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

unsigned tree_sitter_lua_pattern_external_scanner_serialize(
  void *payload,
  char *buffer
) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_lua_pattern_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}
