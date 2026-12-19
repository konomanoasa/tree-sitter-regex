#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

typedef struct {
  bool multiline;
  bool verbose;
  bool explicit_capture;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool emit(TSLexer *lexer, enum TokenType token) {
  lexer->result_symbol = token;
  return true;
}

static bool newline(int32_t c) {
  return c == '\n' || c == '\r';
}

static bool line_break(int32_t c) {
  return newline(c) ||
    c == '\v' ||
    c == '\f' ||
    c == 0x85 ||
    c == 0x2028 ||
    c == 0x2029;
}

static bool horizontal(int32_t c) {
  return c == ' ' || c == '\t';
}

#define IN_SET(set, c) set_contains(set, sizeof(set) / sizeof((set)[0]), c)

enum Break {
  OTHER,
  CONTROL,
  EXTEND,
  JOINER,
  SPACING_MARK,
  PREPEND,
  REGIONAL,
  L,
  V,
  T,
  LV,
  LVT
};

static enum Break grapheme_break(int32_t c) {
  if (c < 0x7f) return c < 0x20 ? CONTROL : OTHER;
  if (c == 0x200d) return JOINER;
  if (IN_SET(gcb_extend, c)) return EXTEND;
  if (IN_SET(gcb_control, c)) return CONTROL;
  if (IN_SET(gcb_spacingmark, c)) return SPACING_MARK;
  if (IN_SET(gcb_prepend, c)) return PREPEND;
  if (IN_SET(gcb_regional_indicator, c)) return REGIONAL;
  if (IN_SET(gcb_l, c)) return L;
  if (IN_SET(gcb_v, c)) return V;
  if (IN_SET(gcb_t, c)) return T;
  if (IN_SET(gcb_lv, c)) return LV;
  if (IN_SET(gcb_lvt, c)) return LVT;
  return OTHER;
}

static bool joined(enum Break previous, enum Break next) {
  if (previous == CONTROL || next == CONTROL) return false;
  if (
    previous == PREPEND ||
    next == EXTEND ||
    next == JOINER ||
    next == SPACING_MARK
  )
    return true;
  if (previous == L) return next == L || next == V || next == LV || next == LVT;
  if (previous == LV || previous == V) return next == V || next == T;
  return (previous == LVT || previous == T) && next == T;
}

// UAX #29 GB9c, GB11 and GB12/13 need context within the current cluster.
static void cluster_tail(TSLexer *lexer, int32_t first) {
  enum Break previous = grapheme_break(first);
  bool pictograph = first >= 0x80 && IN_SET(extended_pictographic, first);
  bool after_zwj = false;
  bool consonant = first >= 0x80 && IN_SET(incb_consonant, first);
  bool linker = false;
  bool regional = previous == REGIONAL;
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    if (c < 0x80 && previous != PREPEND) {
      if (first == '\r' && c == '\n') advance(lexer);
      break;
    }
    enum Break next = grapheme_break(c);
    if (
      !joined(previous, next) &&
      !(after_zwj && IN_SET(extended_pictographic, c)) &&
      !(linker && IN_SET(incb_consonant, c)) &&
      !(regional && next == REGIONAL)
    )
      break;
    after_zwj = pictograph && next == JOINER;
    if (next != EXTEND) pictograph = IN_SET(extended_pictographic, c);
    if (consonant && IN_SET(incb_linker, c)) {
      linker = true;
    } else if (!IN_SET(incb_extend, c)) {
      consonant = IN_SET(incb_consonant, c);
      linker = false;
    }
    regional = !regional && next == REGIONAL;
    previous = next;
    advance(lexer);
  }
}

static void cluster(TSLexer *lexer) {
  int32_t c = lexer->lookahead;
  advance(lexer);
  cluster_tail(lexer, c);
}

static bool digit(int32_t c) {
  return c >= '0' && c <= '9';
}

static bool hex_digit(int32_t c) {
  return digit(c) || (c >= 'A' && c <= 'F') || (c >= 'a' && c <= 'f');
}

static void skip_spaces(TSLexer *lexer) {
  while (horizontal(lexer->lookahead) || line_break(lexer->lookahead))
    advance(lexer);
}

static bool scan_count(TSLexer *lexer) {
  skip_spaces(lexer);
  bool minimum = digit(lexer->lookahead);
  while (digit(lexer->lookahead)) advance(lexer);
  skip_spaces(lexer);
  if (lexer->lookahead == ',') {
    advance(lexer);
    skip_spaces(lexer);
    if (!minimum && !digit(lexer->lookahead)) return false;
    while (digit(lexer->lookahead)) advance(lexer);
    skip_spaces(lexer);
  } else if (!minimum) {
    return false;
  }
  return lexer->lookahead == '}';
}

static bool scan_escape(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  int32_t c = lexer->lookahead;
  if (c != 'x' && c != 'N' && c != 'C') return false;
  advance(lexer);
  lexer->mark_end(lexer);
  if (
    c == 'x' &&
    valid[BARE_HEX] &&
    lexer->lookahead != '{' &&
    !hex_digit(lexer->lookahead)
  )
    return emit(lexer, BARE_HEX);
  if (c == 'N' && valid[NON_NEWLINE] && lexer->lookahead != '{')
    return emit(lexer, NON_NEWLINE);
  if (c == 'C' && valid[BYTE_CLASS] && lexer->lookahead != '-')
    return emit(lexer, BYTE_CLASS);
  return false;
}

static bool scan_bracket(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead == ':' && valid[POSIX_OPEN]) {
    advance(lexer);
    while (
      !lexer->eof(lexer) && lexer->lookahead != ':' && lexer->lookahead != ']'
    )
      advance(lexer);
    if (lexer->lookahead == ':') {
      advance(lexer);
      if (lexer->lookahead == ']') return emit(lexer, POSIX_OPEN);
    }
  } else if (lexer->lookahead == '^') {
    return valid[NEGATED_OPEN] && emit(lexer, NEGATED_OPEN);
  }
  return valid[CLASS_OPEN] && emit(lexer, CLASS_OPEN);
}

static bool range_follows(TSLexer *lexer, bool verbose) {
  if (verbose) {
    for (;;) {
      skip_spaces(lexer);
      if (lexer->lookahead != '#') break;
      while (!lexer->eof(lexer) && !line_break(lexer->lookahead))
        advance(lexer);
    }
  }
  int32_t c = lexer->lookahead;
  if (c == ']' || lexer->eof(lexer)) return false;
  if (c == '&' || c == '~') {
    advance(lexer);
    return lexer->lookahead != c;
  }
  return true;
}

static bool scan_member(TSLexer *lexer, const bool *valid, bool verbose) {
  int32_t c = lexer->lookahead;
  if (c == ']' || c == '\\' || c == '[') return false;
  advance(lexer);
  if ((c == '&' || c == '~' || c == '-') && lexer->lookahead == c) return false;
  if (c == '-' && (valid[RANGE_OPERATOR] || valid[TRAILING_HYPHEN])) {
    lexer->mark_end(lexer);
    if (range_follows(lexer, verbose))
      return valid[RANGE_OPERATOR] && emit(lexer, RANGE_OPERATOR);
    if (valid[TRAILING_HYPHEN]) return emit(lexer, TRAILING_HYPHEN);
  } else {
    cluster_tail(lexer, c);
  }
  return emit(lexer, CLASS_CHARACTER);
}

static bool scan_start(TSLexer *lexer, bool literal) {
  int32_t c = lexer->lookahead;
  if (horizontal(c)) {
    cluster(lexer);
    lexer->mark_end(lexer);
    while (horizontal(lexer->lookahead)) advance(lexer);
    if (!newline(lexer->lookahead)) {
      return literal && emit(lexer, LITERAL_CHARACTER);
    }
  } else if (!newline(c)) {
    return false;
  }
  c = lexer->lookahead;
  advance(lexer);
  if (c == '\r' && lexer->lookahead == '\n') advance(lexer);
  lexer->mark_end(lexer);
  return emit(lexer, MULTILINE_START);
}

static bool scan_layout(TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  if (c == '#' && valid[VERBOSE_COMMENT]) {
    do {
      advance(lexer);
    } while (!lexer->eof(lexer) && !line_break(lexer->lookahead));
    return emit(lexer, VERBOSE_COMMENT);
  }
  if (valid[VERBOSE_WHITESPACE] && (horizontal(c) || line_break(c))) {
    do {
      advance(lexer);
      c = lexer->lookahead;
    } while (horizontal(c) || line_break(c));
    return emit(lexer, VERBOSE_WHITESPACE);
  }
  return false;
}

static bool scan_options(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  bool verbose = scanner->verbose;
  bool explicit_capture = scanner->explicit_capture;
  if (lexer->lookahead == ':') return false;
  bool reset = lexer->lookahead == '^';
  bool disable = false;
  if (reset) {
    verbose = false;
    explicit_capture = false;
    advance(lexer);
  }
  for (;;) {
    int32_t c = lexer->lookahead;
    if (c == '-' && !disable && !reset) {
      disable = true;
    } else if (c == 'y') {
      advance(lexer);
      if (lexer->lookahead != '{') return false;
      advance(lexer);
      if (lexer->lookahead != 'g' && lexer->lookahead != 'w') return false;
      advance(lexer);
      if (lexer->lookahead != '}') return false;
    } else if (c == 'n') {
      explicit_capture = !disable;
    } else if (c == 'x') {
      verbose = !disable;
    } else if (c <= 0 || c > 127 || !strchr("iJmsUwDPSWXub", c)) {
      break;
    }
    advance(lexer);
  }
  if (scanner->multiline && reset && !verbose) return false;
  enum TokenType token;
  if (lexer->lookahead == ')') {
    if (scanner->multiline && !verbose && scanner->verbose) return false;
    token = SETTING_QUESTION;
  } else if (lexer->lookahead == ':') {
    token = SCOPE_QUESTION;
  } else {
    return false;
  }
  if (!valid[token]) return false;
  scanner->verbose = verbose;
  scanner->explicit_capture = explicit_capture;
  return emit(lexer, token);
}

static bool scan_quote(TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  advance(lexer);
  lexer->mark_end(lexer);
  if (c == '\\' && lexer->lookahead == 'E') {
    if (!valid[QUOTE_END]) return false;
    advance(lexer);
    lexer->mark_end(lexer);
    return emit(lexer, QUOTE_END);
  }
  cluster_tail(lexer, c);
  lexer->mark_end(lexer);
  return emit(lexer, QUOTED_CHARACTER);
}

void *tree_sitter_swift_regex_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}

void tree_sitter_swift_regex_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

bool tree_sitter_swift_regex_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  Scanner *scanner = payload;
  if (!scanner || valid[ERROR_SENTINEL]) return false;
  if (lexer->eof(lexer)) return valid[QUOTE_EOF] && emit(lexer, QUOTE_EOF);
  int32_t c = lexer->lookahead;
  if (valid[QUOTED_CHARACTER]) {
    if (scanner->multiline && newline(c)) return false;
    return scan_quote(lexer, valid);
  }
  if (valid[MULTILINE_START] && scan_start(lexer, valid[LITERAL_CHARACTER])) {
    scanner->multiline = lexer->result_symbol == MULTILINE_START;
    scanner->verbose = scanner->multiline;
    return true;
  }
  if (c == '(') {
    enum TokenType token = scanner->explicit_capture
      ? (scanner->verbose ? OPEN_EXPLICIT_VERBOSE : OPEN_EXPLICIT)
      : (scanner->verbose ? OPEN_VERBOSE : OPEN_NORMAL);
    if (valid[token]) {
      advance(lexer);
      return emit(lexer, token);
    }
  }
  if (c == ')') {
    for (
      enum TokenType token = RESTORE_NORMAL; token <= RESTORE_EXPLICIT_VERBOSE;
      token++
    ) {
      if (!valid[token]) continue;
      scanner->verbose =
        token == RESTORE_VERBOSE || token == RESTORE_EXPLICIT_VERBOSE;
      scanner->explicit_capture =
        token == RESTORE_EXPLICIT || token == RESTORE_EXPLICIT_VERBOSE;
      advance(lexer);
      return emit(lexer, token);
    }
  }
  if (c == '?' && (valid[SETTING_QUESTION] || valid[SCOPE_QUESTION]))
    return scan_options(scanner, lexer, valid);
  if (
    scanner->verbose &&
    (valid[LITERAL_CHARACTER] || valid[CLASS_CHARACTER]) &&
    scan_layout(lexer, valid)
  )
    return true;
  if (scanner->multiline && newline(c)) return false;
  if (c == '\\' && (valid[BARE_HEX] || valid[NON_NEWLINE] || valid[BYTE_CLASS]))
    return scan_escape(lexer, valid);
  if (c == '[' && (valid[CLASS_OPEN] || valid[POSIX_OPEN]))
    return scan_bracket(lexer, valid);
  if (valid[CLASS_CHARACTER])
    return scan_member(lexer, valid, scanner->verbose);
  if (c == '{' && (valid[COUNT_OPEN] || valid[LITERAL_CHARACTER])) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (scan_count(lexer)) return valid[COUNT_OPEN] && emit(lexer, COUNT_OPEN);
    return valid[LITERAL_CHARACTER] && emit(lexer, LITERAL_CHARACTER);
  }
  if (!valid[LITERAL_CHARACTER]) return false;
  switch (lexer->lookahead) {
    case '^':
    case '$':
    case '.':
    case '|':
    case '*':
    case '+':
    case '?':
    case '(':
    case ')':
    case '[':
    case '\\':
      return false;
    default:
      cluster(lexer);
      return emit(lexer, LITERAL_CHARACTER);
  }
}

unsigned tree_sitter_swift_regex_external_scanner_serialize(
  void *payload,
  char *buffer
) {
  const Scanner *scanner = payload;
  if (
    !scanner ||
    (!scanner->multiline && !scanner->verbose && !scanner->explicit_capture)
  )
    return 0;
  buffer[0] = scanner->multiline |
    (scanner->verbose << 1) |
    (scanner->explicit_capture << 2);
  return 1;
}

void tree_sitter_swift_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (!scanner) return;
  unsigned flags = length == 1 ? (unsigned char)buffer[0] : 0;
  scanner->multiline = (flags & 1) != 0;
  scanner->verbose = (flags & 2) != 0;
  scanner->explicit_capture = (flags & 4) != 0;
}
