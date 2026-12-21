#include "../../common/scanner.h"
#include "tokens.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

typedef struct {
  bool multiline;
  bool single_line_scope;
  bool verbose;
  bool explicit_capture;
  bool pending_mark;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool emit(TSLexer *lexer, enum Token token) {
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

static bool extends_ascii(int32_t c) {
  return c >= 0x80 &&
    (c == 0x200d || IN_SET(gcb_extend, c) || IN_SET(gcb_spacingmark, c));
}

// Check adjacency now: the generated lexer cannot clear a flag on intervening punctuation.
static bool
finish_control(Scanner *scanner, TSLexer *lexer, int32_t c, enum Token token) {
  if (c == '\r' && lexer->lookahead == '\n') advance(lexer);
  lexer->mark_end(lexer);
  scanner->pending_mark =
    lexer->lookahead >= 0x80 && extends_ascii(take_scalar(lexer));
  return emit(lexer, token);
}

// A token that a decoded multibyte character ends looks ahead through all of it.
static void cover_decoded(TSLexer *lexer) {
  if (lexer->lookahead >= 0x80) take_scalar(lexer);
}

// After `(*`, Swift reads a directive or an option wherever one of these words
// begins the name, including the longer words that start with them.
static const char *const callout_keywords[] = {
  "ACCEPT",
  "F",
  "MARK",
  "COMMIT",
  "PRUNE",
  "SKIP",
  "THEN",
  "CR",
  "ANY",
  "LF",
  "NUL",
  "BSR_ANYCRLF",
  "BSR_UNICODE",
  "NOTEMPTY",
  "NO_AUTO_POSSESS",
  "NO_DOTSTAR_ANCHOR",
  "NO_JIT",
  "NO_START_OPT",
  "UTF",
  "UCP",
  "LIMIT_DEPTH",
  "LIMIT_HEAP",
  "LIMIT_MATCH",
};

// A word matches whole characters, so a mark after its last letter breaks it.
static bool callout_keyword(const int32_t *name, size_t length) {
  for (
    size_t i = 0; i < sizeof(callout_keywords) / sizeof(*callout_keywords); i++
  ) {
    const char *keyword = callout_keywords[i];
    size_t j = 0;
    while (keyword[j] && j < length && name[j] == keyword[j]) j++;
    if (!keyword[j] && (j == length || !extends_ascii(name[j]))) return true;
  }
  return false;
}

static bool scan_group_name(TSLexer *lexer, enum Token token) {
  int32_t name[sizeof("NO_DOTSTAR_ANCHOR")];
  size_t length = 0;
  bool underscore = false, non_ascii = false, colon = false;
  while (!lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    if (c < 0) break;
    if (extends_ascii(c)) {
      if (length == 0 || underscore) break;
    } else if (IN_SET(numeric_type, c)) {
      if (length == 0) break;
    } else if (c != '_' && !IN_SET(alphabetic, c)) {
      colon = c == ':';
      break;
    }
    if (length < sizeof(name) / sizeof(*name)) name[length] = c;
    length++;
    non_ascii |= c >= 0x80;
    underscore = c == '_';
    lexer->mark_end(lexer);
  }
  // The generated lexer resolves the remaining ASCII names against keywords.
  if (token == GROUP_NAME) return non_ascii && emit(lexer, token);
  // A name before `:` is a group kind or no callout.
  return length > 0 &&
    !colon &&
    !callout_keyword(name, length) &&
    emit(lexer, token);
}

static bool ascii_symbol(int32_t c) {
  return (c >= ' ' && c <= '/') ||
    (c >= ':' && c <= '@') ||
    (c >= '[' && c <= '\x60') ||
    (c >= '{' && c <= '~');
}

static bool is_extender(enum Break kind) {
  return kind == EXTEND || kind == JOINER || kind == SPACING_MARK;
}

static bool joined(enum Break previous, enum Break next) {
  if (next == CONTROL) return false;
  if (previous == PREPEND || is_extender(next)) return true;
  if (previous == L) return next == L || next == V || next == LV || next == LVT;
  if (previous == LV || previous == V) return next == V || next == T;
  return (previous == LVT || previous == T) && next == T;
}

// UAX #29 GB9c, GB11 and GB12/13 need context within the current cluster.
static bool scan_cluster(
  Scanner *scanner,
  TSLexer *lexer,
  const bool *valid,
  int32_t first
) {
  if (first < 0) return false;
  enum Token token = valid[QUOTED_CHARACTER] ? QUOTED_CHARACTER
    : valid[CLASS_CHARACTER]                 ? CLASS_CHARACTER
                                             : LITERAL_CHARACTER;
  enum Break previous = grapheme_break(first);
  if (previous == CONTROL) return finish_control(scanner, lexer, first, token);
  if (
    token != QUOTED_CHARACTER &&
    !valid[MULTILINE_START] &&
    !scanner->pending_mark &&
    is_extender(previous)
  )
    return false;
  bool pictograph = first >= 0x80 && IN_SET(extended_pictographic, first);
  bool after_zwj = false;
  bool consonant = first >= 0x80 && IN_SET(incb_consonant, first);
  bool linker = false;
  bool regional = previous == REGIONAL;
  lexer->mark_end(lexer);
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    if ((c < 0x80 || line_break(c)) && previous != PREPEND) {
      cover_decoded(lexer);
      break;
    }
    c = take_scalar(lexer);
    if (c < 0) break;
    enum Break next = grapheme_break(c);
    if (token != QUOTED_CHARACTER && ascii_symbol(first) && is_extender(next))
      return false;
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
    lexer->mark_end(lexer);
  }
  scanner->pending_mark = false;
  return emit(lexer, token);
}

static bool digit(int32_t c) {
  return c >= '0' && c <= '9';
}

static bool hex_digit(int32_t c) {
  return digit(c) || (c >= 'A' && c <= 'F') || (c >= 'a' && c <= 'f');
}

// Pattern_White_Space, less the newlines that a single-line scope forbids.
static bool whitespace(int32_t c, bool single_line) {
  return horizontal(c) ||
    c == 0x200e ||
    c == 0x200f ||
    (line_break(c) && !(single_line && newline(c)));
}

#define NO_SCALAR (-2)

// A space and the marks that follow it form one whitespace character.
// Returns the scalar read after the whitespace, if any.
static int32_t skip_spaces(TSLexer *lexer) {
  while (whitespace(lexer->lookahead, false)) {
    bool space = lexer->lookahead == ' ';
    advance(lexer);
    while (
      space && lexer->lookahead >= 0x80 && !whitespace(lexer->lookahead, false)
    ) {
      int32_t c = take_scalar(lexer);
      if (!extends_ascii(c)) return c;
    }
  }
  return NO_SCALAR;
}

static bool
scan_whitespace(Scanner *scanner, TSLexer *lexer, enum Token token) {
  int32_t c;
  do {
    c = lexer->lookahead;
    advance(lexer);
    if (c == ' ') {
      lexer->mark_end(lexer);
      while (lexer->lookahead >= 0x80 && !whitespace(lexer->lookahead, false)) {
        if (!extends_ascii(take_scalar(lexer))) return emit(lexer, token);
        lexer->mark_end(lexer);
      }
    }
  } while (whitespace(lexer->lookahead, scanner->single_line_scope));
  return c == ' ' ? emit(lexer, token)
                  : finish_control(scanner, lexer, c, token);
}

// Swift recognizes a numeric grapheme before checking for decimal digits.
static bool scan_bound(TSLexer *lexer, bool *present) {
  int32_t c = *present ? NO_SCALAR : skip_spaces(lexer);
  for (;; c = NO_SCALAR) {
    if (c == NO_SCALAR) {
      if (digit(lexer->lookahead)) {
        advance(lexer);
        *present = true;
        continue;
      }
      if (lexer->lookahead < 0x80 || whitespace(lexer->lookahead, false)) break;
      c = take_scalar(lexer);
    }
    if (c < 0 || (!IN_SET(numeric_type, c) && !(*present && extends_ascii(c))))
      return false;
    *present = true;
  }
  return skip_spaces(lexer) == NO_SCALAR;
}

// A numeric grapheme after the digits belongs to the number and fails conversion.
static bool scan_reference_digits(TSLexer *lexer) {
  while (digit(lexer->lookahead)) advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead >= 0x80) {
    int32_t c = take_scalar(lexer);
    if (c >= 0 && (IN_SET(numeric_type, c) || extends_ascii(c))) return false;
  }
  return emit(lexer, REFERENCE_DIGITS);
}

// A mark after `{` joins it, so the brace opens nothing.
static bool scan_count(TSLexer *lexer, bool *joined) {
  bool minimum = false, maximum = false;
  if (lexer->lookahead >= 0x80 && !whitespace(lexer->lookahead, false)) {
    int32_t c = take_scalar(lexer);
    *joined = extends_ascii(c);
    if (*joined || c < 0 || !IN_SET(numeric_type, c)) return false;
    minimum = true;
  }
  if (!scan_bound(lexer, &minimum)) return false;
  if (lexer->lookahead == ',') {
    advance(lexer);
    if (!scan_bound(lexer, &maximum)) return false;
  }
  if (lexer->lookahead == '}') return minimum || maximum;
  cover_decoded(lexer);
  return false;
}

static unsigned escape_length(TSLexer *lexer, bool octal) {
  unsigned digits = 0;
  while (digits < (octal ? 3u : 2u)) {
    int32_t c = lexer->lookahead;
    if (octal ? (c < '0' || c > '7') : !hex_digit(c)) break;
    advance(lexer);
    if (lexer->lookahead >= 0x80) {
      // Swift compares octal characters to the closed range "0"..."7".
      bool attached = extends_ascii(take_scalar(lexer));
      if (!attached || (octal && c != '7')) digits++;
      break;
    }
    digits++;
  }
  return digits;
}

// White_Space beyond ASCII.
static bool unicode_space(int32_t c) {
  return c == 0x85 ||
    c == 0xa0 ||
    c == 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c == 0x2028 ||
    c == 0x2029 ||
    c == 0x202f ||
    c == 0x205f ||
    c == 0x3000;
}

// A backslash escapes a whole whitespace character, including its marks.
static bool scan_escape(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  int32_t c = lexer->lookahead;
  if (c == '\t' || c == ' ' || newline(c) || unicode_space(c)) {
    if (
      !valid[ESCAPED_WHITESPACE] || (scanner->single_line_scope && newline(c))
    )
      return false;
    advance(lexer);
    if (grapheme_break(c) == CONTROL)
      return finish_control(scanner, lexer, c, ESCAPED_WHITESPACE);
    lexer->mark_end(lexer);
    bool marked = false;
    while (lexer->lookahead >= 0x80 && extends_ascii(take_scalar(lexer))) {
      lexer->mark_end(lexer);
      marked = true;
    }
    return (marked || c != ' ') && emit(lexer, ESCAPED_WHITESPACE);
  }
  if (c != '0' && c != 'x' && c != 'N' && c != 'C' && c != 'Q') {
    cover_decoded(lexer);
    return false;
  }
  advance(lexer);
  lexer->mark_end(lexer);
  const int32_t next = lexer->lookahead;
  if (next >= 0x80 && extends_ascii(take_scalar(lexer))) return false;
  if (c == '0') {
    static const enum Token lengths[] = {OCTAL_ONE, OCTAL_TWO, OCTAL_THREE};
    if (next < '0' || next > '7') return false;
    unsigned digits = escape_length(lexer, true);
    return digits &&
      valid[lengths[digits - 1]] &&
      emit(lexer, lengths[digits - 1]);
  }
  if (c == 'Q') return valid[QUOTE_START] && emit(lexer, QUOTE_START);
  if (c == 'x' && next != '{') {
    unsigned digits = hex_digit(next) ? escape_length(lexer, false) : 0;
    enum Token token = digits == 2 ? BYTE_HEX
      : digits == 1                ? SHORT_HEX
                                   : BARE_HEX;
    return valid[token] && emit(lexer, token);
  }
  if (c == 'N' && valid[NON_NEWLINE] && next != '{')
    return emit(lexer, NON_NEWLINE);
  if (c == 'C' && valid[BYTE_CLASS] && next != '-')
    return emit(lexer, BYTE_CLASS);
  return false;
}

typedef struct {
  TSLexer *lexer;
  int32_t pending;
  bool prepend;
} Delimiters;

// Swift reads an ASCII delimiter only as a grapheme cluster of its own.
// Keep ASCII in lookahead so a payload can mark its end before a delimiter.
static int32_t next_delimiter(Delimiters *text) {
  TSLexer *lexer = text->lexer;
  int32_t c = text->pending;
  text->pending = NO_SCALAR;
  if (c == NO_SCALAR) c = lexer->eof(lexer) ? -1 : take_scalar(lexer);
  if (c < 0) return -1;
  bool joined = text->prepend;
  text->prepend = c >= 0x80 && IN_SET(gcb_prepend, c);
  if (c < ' ' || c >= 0x7f) return c;
  if (joined) return 0x80;
  if (lexer->lookahead < 0x80) return c;
  int32_t next = take_scalar(lexer);
  if (extends_ascii(next)) return 0x80;
  text->pending = next;
  return c;
}

static const char property_stops[] = "[]\\}:=";

static bool is_stop(int32_t c, const char *stops) {
  return c > 0 && c < 0x80 && strchr(stops, c);
}

static bool scan_payload(TSLexer *lexer, enum Token token, bool single_line) {
  static const char *const stops[] = {
    [PROPERTY_TEXT] = property_stops,
    [CHARACTER_NAME] = "}",
    [PAREN_TEXT] = ")",
    [CALLOUT_ARGUMENT] = ",}",
    [BLOCK_TEXT] = "}",
    [BACKTICK_TEXT] = "\x60",
    [SINGLE_QUOTE_TEXT] = "'",
    [DOUBLE_QUOTE_TEXT] = "\"",
    [CARET_TEXT] = "^",
    [PERCENT_TEXT] = "%",
    [HASH_TEXT] = "#",
    [DOLLAR_TEXT] = "$",
    [BRACE_TEXT] = "}",
  };
  Delimiters text = {lexer, NO_SCALAR, false};
  bool first = true, initial_u = false;
  for (;;) {
    lexer->mark_end(lexer);
    int32_t c = next_delimiter(&text);
    if (c < 0 || (single_line && newline(c)) || is_stop(c, stops[token])) break;
    if (first && (extends_ascii(c) || (token == BLOCK_TEXT && c == '{')))
      return false;
    if (initial_u && c == '+') return false;
    initial_u = first && token == CHARACTER_NAME && c == 'U';
    first = false;
  }
  return !first && emit(lexer, token);
}

// `[:` opens a property only when its name and value end at `:]`.
static enum Token bracket_open(TSLexer *lexer) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead == '^') return NEGATED_OPEN;
  if (lexer->lookahead != ':') return CLASS_OPEN;

  Delimiters text = {lexer, NO_SCALAR, false};
  if (next_delimiter(&text) != ':') return CLASS_OPEN;
  int32_t c = next_delimiter(&text);
  enum Token token = c == '^' ? NEGATED_POSIX_OPEN : POSIX_OPEN;
  for (bool value = false;; c = next_delimiter(&text)) {
    if (c == ':') return next_delimiter(&text) == ']' ? token : CLASS_OPEN;
    if (c == '=' && !value) {
      value = true;
    } else if (c < 0 || is_stop(c, property_stops)) {
      return CLASS_OPEN;
    }
  }
}

static bool range_follows(TSLexer *lexer, bool verbose) {
  if (verbose) {
    for (;;) {
      if (skip_spaces(lexer) != NO_SCALAR) return true;
      if (lexer->lookahead != '#') break;
      while (!lexer->eof(lexer) && !line_break(lexer->lookahead))
        advance(lexer);
    }
  }
  int32_t c = lexer->lookahead;
  if (c == ']' || lexer->eof(lexer)) return false;
  if (c == '&' || c == '~' || c == '-') {
    advance(lexer);
    return lexer->lookahead != c;
  }
  cover_decoded(lexer);
  return true;
}

static bool scan_member(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  if (c == ']' || c == '\\' || c == '[') return false;
  c = take_scalar(lexer);
  if ((c == '&' || c == '~' || c == '-') && lexer->lookahead == c) return false;
  if (c == '-' && (valid[RANGE_OPERATOR] || valid[TRAILING_HYPHEN])) {
    lexer->mark_end(lexer);
    if (range_follows(lexer, scanner->verbose))
      return valid[RANGE_OPERATOR] && emit(lexer, RANGE_OPERATOR);
    if (valid[TRAILING_HYPHEN]) return emit(lexer, TRAILING_HYPHEN);
    return emit(lexer, CLASS_CHARACTER);
  }
  return scan_cluster(scanner, lexer, valid, c);
}

static bool scan_start(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  if (horizontal(c)) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (lexer->lookahead >= 0x80)
      return valid[LITERAL_CHARACTER] && scan_cluster(scanner, lexer, valid, c);
    while (horizontal(lexer->lookahead)) advance(lexer);
    if (!newline(lexer->lookahead)) {
      return valid[LITERAL_CHARACTER] && emit(lexer, LITERAL_CHARACTER);
    }
  }
  c = lexer->lookahead;
  advance(lexer);
  return finish_control(scanner, lexer, c, MULTILINE_START);
}

static bool scan_layout(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  if (c == '#') {
    advance(lexer);
    lexer->mark_end(lexer);
    bool empty = lexer->eof(lexer) || line_break(lexer->lookahead);
    enum Token marker = valid[CLASS_CHARACTER]
      ? (empty ? EMPTY_CLASS_COMMENT : CLASS_COMMENT_MARKER)
      : (empty ? EMPTY_COMMENT : COMMENT_MARKER);
    if (lexer->lookahead >= 0x80 && extends_ascii(take_scalar(lexer)))
      return false;
    return valid[marker] && emit(lexer, marker);
  }
  enum Token space =
    valid[GROUP_WHITESPACE] ? GROUP_WHITESPACE : VERBOSE_WHITESPACE;
  return valid[space] &&
    whitespace(c, scanner->single_line_scope) &&
    scan_whitespace(scanner, lexer, space);
}

static bool scan_options(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  bool verbose = scanner->verbose;
  bool explicit_capture = scanner->explicit_capture;
  int32_t first = lexer->lookahead;
  if (first == ':') return false;
  // Only a `|` directly after `~` limits the absent function to two expressions.
  if (first == '~') {
    advance(lexer);
    return lexer->lookahead == '|' &&
      valid[ABSENT_QUESTION] &&
      emit(lexer, ABSENT_QUESTION);
  }
  if (first == 'C' || first == 'P') {
    advance(lexer);
    int32_t c = lexer->lookahead;
    // A `P` that no name syntax follows is a flag.
    if (first == 'C' || c == '<' || c == '=' || c == '>') {
      enum Token token = first == 'C' ? CALLOUT_QUESTION : PYTHON_QUESTION;
      lexer->mark_end(lexer);
      return valid[token] && emit(lexer, token);
    }
  }
  bool reset = first == '^';
  bool disable = false;
  bool unset_verbose = false;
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
      unset_verbose = disable;
    } else if (c <= 0 || c > 127 || !strchr("iJmsUwDPSWXub", c)) {
      break;
    }
    advance(lexer);
  }
  enum Token token;
  if (lexer->lookahead == ')') {
    if (scanner->multiline && (reset || unset_verbose)) return false;
    token = SETTING_QUESTION;
  } else if (lexer->lookahead == ':') {
    token = scanner->multiline && !scanner->single_line_scope && !verbose
      ? LINE_SCOPE_QUESTION
      : SCOPE_QUESTION;
  } else {
    return false;
  }
  if (!valid[token]) return false;
  if (token == LINE_SCOPE_QUESTION) scanner->single_line_scope = true;
  scanner->verbose = verbose;
  scanner->explicit_capture = explicit_capture;
  return emit(lexer, token);
}

static bool scan_quote(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  int32_t c = take_scalar(lexer);
  if (c == '\\' && lexer->lookahead == 'E') {
    lexer->mark_end(lexer);
    advance(lexer);
    return lexer->lookahead >= 0x80 &&
      extends_ascii(take_scalar(lexer)) &&
      emit(lexer, QUOTED_CHARACTER);
  }
  return scan_cluster(scanner, lexer, valid, c);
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
  if (valid[LINE_SCOPE_END] && scanner->single_line_scope) {
    scanner->single_line_scope = false;
    return emit(lexer, LINE_SCOPE_END);
  }
  if (lexer->eof(lexer)) return valid[QUOTE_EOF] && emit(lexer, QUOTE_EOF);
  int32_t c = lexer->lookahead;
  if (scanner->single_line_scope && newline(c)) return false;
  if (valid[CONTROL_WHITESPACE] && (c == '\t' || newline(c))) {
    advance(lexer);
    return finish_control(scanner, lexer, c, CONTROL_WHITESPACE);
  }
  if (
    (valid[COUNT_WHITESPACE] || valid[ESCAPE_WHITESPACE]) &&
    whitespace(c, scanner->single_line_scope)
  )
    return scan_whitespace(
      scanner,
      lexer,
      valid[COUNT_WHITESPACE] ? COUNT_WHITESPACE : ESCAPE_WHITESPACE
    );
  if (valid[REFERENCE_DIGITS] && digit(c)) return scan_reference_digits(lexer);
  if (valid[COMMENT_BODY]) {
    if (line_break(c)) return false;
    do advance(lexer);
    while (!lexer->eof(lexer) && !line_break(lexer->lookahead));
    lexer->mark_end(lexer);
    cover_decoded(lexer);
    return emit(lexer, COMMENT_BODY);
  }
  if (valid[QUOTED_CHARACTER]) {
    if (scanner->multiline && newline(c)) return false;
    return scan_quote(scanner, lexer, valid);
  }
  if (valid[MULTILINE_START] && (horizontal(c) || newline(c))) {
    if (!scan_start(scanner, lexer, valid)) return false;
    scanner->multiline = lexer->result_symbol == MULTILINE_START;
    scanner->verbose = scanner->multiline;
    return true;
  }
  if (c == '(') {
    enum Token token = scanner->explicit_capture
      ? (scanner->verbose ? OPEN_EXPLICIT_VERBOSE : OPEN_EXPLICIT)
      : (scanner->verbose ? OPEN_VERBOSE : OPEN_NORMAL);
    if (valid[token]) {
      advance(lexer);
      return emit(lexer, token);
    }
  }
  if (c == ')') {
    for (
      enum Token token = RESTORE_NORMAL; token <= RESTORE_EXPLICIT_VERBOSE;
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
  if (
    c == '?' &&
    (valid[ABSENT_QUESTION] ||
      valid[CALLOUT_QUESTION] ||
      valid[LINE_SCOPE_QUESTION] ||
      valid[PYTHON_QUESTION] ||
      valid[SCOPE_QUESTION] ||
      valid[SETTING_QUESTION])
  )
    return scan_options(scanner, lexer, valid);
  if (
    scanner->verbose &&
    (valid[LITERAL_CHARACTER] || valid[CLASS_CHARACTER]) &&
    (whitespace(c, false) || c == '#')
  )
    return scan_layout(scanner, lexer, valid);
  if (
    c == '\\' &&
    (valid[ESCAPED_WHITESPACE] ||
      valid[OCTAL_ONE] ||
      valid[BARE_HEX] ||
      valid[NON_NEWLINE] ||
      valid[BYTE_CLASS] ||
      valid[QUOTE_START])
  )
    return scan_escape(scanner, lexer, valid);
  if (
    c == '[' &&
    (valid[CLASS_OPEN] ||
      valid[NEGATED_OPEN] ||
      valid[POSIX_OPEN] ||
      valid[NEGATED_POSIX_OPEN])
  ) {
    enum Token token = bracket_open(lexer);
    return valid[token] && emit(lexer, token);
  }
  if (valid[CLASS_CHARACTER]) return scan_member(scanner, lexer, valid);
  if (c == '{' && (valid[COUNT_OPEN] || valid[LITERAL_CHARACTER])) {
    advance(lexer);
    lexer->mark_end(lexer);
    bool joined = false;
    if (scan_count(lexer, &joined))
      return valid[COUNT_OPEN] && emit(lexer, COUNT_OPEN);
    return !joined &&
      valid[LITERAL_CHARACTER] &&
      emit(lexer, LITERAL_CHARACTER);
  }
  if (valid[CALLOUT_NAME]) return scan_group_name(lexer, CALLOUT_NAME);
  if (valid[GROUP_NAME]) return scan_group_name(lexer, GROUP_NAME);
  if (!valid[LITERAL_CHARACTER]) {
    for (enum Token token = PROPERTY_TEXT; token <= BRACE_TEXT; token++)
      if (valid[token])
        return scan_payload(lexer, token, scanner->single_line_scope);
    return false;
  }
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
      return scan_cluster(scanner, lexer, valid, take_scalar(lexer));
  }
}

unsigned tree_sitter_swift_regex_external_scanner_serialize(
  void *payload,
  char *buffer
) {
  const Scanner *scanner = payload;
  if (!scanner) return 0;
  unsigned flags = scanner->multiline |
    (scanner->verbose << 1) |
    (scanner->explicit_capture << 2) |
    (scanner->single_line_scope << 3) |
    (scanner->pending_mark << 4);
  if (!flags) return 0;
  buffer[0] = (char)flags;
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
  scanner->single_line_scope = (flags & 8) != 0;
  scanner->pending_mark = (flags & 16) != 0;
}
