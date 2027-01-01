#include "tokens.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

void *tree_sitter_cmake_regex_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_cmake_regex_external_scanner_destroy(void *payload) {
  (void)payload;
}

bool tree_sitter_cmake_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  (void)payload;
  if (
    valid[RANGE_OPERATOR] && !valid[ERROR_SENTINEL] && lexer->lookahead == '-'
  ) {
    lexer->advance(lexer, false);
    if (lexer->eof(lexer) || lexer->lookahead == ']') return false;
    lexer->result_symbol = RANGE_OPERATOR;
    return true;
  }

  enum Token token;
  if (valid[LITERAL_ESCAPE] && lexer->lookahead == '\\') {
    lexer->advance(lexer, false);
    token = LITERAL_ESCAPE;
  } else {
    if (
      !valid[SOURCE_CHARACTER] ||
      (lexer->lookahead > 0 && lexer->lookahead < 128)
    )
      return false;
    token = SOURCE_CHARACTER;
  }
  int32_t first = lexer->lookahead;
  if (lexer->eof(lexer) || first < 0) return false;
  lexer->advance(lexer, false);
  if (first >= 0xd800 && first <= 0xdfff) {
    if (
      first > 0xdbff || lexer->lookahead < 0xdc00 || lexer->lookahead > 0xdfff
    )
      return false;
    lexer->advance(lexer, false);
  }
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

unsigned tree_sitter_cmake_regex_external_scanner_serialize(
  void *payload,
  char *buffer
) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_cmake_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}
