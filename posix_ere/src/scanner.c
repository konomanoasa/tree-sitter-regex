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

typedef struct {
  int32_t terminator;
  enum Token single;
  enum Token multi;
  enum Token meta;
} Compound;

static const Compound collating_symbol = {
  '.',
  COLLATING_SYMBOL_SINGLE,
  COLLATING_SYMBOL_MULTI,
  COLLATING_SYMBOL_META,
};

static const Compound equivalence_class = {
  '=',
  EQUIVALENCE_CLASS_SINGLE,
  EQUIVALENCE_CLASS_MULTI,
  EQUIVALENCE_CLASS_SINGLE,
};

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool is_meta_character(int32_t character) {
  return character == '^' || character == '-' || character == ']';
}

static bool emit(TSLexer *lexer, const bool *valid, enum Token token) {
  if (!valid[token]) return false;
  lexer->result_symbol = token;
  return true;
}

static bool expects_payload(const bool *valid, const Compound *compound) {
  return valid[compound->single] ||
    valid[compound->multi] ||
    valid[compound->meta];
}

static bool
scan_payload(TSLexer *lexer, const bool *valid, const Compound *compound) {
  uint32_t count = 0;
  int32_t first = 0;
  lexer->mark_end(lexer);
  while (!lexer->eof(lexer)) {
    int32_t character = take_scalar(lexer);
    if (character < 0) return false;
    if (character == compound->terminator && lexer->lookahead == ']') break;
    if (count == 0) first = character;
    count += 1;
    lexer->mark_end(lexer);
  }
  if (count == 0) return false;
  enum Token token = compound->single;
  if (count > 1) token = compound->multi;
  else if (is_meta_character(first)) token = compound->meta;
  return emit(lexer, valid, token);
}

static bool scan_bracket_open_character(TSLexer *lexer) {
  advance(lexer);
  int32_t next = lexer->lookahead;
  if (next == '.' || next == '=' || next == ':') return false;
  lexer->result_symbol = BRACKET_OPEN_CHARACTER;
  return true;
}

static bool scan_trailing_hyphen(TSLexer *lexer) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead != ']') return false;
  lexer->result_symbol = TRAILING_BRACKET_HYPHEN;
  return true;
}

void *tree_sitter_posix_ere_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_posix_ere_external_scanner_destroy(void *payload) {
  (void)payload;
}

bool tree_sitter_posix_ere_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  (void)payload;
  if (valid[ERROR_SENTINEL]) return scan_supplementary(lexer, SOURCE_CHARACTER);
  if (lexer->eof(lexer)) return false;
  if (
    valid[SOURCE_CHARACTER] &&
    (lexer->lookahead == 0 || lexer->lookahead >= 128)
  ) {
    if (take_scalar(lexer) < 0) return false;
    return emit(lexer, valid, SOURCE_CHARACTER);
  }
  if (valid[BRACKET_OPEN_CHARACTER] && lexer->lookahead == '[')
    return scan_bracket_open_character(lexer);
  if (valid[TRAILING_BRACKET_HYPHEN] && lexer->lookahead == '-')
    return scan_trailing_hyphen(lexer);
  if (expects_payload(valid, &collating_symbol))
    return scan_payload(lexer, valid, &collating_symbol);
  if (expects_payload(valid, &equivalence_class))
    return scan_payload(lexer, valid, &equivalence_class);
  return false;
}

unsigned
tree_sitter_posix_ere_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_posix_ere_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}
