#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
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

typedef struct {
  bool verbose;
  bool initial_class_character;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static void extend(TSLexer *lexer) {
  advance(lexer);
  lexer->mark_end(lexer);
}

static bool emit(TSLexer *lexer, enum Token token) {
  lexer->result_symbol = token;
  return true;
}

static bool emit_character(TSLexer *lexer, enum Token token) {
  extend(lexer);
  return emit(lexer, token);
}

static bool is_space(int32_t c) {
  return set_contains(whitespace, sizeof(whitespace) / sizeof(*whitespace), c);
}

static bool is_alphanumeric(int32_t c) {
  return (c >= '0' && c <= '9') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= 'a' && c <= 'z');
}

static bool read_comment(TSLexer *lexer, bool mark_end) {
  bool found = false;
  while (lexer->lookahead != '\n' && !lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    if (c < 0 || (c == '\r' && lexer->lookahead == '\n')) break;
    if (mark_end) lexer->mark_end(lexer);
    found = true;
  }
  return found;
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
  enum Token opening = PROPERTY_PLAIN;
  bool bang = false;
  extend(lexer);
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
  extend(lexer);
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
  bool enable = true;
  bool verbose = scanner->verbose;
  while (!lexer->eof(lexer) && lexer->lookahead != ')') {
    int32_t c = lexer->lookahead;
    if (c == ':') break;
    if (c == '-' && enable) enable = false;
    else if (c <= 0 || c >= 128 || !memchr(flags, c, sizeof(flags) - 1))
      return false;
    else if (c == 'x') verbose = enable;
    advance(lexer);
  }
  scanner->verbose = verbose;
  return emit(lexer, FLAG_QUESTION);
}

static bool
group_question(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  extend(lexer);
  if (lexer->lookahead == 'P') {
    extend(lexer);
    return (lexer->lookahead == '<' || lexer->eof(lexer)) &&
      valid[PYTHON_QUESTION] &&
      emit(lexer, PYTHON_QUESTION);
  }
  if (lexer->lookahead == '<' || lexer->lookahead == ':')
    return valid[GROUP_QUESTION] && emit(lexer, GROUP_QUESTION);
  return valid[FLAG_QUESTION] && flag_question(scanner, lexer);
}

static bool
before_question(TSLexer *lexer, const bool *valid, enum Token token) {
  if (!valid[token]) return false;
  extend(lexer);
  return lexer->lookahead == '?' && emit(lexer, token);
}

static bool peek_space(TSLexer *lexer, bool verbose) {
  if (!verbose) return false;
  skip_space(lexer);
  bool in_comment = lexer->lookahead == '#';
  if (in_comment) advance(lexer);
  while (is_space(lexer->lookahead)) {
    if (lexer->lookahead == '\n') in_comment = false;
    advance(lexer);
  }
  return in_comment;
}

static bool class_hyphen(TSLexer *lexer, bool verbose, const bool *valid) {
  extend(lexer);
  if (lexer->lookahead == '-') return false;
  bool in_comment = peek_space(lexer, verbose);
  if (lexer->lookahead == ']' || lexer->lookahead == '-')
    return emit(lexer, LITERAL_HYPHEN);
  if (in_comment) read_comment(lexer, false);
  skip_layout(lexer, verbose);
  if (lexer->lookahead != '-') return false;
  advance(lexer);
  if (lexer->lookahead == '-') return false;
  peek_space(lexer, verbose);
  return lexer->lookahead != ']' &&
    lexer->lookahead != '-' &&
    valid[RANGE_HYPHEN] &&
    emit(lexer, RANGE_HYPHEN);
}

static int hex_value(int32_t c) {
  if (c >= '0' && c <= '9') return (int)(c - '0');
  if (c >= 'a' && c <= 'f') return (int)(c - 'a') + 10;
  if (c >= 'A' && c <= 'F') return (int)(c - 'A') + 10;
  return -1;
}

static bool
hex_prefix(TSLexer *lexer, bool verbose, enum Token token, unsigned width) {
  extend(lexer);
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
  extend(lexer);
  if (lexer->lookahead != '{') return false;
  advance(lexer);
  char kind[sizeof("start-half")];
  size_t length = 0;
  for (;;) {
    skip_layout(lexer, verbose);
    if (lexer->eof(lexer)) return length > 0 && emit(lexer, BOUNDARY_START);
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
  if (valid[RECOVERY_BACKSLASH] && c >= 0x80) {
    lexer->mark_end(lexer);
    return emit(lexer, RECOVERY_BACKSLASH);
  }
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
    !is_alphanumeric(c) &&
    c != '<' &&
    c != '>'
  ) {
    advance(lexer);
    if (c == '\r' && lexer->lookahead == '\n') advance(lexer);
    lexer->mark_end(lexer);
    return emit(lexer, LITERAL_ESCAPE);
  }
  return false;
}

static bool group_name(TSLexer *lexer) {
  const uint32_t letters = sizeof(name_letters) / sizeof(*name_letters);
  const uint32_t numbers = sizeof(name_numbers) / sizeof(*name_numbers);
  bool first = true, supplementary = false;
  while (!lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    if (
      c != '_' &&
      !set_contains(name_letters, letters, c) &&
      (first ||
        (c != '.' &&
          c != '[' &&
          c != ']' &&
          !set_contains(name_numbers, numbers, c)))
    )
      break;
    first = false;
    supplementary |= c > 0xffff;
    lexer->mark_end(lexer);
  }
  return supplementary && emit(lexer, GROUP_NAME);
}

static bool property_text(TSLexer *lexer, enum Token token, int32_t separator) {
  bool found = false;
  for (;;) {
    int32_t c = lexer->lookahead;
    if (
      c == 0 ||
      c == '}' ||
      c == '#' ||
      c == separator ||
      is_space(c) ||
      take_scalar(lexer) < 0
    )
      return found && emit(lexer, token);
    lexer->mark_end(lexer);
    found = true;
  }
}

static bool scan(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  static const bool recovery[TOKEN_COUNT] = {
    [OPEN_NORMAL] = true,
    [OPEN_VERBOSE] = true,
    [CLASS_OPEN] = true,
    [SOURCE_CHARACTER] = true,
    [LITERAL_ESCAPE] = true,
    [HEX_BYTE] = true,
    [HEX_SHORT] = true,
    [HEX_LONG] = true,
    [RECOVERY_BACKSLASH] = true,
  };
  int32_t c = lexer->lookahead;
  bool verbose = scanner->verbose;
  if (valid[RECOVERY_BACKSLASH]) valid = recovery;
  if (valid[COMMENT_BODY]) {
    lexer->mark_end(lexer);
    if (read_comment(lexer, true)) return emit(lexer, COMMENT_BODY);
    return (lexer->eof(lexer) || lexer->lookahead == '\n') &&
      emit(lexer, COMMENT_END);
  }
  if (valid[COMMENT_END] && !is_space(c)) {
    lexer->mark_end(lexer);
    return emit(lexer, COMMENT_END);
  }
  if (lexer->eof(lexer)) return false;
  if (valid[GROUP_NAME]) return group_name(lexer);
  if (valid[NAME_CLOSE]) return c == '>' && emit_character(lexer, NAME_CLOSE);
  enum Token space = verbose ? VERBOSE_WHITESPACE : WHITESPACE;
  if (valid[space] && is_space(c)) {
    skip_space(lexer);
    lexer->mark_end(lexer);
    if (verbose && lexer->lookahead == '#') space = COMMENT_WHITESPACE;
    return emit(lexer, space);
  }
  if (verbose && c == '#' && valid[COMMENT_MARKER])
    return emit_character(lexer, COMMENT_MARKER);
  if (c == '{' && valid[PROPERTY_PLAIN])
    return property_open(lexer, verbose, valid);
  if (verbose && c == '!' && valid[PROPERTY_BANG]) {
    extend(lexer);
    if (lexer->lookahead == '=') return false;
    skip_layout(lexer, true);
    return lexer->lookahead == '=' && emit(lexer, PROPERTY_BANG);
  }
  if (c == 0 && valid[SOURCE_CHARACTER])
    return emit_character(lexer, SOURCE_CHARACTER);
  if (valid[PLAIN_TEXT]) return property_text(lexer, PLAIN_TEXT, '}');
  if (valid[EQUAL_TEXT]) return property_text(lexer, EQUAL_TEXT, '=');
  if (valid[COLON_TEXT]) return property_text(lexer, COLON_TEXT, ':');
  if (valid[UNEQUAL_TEXT]) return property_text(lexer, UNEQUAL_TEXT, '!');
  if (valid[SOURCE_CHARACTER] && c >= 0x80) {
    if (take_scalar(lexer) < 0) return false;
    lexer->mark_end(lexer);
    return emit(lexer, SOURCE_CHARACTER);
  }
  if (c == '(') {
    enum Token token = verbose ? OPEN_VERBOSE : OPEN_NORMAL;
    return valid[token] && emit_character(lexer, token);
  }
  if (c == ')' && (valid[RESTORE_NORMAL] || valid[RESTORE_VERBOSE])) {
    scanner->verbose = valid[RESTORE_VERBOSE];
    return emit_character(
      lexer,
      scanner->verbose ? RESTORE_VERBOSE : RESTORE_NORMAL
    );
  }
  if (c == '?') {
    if (valid[GROUP_QUESTION] || valid[PYTHON_QUESTION] || valid[FLAG_QUESTION])
      return group_question(scanner, lexer, valid);
    return before_question(lexer, valid, QUESTION_BEFORE_QUESTION);
  }
  if (c == '*') return before_question(lexer, valid, STAR_BEFORE_QUESTION);
  if (c == '+') return before_question(lexer, valid, PLUS_BEFORE_QUESTION);
  if (c == '}' && valid[CLOSE_BEFORE_QUESTION]) {
    extend(lexer);
    skip_layout(lexer, verbose);
    return lexer->lookahead == '?' && emit(lexer, CLOSE_BEFORE_QUESTION);
  }
  if (c == '[' && (valid[CLASS_OPEN] || valid[ASCII_OPEN]))
    return class_open(scanner, lexer, valid);
  if (
    scanner->initial_class_character &&
    valid[INITIAL_CHARACTER] &&
    (c == '-' || c == ']')
  ) {
    extend(lexer);
    skip_layout(lexer, verbose);
    scanner->initial_class_character = c == '-' && lexer->lookahead == '-';
    return emit(lexer, INITIAL_CHARACTER);
  }
  if (c == '-' && valid[LITERAL_HYPHEN])
    return class_hyphen(lexer, verbose, valid);
  if (c == '\\') return escape(lexer, verbose, valid);
  return false;
}

bool tree_sitter_rs_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  if (!payload) return false;
  bool found = scan(payload, lexer, valid);
  if (lexer->lookahead > 0x7f) take_scalar(lexer);
  return found;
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
  unsigned state = scanner->verbose | (scanner->initial_class_character << 1);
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
}
