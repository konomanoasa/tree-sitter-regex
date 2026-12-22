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
  bool no_reserved_end;
  bool partial;
  uint32_t block_width;
  unsigned capture_bytes;
  char captures[TREE_SITTER_SERIALIZATION_BUFFER_SIZE - 1];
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

static bool
finish_control(Scanner *scanner, TSLexer *lexer, int32_t c, enum Token token) {
  if (c == '\r' && lexer->lookahead == '\n') advance(lexer);
  lexer->mark_end(lexer);
  scanner->pending_mark =
    lexer->lookahead >= 0x80 && extends_ascii(take_scalar(lexer));
  return emit(lexer, token);
}

static void cover_decoded(TSLexer *lexer) {
  if (lexer->lookahead >= 0x80) take_scalar(lexer);
}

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

static unsigned write_varint(char *bytes, uint32_t value) {
  unsigned length = 0;
  while (value) {
    uint8_t digit = value & 127;
    value >>= 7;
    bytes[length++] = (char)(digit | (value ? 128 : 0));
  }
  return length;
}

/* Zero separates names, so NFD varints must exclude it. */
typedef struct {
  unsigned length;
  char bytes[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  uint8_t orders[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
} CaptureName;

static const CanonicalMapping *canonical_mapping(int32_t scalar) {
  if (scalar < canonical_mappings[0].scalar) return NULL;
  size_t lo = 0,
         hi = sizeof(canonical_mappings) / sizeof(canonical_mappings[0]);
  while (lo < hi) {
    size_t mid = lo + (hi - lo) / 2;
    const CanonicalMapping *entry = &canonical_mappings[mid];
    if (entry->scalar == scalar) return entry;
    if (entry->scalar < scalar) lo = mid + 1;
    else hi = mid;
  }
  return NULL;
}

static void append_capture_scalar(CaptureName *name, int32_t scalar) {
  if (name->length == sizeof(name->bytes)) return;
  if (scalar >= 0xac00 && scalar <= 0xd7a3) {
    int32_t index = scalar - 0xac00;
    append_capture_scalar(name, 0x1100 + index / 588);
    append_capture_scalar(name, 0x1161 + (index % 588) / 28);
    if (index % 28) append_capture_scalar(name, 0x11a7 + index % 28);
    return;
  }
  const CanonicalMapping *entry = canonical_mapping(scalar);
  if (entry && entry->first) {
    append_capture_scalar(name, entry->first);
    if (entry->second) append_capture_scalar(name, entry->second);
    return;
  }
  char encoded[5];
  unsigned size = write_varint(encoded, (uint32_t)scalar);
  if (name->length + size > sizeof(name->bytes)) {
    name->length = sizeof(name->bytes);
    return;
  }
  uint8_t order = entry ? entry->order : 0;
  unsigned pos = name->length;
  while (order && pos && name->orders[pos - 1] > order) --pos;
  unsigned tail = name->length - pos;
  memmove(name->bytes + pos + size, name->bytes + pos, tail);
  memmove(name->orders + pos + size, name->orders + pos, tail);
  memcpy(name->bytes + pos, encoded, size);
  memset(name->orders + pos, order, size);
  name->length += size;
}

static bool has_capture(const Scanner *scanner, const CaptureName *name) {
  for (unsigned pos = 0; pos < scanner->capture_bytes;) {
    const char *entry = scanner->captures + pos;
    size_t length = strlen(entry);
    if (length == name->length && !memcmp(entry, name->bytes, length))
      return true;
    pos += (unsigned)length + 1;
  }
  return false;
}

static unsigned capture_capacity(const Scanner *scanner) {
  return sizeof(scanner->captures) -
    (scanner->block_width ? sizeof(scanner->block_width) : 0);
}

static void register_capture(Scanner *scanner, const CaptureName *name) {
  if (has_capture(scanner, name)) return;
  if (scanner->capture_bytes + name->length + 1 > capture_capacity(scanner)) {
    scanner->partial = true;
    return;
  }
  memcpy(scanner->captures + scanner->capture_bytes, name->bytes, name->length);
  scanner->capture_bytes += name->length;
  scanner->captures[scanner->capture_bytes++] = 0;
}

static bool
keyword_prefix(const int32_t *prefix, size_t length, const char *keyword) {
  size_t i = 0;
  while (keyword[i] && i < length && prefix[i] == keyword[i]) i++;
  return !keyword[i] && (i == length || !extends_ascii(prefix[i]));
}

static enum Token read_name(
  Scanner *scanner,
  TSLexer *lexer,
  enum Token token,
  enum Token fallback
) {
  int32_t prefix[sizeof("NO_DOTSTAR_ANCHOR")];
  size_t length = 0;
  bool underscore = false, colon = false;
  CaptureName name;
  name.length = 0;
  bool condition = token == CONDITION_OPEN;
  if (condition) {
    int32_t c = lexer->lookahead;
    if (c == '<' || c == '\'') return CONDITION_OPEN;
    if (c == '+' || c == '-') {
      advance(lexer);
      if (lexer->eof(lexer)) return fallback;
      c = take_scalar(lexer);
      return c >= 0 && IN_SET(numeric_type, c) ? CONDITION_OPEN : fallback;
    }
  }
  while (!lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    if (c < 0) break;
    if (extends_ascii(c)) {
      if (length == 0 || underscore) break;
    } else if (IN_SET(numeric_type, c)) {
      if (length == 0) return condition ? CONDITION_OPEN : fallback;
    } else if (c != '_' && !IN_SET(alphabetic, c)) {
      colon = c == ':';
      break;
    }
    if (length < sizeof(prefix) / sizeof(*prefix)) prefix[length] = c;
    length++;
    underscore = c == '_';
    if (!condition) lexer->mark_end(lexer);
    if (token == CAPTURE_NAME || (condition && scanner->capture_bytes))
      append_capture_scalar(&name, c);
  }
  if (!length) return fallback;
  if (condition) {
    if (
      keyword_prefix(prefix, length, "R") ||
      keyword_prefix(prefix, length, "DEFINE") ||
      keyword_prefix(prefix, length, "VERSION")
    )
      return CONDITION_OPEN;
    if (has_capture(scanner, &name)) return NAMED_CONDITION_OPEN;
    return scanner->partial ? TOKEN_COUNT : fallback;
  }
  if (token == CALLOUT_NAME) {
    if (colon) return fallback;
    for (
      size_t i = 0; i < sizeof(callout_keywords) / sizeof(*callout_keywords);
      i++
    )
      if (keyword_prefix(prefix, length, callout_keywords[i])) return fallback;
  }
  if (token == CAPTURE_NAME) register_capture(scanner, &name);
  return token;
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

static bool whitespace(int32_t c, bool single_line) {
  return horizontal(c) ||
    c == 0x200e ||
    c == 0x200f ||
    (line_break(c) && !(single_line && newline(c)));
}

#define NO_SCALAR (-2)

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

static bool scan_reference_digits(TSLexer *lexer) {
  while (digit(lexer->lookahead)) advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->lookahead >= 0x80) {
    int32_t c = take_scalar(lexer);
    if (c >= 0 && (IN_SET(numeric_type, c) || extends_ascii(c))) return false;
  }
  return emit(lexer, REFERENCE_DIGITS);
}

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
      bool attached = extends_ascii(take_scalar(lexer));
      if (!attached || (octal && c != '7')) digits++;
      break;
    }
    digits++;
  }
  return digits;
}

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
  if (next < 0) return -1;
  if (extends_ascii(next)) return 0x80;
  text->pending = next;
  return c;
}

static const char property_stops[] = "[]\\}:=";

static bool is_stop(int32_t c, const char *stops) {
  return c > 0 && c < 0x80 && strchr(stops, c);
}

static bool scan_payload(Scanner *scanner, TSLexer *lexer, enum Token token) {
  static const char *const stops[] = {
    [PROPERTY_TEXT] = property_stops,
    [UNICODE_CHARACTER_NAME] = "}",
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
  uint32_t closers = 0;
  for (;;) {
    if (!closers) lexer->mark_end(lexer);
    int32_t c = next_delimiter(&text);
    if (c < 0 || (scanner->single_line_scope && newline(c))) break;
    if (is_stop(c, stops[token])) {
      if (token != BLOCK_TEXT || ++closers >= scanner->block_width) break;
      continue;
    }
    if (
      first &&
      !closers &&
      (extends_ascii(c) || (token == BLOCK_TEXT && c == '{'))
    )
      return false;
    closers = 0;
    if (initial_u && c == '+') return false;
    initial_u = first && token == UNICODE_CHARACTER_NAME && c == 'U';
    first = false;
  }
  if (first) return false;
  if (token == BLOCK_TEXT) scanner->block_width = 0;
  return emit(lexer, token);
}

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
    enum Token marker = valid[CLASS_CHARACTER] || valid[CLASS_CLOSE]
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
  if (first == '{' && valid[BLOCK_QUESTION]) {
    Delimiters text = {lexer, NO_SCALAR, false};
    uint32_t width = 0;
    while (next_delimiter(&text) == '{') ++width;
    if (!width) return false;
    if (
      width > 1 &&
      scanner->capture_bytes + sizeof(width) > sizeof(scanner->captures)
    )
      return false;
    scanner->block_width = width > 1 ? width : 0;
    return emit(lexer, BLOCK_QUESTION);
  }
  if (first == '~') {
    advance(lexer);
    return lexer->lookahead == '|' &&
      valid[ABSENT_QUESTION] &&
      emit(lexer, ABSENT_QUESTION);
  }
  if (first == 'C' || first == 'P') {
    advance(lexer);
    int32_t c = lexer->lookahead;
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
    do {
      if (take_scalar(lexer) < 0) return false;
    } while (!lexer->eof(lexer) && !line_break(lexer->lookahead));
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
      if (valid[CONDITION_OPEN]) {
        lexer->mark_end(lexer);
        token = read_name(scanner, lexer, CONDITION_OPEN, token);
        if (token == TOKEN_COUNT || !valid[token]) return false;
      }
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
      valid[BLOCK_QUESTION] ||
      valid[CALLOUT_QUESTION] ||
      valid[LINE_SCOPE_QUESTION] ||
      valid[PYTHON_QUESTION] ||
      valid[SCOPE_QUESTION] ||
      valid[SETTING_QUESTION])
  )
    return scan_options(scanner, lexer, valid);
  if (
    scanner->verbose &&
    (valid[LITERAL_CHARACTER] ||
      valid[CLASS_CHARACTER] ||
      valid[CLASS_CLOSE]) &&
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
  if (valid[CLASS_CLOSE] && c == ']') {
    advance(lexer);
    return emit(lexer, CLASS_CLOSE);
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
  if (valid[CAPTURE_NAME] || valid[CALLOUT_NAME] || valid[GROUP_NAME]) {
    enum Token token = valid[CAPTURE_NAME] ? CAPTURE_NAME
      : valid[CALLOUT_NAME]                ? CALLOUT_NAME
                                           : GROUP_NAME;
    return read_name(scanner, lexer, token, TOKEN_COUNT) != TOKEN_COUNT &&
      emit(lexer, token);
  }
  if (!valid[LITERAL_CHARACTER]) {
    for (enum Token token = PROPERTY_TEXT; token <= BRACE_TEXT; token++)
      if (valid[token]) return scan_payload(scanner, lexer, token);
    return false;
  }
  if (c == '<' && !scanner->no_reserved_end) {
    advance(lexer);
    if (lexer->lookahead != '{') return scan_cluster(scanner, lexer, valid, c);
    lexer->mark_end(lexer);
    advance(lexer);
    bool brace = false;
    while (!lexer->eof(lexer)) {
      int32_t next = take_scalar(lexer);
      if (brace && next == '>') return false;
      brace = next == '}';
    }
    scanner->no_reserved_end = true;
    return emit(lexer, LITERAL_CHARACTER);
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
    (scanner->pending_mark << 4) |
    (scanner->partial << 5) |
    (scanner->no_reserved_end << 6) |
    ((scanner->block_width != 0) << 7);
  if (!flags && !scanner->capture_bytes) return 0;
  buffer[0] = (char)flags;
  unsigned pos = 1;
  if (scanner->block_width) {
    memcpy(buffer + pos, &scanner->block_width, sizeof(scanner->block_width));
    pos += sizeof(scanner->block_width);
  }
  memcpy(buffer + pos, scanner->captures, scanner->capture_bytes);
  return pos + scanner->capture_bytes;
}

void tree_sitter_swift_regex_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (!scanner) return;
  if (length > TREE_SITTER_SERIALIZATION_BUFFER_SIZE) length = 0;
  unsigned flags = length ? (unsigned char)buffer[0] : 0;
  scanner->partial = (flags & 32) != 0;
  scanner->no_reserved_end = (flags & 64) != 0;
  unsigned pos = 1;
  scanner->block_width = 0;
  if ((flags & 128) && length >= pos + sizeof(scanner->block_width)) {
    memcpy(&scanner->block_width, buffer + pos, sizeof(scanner->block_width));
    pos += sizeof(scanner->block_width);
  }
  scanner->capture_bytes =
    length > pos && !buffer[length - 1] ? length - pos : 0;
  if (scanner->capture_bytes)
    memcpy(scanner->captures, buffer + pos, scanner->capture_bytes);
  scanner->multiline = (flags & 1) != 0;
  scanner->verbose = (flags & 2) != 0;
  scanner->explicit_capture = (flags & 4) != 0;
  scanner->single_line_scope = (flags & 8) != 0;
  scanner->pending_mark = (flags & 16) != 0;
}
