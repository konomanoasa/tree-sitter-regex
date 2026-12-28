#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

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

typedef struct {
  bool no_class_closer;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool consume(TSLexer *lexer, int32_t c) {
  if (lexer->lookahead != c) return false;
  advance(lexer);
  return true;
}

static bool emit(TSLexer *lexer, enum Token token) {
  lexer->result_symbol = token;
  return true;
}

static void skip_digits(TSLexer *lexer) {
  while ('0' <= lexer->lookahead && lexer->lookahead <= '9') advance(lexer);
}

static bool scan_backslash(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  if (lexer->eof(lexer)) return false;
  if (valid[SPECIAL_GROUP_OPEN] && consume(lexer, '(')) {
    lexer->mark_end(lexer);
    return lexer->lookahead == '?' && emit(lexer, SPECIAL_GROUP_OPEN);
  }
  if (valid[LITERAL_INTERVAL_OPEN] && consume(lexer, '{')) {
    lexer->mark_end(lexer);
    skip_digits(lexer);
    if (consume(lexer, ',')) skip_digits(lexer);
    return consume(lexer, '\\') &&
      lexer->lookahead == '}' &&
      emit(lexer, LITERAL_INTERVAL_OPEN);
  }
  if (
    !valid[ESCAPED_CHARACTER] ||
    (lexer->lookahead != 0 && lexer->lookahead < 128)
  )
    return false;
  return take_scalar(lexer) >= 0 && emit(lexer, ESCAPED_CHARACTER);
}

static bool scan_class_open(Scanner *scanner, TSLexer *lexer) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (!scanner->no_class_closer && consume(lexer, ':')) {
    while (!lexer->eof(lexer)) {
      if (lexer->lookahead == ':') {
        advance(lexer);
        if (lexer->lookahead == ']') return emit(lexer, CLASS_OPEN);
      } else {
        advance(lexer);
      }
    }
    scanner->no_class_closer = true;
  }
  return emit(lexer, CLASS_LITERAL_OPEN);
}

void *tree_sitter_el_regex_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}

void tree_sitter_el_regex_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

bool tree_sitter_el_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  Scanner *scanner = payload;
  if (!scanner || lexer->eof(lexer)) return false;
  if (valid[ERROR_SENTINEL])
    return scan_supplementary_or_escape(
      lexer,
      SOURCE_CHARACTER,
      ESCAPED_CHARACTER
    );
  switch (lexer->lookahead) {
    case '^':
      if (!valid[BRANCH_ANCHOR]) return false;
      advance(lexer);
      return emit(lexer, BRANCH_ANCHOR);
    case '$':
      if (!valid[END_ANCHOR]) return false;
      advance(lexer);
      lexer->mark_end(lexer);
      if (
        !lexer->eof(lexer) &&
        !(consume(lexer, '\\') &&
          (lexer->lookahead == '|' || lexer->lookahead == ')'))
      )
        return false;
      return emit(lexer, END_ANCHOR);
    case '\\':
      return scan_backslash(lexer, valid);
    case '[':
      return valid[CLASS_OPEN] &&
        valid[CLASS_LITERAL_OPEN] &&
        scan_class_open(scanner, lexer);
    case '-':
      if (!valid[RANGE_OPERATOR]) return false;
      advance(lexer);
      return lexer->lookahead != ']' && emit(lexer, RANGE_OPERATOR);
    default:
      if (
        !valid[SOURCE_CHARACTER] ||
        (lexer->lookahead != 0 && lexer->lookahead < 128)
      )
        return false;
      return take_scalar(lexer) >= 0 && emit(lexer, SOURCE_CHARACTER);
  }
}

unsigned
tree_sitter_el_regex_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *scanner = payload;
  if (!scanner || !scanner->no_class_closer) return 0;
  buffer[0] = 1;
  return 1;
}

void tree_sitter_el_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (scanner) scanner->no_class_closer = length == 1 && buffer[0] == 1;
}
