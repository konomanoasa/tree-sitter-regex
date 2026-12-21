#ifndef REGEX_SCANNER_H
#define REGEX_SCANNER_H

#include "tree_sitter/parser.h"

static inline int32_t take_scalar(TSLexer *lexer) {
  int32_t first = lexer->lookahead;
  lexer->advance(lexer, false);
  if (first < 0xd800 || first > 0xdfff) return first;
  int32_t low = lexer->lookahead;
  if (first > 0xdbff || low < 0xdc00 || low > 0xdfff) return -1;
  lexer->advance(lexer, false);
  return 0x10000 + ((first - 0xd800) << 10) + (low - 0xdc00);
}

static inline bool scan_supplementary(TSLexer *lexer, TSSymbol token) {
  int32_t c = lexer->lookahead;
  if (c <= 0xffff && (c < 0xd800 || c > 0xdbff)) return false;
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

static inline bool scan_supplementary_or_escape(
  TSLexer *lexer,
  TSSymbol character,
  TSSymbol escape
) {
  if (lexer->lookahead != '\\') return scan_supplementary(lexer, character);
  lexer->advance(lexer, false);
  return scan_supplementary(lexer, escape);
}

#endif
