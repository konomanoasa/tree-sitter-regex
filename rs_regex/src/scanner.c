#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

typedef struct {
  bool verbose;
  bool initial_class_character;
  bool in_group_name;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool emit(TSLexer *lexer, enum TokenType token) {
  lexer->result_symbol = token;
  return true;
}

static bool is_space(int32_t c) {
  return (c >= 9 && c <= 13) ||
    c == 0x20 ||
    c == 0x85 ||
    c == 0xa0 ||
    c == 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c == 0x2028 ||
    c == 0x2029 ||
    c == 0x202f ||
    c == 0x205f ||
    c == 0x3000;
}

static void read_comment(TSLexer *lexer, bool mark_end) {
  for (;;) {
    int32_t c = lexer->lookahead;
    if (c == '\n' || (c == 0 && lexer->eof(lexer))) break;
    if (c == '\r' && mark_end) lexer->mark_end(lexer);
    advance(lexer);
    if (c == '\r' && lexer->lookahead == '\n') return;
  }
  if (mark_end) lexer->mark_end(lexer);
}

static void skip_space(TSLexer *lexer) {
  while (is_space(lexer->lookahead)) advance(lexer);
}

static void skip_layout(TSLexer *lexer, bool verbose) {
  if (!verbose) return;
  skip_space(lexer);
  while (lexer->lookahead == '#') {
    read_comment(lexer, false);
    skip_space(lexer);
  }
}

static bool property_open(TSLexer *lexer, bool verbose, const bool *valid) {
  enum TokenType opening = PROPERTY_PLAIN;
  bool bang = false;
  advance(lexer);
  lexer->mark_end(lexer);
  for (;;) {
    skip_layout(lexer, verbose);
    int32_t c = lexer->lookahead;
    if (lexer->eof(lexer) || c == '}') break;
    if (c == '=' && bang) {
      opening = PROPERTY_UNEQUAL;
      break;
    }
    if (c == ':') opening = PROPERTY_COLON;
    else if (c == '=' && opening == PROPERTY_PLAIN) opening = PROPERTY_EQUAL;
    bang = c == '!';
    advance(lexer);
  }
  return valid[opening] && emit(lexer, opening);
}

static bool ascii_class_tail(TSLexer *lexer) {
  static const char *const names[] = {
    "alnum",
    "alpha",
    "ascii",
    "blank",
    "cntrl",
    "digit",
    "graph",
    "lower",
    "print",
    "punct",
    "space",
    "upper",
    "word",
    "xdigit",
  };
  advance(lexer);
  if (lexer->lookahead == '^') advance(lexer);
  char name[sizeof("xdigit")];
  size_t length = 0;
  while (lexer->lookahead >= 'a' && lexer->lookahead <= 'z') {
    if (length == sizeof(name) - 1) return false;
    name[length++] = (char)lexer->lookahead;
    advance(lexer);
  }
  if (lexer->lookahead != ':') return false;
  advance(lexer);
  if (lexer->lookahead != ']') return false;
  name[length] = '\0';
  for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); i++)
    if (strcmp(name, names[i]) == 0) return true;
  return false;
}

static bool class_open(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  bool colon = lexer->lookahead == ':';
  if (colon && valid[ASCII_OPEN] && ascii_class_tail(lexer))
    return emit(lexer, ASCII_OPEN);
  if (!valid[CLASS_OPEN]) return false;
  bool initial = false;
  if (!colon) {
    skip_layout(lexer, scanner->verbose);
    if (lexer->lookahead == '^') {
      advance(lexer);
      skip_layout(lexer, scanner->verbose);
    }
    initial = lexer->lookahead == '-' || lexer->lookahead == ']';
  }
  scanner->initial_class_character = initial;
  return emit(lexer, CLASS_OPEN);
}

static bool flag_question(Scanner *scanner, TSLexer *lexer) {
  static const char flags[] = "imsRUux";
  unsigned seen = 0;
  bool enable = true;
  bool has_flag = false;
  bool verbose = scanner->verbose;
  for (;;) {
    int32_t c = lexer->lookahead;
    if (c == ')' || c == ':') break;
    if (c == '-' && enable) {
      enable = false;
      has_flag = false;
    } else {
      const char *flag = c > 0 && c < 128 ? strchr(flags, (int)c) : NULL;
      if (!flag) return false;
      unsigned bit = 1u << (unsigned)(flag - flags);
      if (seen & bit) return false;
      seen |= bit;
      has_flag = true;
      if (c == 'x') verbose = enable;
    }
    advance(lexer);
  }
  if (!has_flag) return false;
  scanner->verbose = verbose;
  return emit(lexer, FLAG_QUESTION);
}

static bool
group_question(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead == ':')
    return valid[GROUP_QUESTION] && emit(lexer, GROUP_QUESTION);
  enum TokenType introducer = GROUP_QUESTION;
  if (lexer->lookahead == 'P') {
    introducer = PYTHON_QUESTION;
    advance(lexer);
    lexer->mark_end(lexer);
    if (lexer->lookahead != '<') return false;
  }
  if (lexer->lookahead == '<') {
    if (!valid[introducer]) return false;
    scanner->in_group_name = true;
    return emit(lexer, introducer);
  }
  return valid[FLAG_QUESTION] && flag_question(scanner, lexer);
}

static bool
before_question(TSLexer *lexer, const bool *valid, enum TokenType token) {
  if (!valid[token]) return false;
  advance(lexer);
  return lexer->lookahead == '?' && emit(lexer, token);
}

static int hex_value(int32_t c) {
  if (c >= '0' && c <= '9') return (int)(c - '0');
  if (c >= 'a' && c <= 'f') return (int)(c - 'a') + 10;
  if (c >= 'A' && c <= 'F') return (int)(c - 'A') + 10;
  return -1;
}

static bool
hex_prefix(TSLexer *lexer, bool verbose, enum TokenType token, unsigned width) {
  advance(lexer);
  lexer->mark_end(lexer);
  skip_layout(lexer, verbose);
  bool braced = lexer->lookahead == '{';
  if (braced) {
    advance(lexer);
    skip_layout(lexer, verbose);
  }
  uint32_t value = 0;
  unsigned digits = 0;
  while (braced || digits < width) {
    int digit = hex_value(lexer->lookahead);
    if (digit < 0) break;
    value = (value << 4) | (unsigned)digit;
    if (value > 0x10ffff) return false;
    digits++;
    advance(lexer);
    if (braced || digits < width) skip_layout(lexer, verbose);
  }
  if (value >= 0xd800 && value <= 0xdfff) return false;
  return emit(lexer, token);
}

static bool boundary_prefix(TSLexer *lexer, bool verbose) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead != '{') return false;
  advance(lexer);
  char kind[sizeof("start-half")];
  size_t length = 0;
  for (;;) {
    skip_layout(lexer, verbose);
    int32_t c = lexer->lookahead;
    if (c == '}') break;
    if (length == sizeof(kind) - 1 || ((c < 'a' || c > 'z') && c != '-'))
      return false;
    kind[length++] = (char)c;
    advance(lexer);
  }
  kind[length] = '\0';
  return (strcmp(kind, "start") == 0 ||
           strcmp(kind, "end") == 0 ||
           strcmp(kind, "start-half") == 0 ||
           strcmp(kind, "end-half") == 0) &&
    emit(lexer, BOUNDARY_START);
}

static bool escape(TSLexer *lexer, bool verbose, const bool *valid) {
  advance(lexer);
  if (lexer->eof(lexer)) return false;
  int32_t c = lexer->lookahead;
  if (c == 'x' && valid[HEX_BYTE])
    return hex_prefix(lexer, verbose, HEX_BYTE, 2);
  if (c == 'u' && valid[HEX_SHORT])
    return hex_prefix(lexer, verbose, HEX_SHORT, 4);
  if (c == 'U' && valid[HEX_LONG])
    return hex_prefix(lexer, verbose, HEX_LONG, 8);
  if (c == 'b' && valid[BOUNDARY_START]) return boundary_prefix(lexer, verbose);
  if (
    valid[LITERAL_ESCAPE] &&
    c >= 0 &&
    c <= 0x7f &&
    !(c >= 'A' && c <= 'Z') &&
    !(c >= 'a' && c <= 'z') &&
    !(c >= '0' && c <= '9') &&
    c != '<' &&
    c != '>'
  ) {
    advance(lexer);
    if (c == '\r' && lexer->lookahead == '\n') advance(lexer);
    return emit(lexer, LITERAL_ESCAPE);
  }
  return false;
}

bool tree_sitter_rs_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  Scanner *scanner = payload;
  if (!scanner || valid[ERROR_SENTINEL] || lexer->eof(lexer)) return false;
  int32_t c = lexer->lookahead;
  if (c == '>' && valid[NAME_CLOSE]) {
    scanner->in_group_name = false;
    advance(lexer);
    return emit(lexer, NAME_CLOSE);
  }
  bool layout = scanner->verbose && !scanner->in_group_name;
  if (layout && is_space(c) && valid[VERBOSE_WHITESPACE]) {
    skip_space(lexer);
    return emit(lexer, VERBOSE_WHITESPACE);
  }
  if (layout && c == '#' && valid[VERBOSE_COMMENT]) {
    read_comment(lexer, true);
    return emit(lexer, VERBOSE_COMMENT);
  }
  if (c == '{' && valid[PROPERTY_PLAIN])
    return property_open(lexer, layout, valid);
  if (c == '!' && layout && valid[PROPERTY_BANG]) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (lexer->lookahead == '=') return false;
    skip_layout(lexer, true);
    return lexer->lookahead == '=' && emit(lexer, PROPERTY_BANG);
  }
  if (c == '(') {
    enum TokenType token = scanner->verbose ? OPEN_VERBOSE : OPEN_NORMAL;
    if (!valid[token]) return false;
    advance(lexer);
    return emit(lexer, token);
  }
  if (c == ')' && (valid[RESTORE_NORMAL] || valid[RESTORE_VERBOSE])) {
    scanner->verbose = valid[RESTORE_VERBOSE];
    advance(lexer);
    return emit(lexer, scanner->verbose ? RESTORE_VERBOSE : RESTORE_NORMAL);
  }
  if (c == '?') {
    if (valid[GROUP_QUESTION] || valid[PYTHON_QUESTION] || valid[FLAG_QUESTION])
      return group_question(scanner, lexer, valid);
    return before_question(lexer, valid, QUESTION_BEFORE_QUESTION);
  }
  if (c == '*') return before_question(lexer, valid, STAR_BEFORE_QUESTION);
  if (c == '+') return before_question(lexer, valid, PLUS_BEFORE_QUESTION);
  if (c == '[' && (valid[CLASS_OPEN] || valid[ASCII_OPEN]))
    return class_open(scanner, lexer, valid);
  if (
    scanner->initial_class_character &&
    valid[INITIAL_CHARACTER] &&
    (c == '-' || c == ']')
  ) {
    advance(lexer);
    lexer->mark_end(lexer);
    skip_layout(lexer, scanner->verbose);
    scanner->initial_class_character = c == '-' && lexer->lookahead == '-';
    return emit(lexer, INITIAL_CHARACTER);
  }
  if (c == '-' && valid[LITERAL_HYPHEN]) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (lexer->lookahead == '-') return false;
    if (scanner->verbose) skip_space(lexer);
    return (lexer->lookahead == ']' || lexer->lookahead == '-') &&
      emit(lexer, LITERAL_HYPHEN);
  }
  if (c == 0 && valid[NUL]) {
    advance(lexer);
    return emit(lexer, NUL);
  }
  if (c == '\\') return escape(lexer, scanner->verbose, valid);
  return false;
}

void *tree_sitter_rs_regex_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}

void tree_sitter_rs_regex_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

unsigned
tree_sitter_rs_regex_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *scanner = payload;
  if (!scanner) return 0;
  unsigned state = scanner->verbose |
    (scanner->initial_class_character << 1) |
    (scanner->in_group_name << 2);
  if (!state) return 0;
  buffer[0] = (char)state;
  return 1;
}

void tree_sitter_rs_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (!scanner) return;
  scanner->verbose = length == 1 && (buffer[0] & 1);
  scanner->initial_class_character = length == 1 && (buffer[0] & 2);
  scanner->in_group_name = length == 1 && (buffer[0] & 4);
}
