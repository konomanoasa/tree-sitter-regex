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

static bool scan_supplementary(TSLexer *lexer, TSSymbol token) {
  int32_t c = lexer->lookahead;
  if (c <= 0xffff && (c < 0xd800 || c > 0xdbff)) return false;
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  lexer->result_symbol = token;
  return true;
}

enum {
  EXTENDED = 1,
  EXTENDED_MORE = 2,
  LAYOUT_MASK = 3,
  NO_CAPTURE = 4,
  BRANCH_RESET = 8,
  SCOPE_BITS = 4,
  MAX_COUNT_BYTES = (32 + 6) / 7,
  MAX_TAG_BYTES = (32 + SCOPE_BITS + 6) / 7,
};

enum { SERIAL_HEADER = 2 * sizeof(uint32_t) + 3 };

enum Newline {
  NEWLINE_LF,
  NEWLINE_CR,
  NEWLINE_CRLF,
  NEWLINE_ANYCRLF,
  NEWLINE_ANY,
  NEWLINE_NUL
};

static const char *const newline_names[] = {
  [NEWLINE_LF] = "LF",
  [NEWLINE_CR] = "CR",
  [NEWLINE_CRLF] = "CRLF",
  [NEWLINE_ANYCRLF] = "ANYCRLF",
  [NEWLINE_ANY] = "ANY",
  [NEWLINE_NUL] = "NUL",
};

typedef struct {
  uint8_t flags;
  uint32_t outer_depth;
  uint32_t base;
  uint32_t maximum;
} Scope;

typedef enum {
  IN_PATTERN,
  IN_CLASS,
  IN_NESTED_CLASS,
  IN_ITEM,
  IN_HEADER,
} Context;

typedef struct {
  uint32_t captures;
  uint32_t plain_depth;
  unsigned scope_bytes;
  uint8_t flags;
  uint8_t newline;
  bool quoted;
  Context context;
  uint8_t scopes[TREE_SITTER_SERIALIZATION_BUFFER_SIZE - SERIAL_HEADER];
} Scanner;

typedef enum {
  NO_SCOPE,
  PLAIN_SCOPE,
  CAPTURE_SCOPE,
  BRANCH_RESET_SCOPE,
  EXTENDED_CLASS_SCOPE,
} ScopeKind;

typedef struct {
  enum Token token;
  ScopeKind scope;
} Opening;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool consume(TSLexer *lexer, int32_t c) {
  if (lexer->lookahead != c) return false;
  advance(lexer);
  return true;
}

static bool is_ascii_digit(int32_t c) {
  return c >= '0' && c <= '9';
}

static bool is_octal_digit(int32_t c) {
  return c >= '0' && c <= '7';
}

static bool is_ascii_letter(int32_t c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

static bool is_horizontal_space(int32_t c) {
  return c == ' ' || c == '\t';
}

static bool is_ascii_space(int32_t c) {
  return c == ' ' || (c >= '\t' && c <= '\r');
}

static bool is_layout_space(int32_t c) {
  return is_ascii_space(c) ||
    c == 0x85 ||
    c == 0x200e ||
    c == 0x200f ||
    c == 0x2028 ||
    c == 0x2029;
}

static bool is_property_ignored(int32_t c) {
  return is_ascii_space(c) || c == '-' || c == '_';
}

static bool is_one_of(const char *characters, int32_t c) {
  return c > 0 && c < 128 && memchr(characters, c, strlen(characters)) != NULL;
}

static bool is_option_letter(int32_t c) {
  return is_one_of("aimnrsxJU", c);
}

static int hexadecimal_digit_value(int32_t c) {
  if (is_ascii_digit(c)) return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

static bool is_scalar_value(uint32_t value) {
  return value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff);
}

static void skip_horizontal_space(TSLexer *lexer) {
  while (is_horizontal_space(lexer->lookahead)) advance(lexer);
}

static bool skip_ascii_digits(TSLexer *lexer) {
  bool found = false;
  while (is_ascii_digit(lexer->lookahead)) {
    found = true;
    advance(lexer);
  }
  return found;
}

static bool emit(TSLexer *lexer, const bool *valid, enum Token token) {
  if (!valid[token]) return false;
  lexer->result_symbol = token;
  return true;
}

// The introducer of a payload that the end of the input cuts short is supplied.
static bool emit_prefix(
  TSLexer *lexer,
  const bool *valid,
  bool complete,
  enum Token token
) {
  return (complete || lexer->eof(lexer)) && emit(lexer, valid, token);
}

static unsigned write_number(uint8_t *out, uint64_t value) {
  unsigned size = 0;
  out[size++] = value & 0x7f;
  while ((value >>= 7) != 0) out[size++] = 0x80 | (value & 0x7f);
  return size;
}

static bool read_number(const uint8_t *data, unsigned *end, uint64_t *value) {
  *value = 0;
  while (*end) {
    uint8_t byte = data[--*end];
    *value = (*value << 7) | (byte & 0x7f);
    if ((*value >> SCOPE_BITS) > UINT32_MAX) return false;
    if (!(byte & 0x80)) return true;
  }
  return false;
}

static bool save_scope(Scanner *scanner, unsigned start, Scope scope) {
  uint8_t entry[2 * MAX_COUNT_BYTES + MAX_TAG_BYTES];
  unsigned length = 0;
  if (scope.flags & BRANCH_RESET) {
    length += write_number(entry, scope.base);
    length += write_number(entry + length, scope.maximum);
  }
  length += write_number(
    entry + length,
    ((uint64_t)scope.outer_depth << SCOPE_BITS) | scope.flags
  );
  if (length > sizeof(scanner->scopes) - start) return false;
  memcpy(scanner->scopes + start, entry, length);
  scanner->scope_bytes = start + length;
  scanner->plain_depth = 0;
  return true;
}

static bool load_scope(const Scanner *scanner, unsigned *end, Scope *scope) {
  uint64_t tag;
  if (!read_number(scanner->scopes, end, &tag)) return false;
  scope->flags = tag & ((1u << SCOPE_BITS) - 1);
  scope->outer_depth = tag >> SCOPE_BITS;
  if (scope->flags & BRANCH_RESET) {
    uint64_t maximum, base;
    if (
      !read_number(scanner->scopes, end, &maximum) ||
      maximum > UINT32_MAX ||
      !read_number(scanner->scopes, end, &base) ||
      base > maximum
    )
      return false;
    scope->maximum = (uint32_t)maximum;
    scope->base = (uint32_t)base;
  }
  return true;
}

static bool set_flags(Scanner *scanner, uint8_t flags) {
  if (scanner->flags == flags) return true;
  if (scanner->plain_depth) {
    Scope scope = {
      .flags = scanner->flags,
      .outer_depth = scanner->plain_depth - 1
    };
    if (!save_scope(scanner, scanner->scope_bytes, scope)) return false;
  }
  scanner->flags = flags;
  return true;
}

static bool push_scope(Scanner *scanner, ScopeKind kind) {
  if (kind == NO_SCOPE) return true;
  if (kind == BRANCH_RESET_SCOPE) {
    Scope scope = {
      .flags = scanner->flags | BRANCH_RESET,
      .outer_depth = scanner->plain_depth,
      .base = scanner->captures,
      .maximum = scanner->captures
    };
    return save_scope(scanner, scanner->scope_bytes, scope);
  }
  if (scanner->plain_depth == UINT32_MAX) return false;
  if (kind == CAPTURE_SCOPE) {
    if (scanner->captures == UINT32_MAX) return false;
    scanner->captures++;
  }
  scanner->plain_depth++;
  if (
    kind == EXTENDED_CLASS_SCOPE &&
    !set_flags(scanner, (scanner->flags & NO_CAPTURE) | EXTENDED_MORE)
  ) {
    scanner->plain_depth--;
    return false;
  }
  return true;
}

static Opening scan_opening(const Scanner *scanner, TSLexer *lexer) {
  if (lexer->lookahead == '*') {
    advance(lexer);
    bool alpha = lexer->lookahead >= 'a' && lexer->lookahead <= 'z';
    return alpha ? (Opening){SCOPE_OPEN, PLAIN_SCOPE}
                 : (Opening){ITEM_OPEN, NO_SCOPE};
  }
  if (lexer->lookahead != '?') {
    return scanner->flags & NO_CAPTURE ? (Opening){NO_CAPTURE_OPEN, PLAIN_SCOPE}
                                       : (Opening){CAPTURE_OPEN, CAPTURE_SCOPE};
  }
  advance(lexer);
  const int32_t c = lexer->lookahead;
  if (c == '|') return (Opening){SCOPE_OPEN, BRANCH_RESET_SCOPE};
  if (c == '[') return (Opening){SCOPE_OPEN, EXTENDED_CLASS_SCOPE};
  if (c == '\'') return (Opening){SCOPE_OPEN, CAPTURE_SCOPE};
  if (c == '<') {
    advance(lexer);
    bool lookbehind = is_one_of("=!*", lexer->lookahead);
    return (Opening){SCOPE_OPEN, lookbehind ? PLAIN_SCOPE : CAPTURE_SCOPE};
  }
  if (c == 'P') {
    advance(lexer);
    return lexer->lookahead == '<' ? (Opening){SCOPE_OPEN, CAPTURE_SCOPE}
                                   : (Opening){ITEM_OPEN, NO_SCOPE};
  }
  if (c == '#') return (Opening){COMMENT_OPEN, NO_SCOPE};
  if (is_ascii_digit(c) || is_one_of("&CR", c))
    return (Opening){ITEM_OPEN, NO_SCOPE};
  if (c == '+' || c == '-') {
    advance(lexer);
    if (is_ascii_digit(lexer->lookahead)) return (Opening){ITEM_OPEN, NO_SCOPE};
    while (is_ascii_letter(lexer->lookahead) || lexer->lookahead == '-')
      advance(lexer);
  } else if (is_ascii_letter(c) || c == '^' || c == ')') {
    while (
      is_ascii_letter(lexer->lookahead) ||
      lexer->lookahead == '-' ||
      lexer->lookahead == '^'
    )
      advance(lexer);
  } else {
    return (Opening){SCOPE_OPEN, PLAIN_SCOPE};
  }
  return lexer->lookahead == ':' ? (Opening){SCOPE_OPEN, PLAIN_SCOPE}
                                 : (Opening){ITEM_OPEN, NO_SCOPE};
}

static bool scan_open(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (valid[CONDITION_OPEN] && !valid[ERROR_SENTINEL]) {
    if (lexer->lookahead == '?') {
      advance(lexer);
      if (lexer->lookahead == 'C') return emit(lexer, valid, ITEM_OPEN);
      if (lexer->lookahead == '#') return emit(lexer, valid, COMMENT_OPEN);
    }
    return emit(lexer, valid, CONDITION_OPEN) &&
      push_scope(scanner, PLAIN_SCOPE);
  }
  Opening opening = scan_opening(scanner, lexer);
  return emit(lexer, valid, opening.token) &&
    push_scope(scanner, opening.scope);
}

static bool pop_scope(Scanner *scanner) {
  if (scanner->plain_depth) {
    scanner->plain_depth--;
    return true;
  }
  Scope scope;
  unsigned end = scanner->scope_bytes;
  if (!load_scope(scanner, &end, &scope)) return false;
  if ((scope.flags & BRANCH_RESET) && scope.maximum > scanner->captures)
    scanner->captures = scope.maximum;
  scanner->flags = scope.flags & (LAYOUT_MASK | NO_CAPTURE);
  scanner->plain_depth = scope.outer_depth;
  scanner->scope_bytes = end;
  return true;
}

static bool scan_close(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  const bool recovering = valid[ERROR_SENTINEL];
  advance(lexer);
  if (recovering ? scanner->context == IN_ITEM : valid[ITEM_CLOSE])
    return emit(lexer, valid, ITEM_CLOSE);
  const bool closed = pop_scope(scanner);
  if (recovering && (!closed || scanner->context == IN_HEADER))
    return emit(lexer, valid, ITEM_CLOSE);
  return closed && emit(lexer, valid, SCOPE_CLOSE);
}

static bool scan_pipe(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  if (!scanner->plain_depth && scanner->scope_bytes) {
    Scope scope;
    unsigned end = scanner->scope_bytes;
    if (!load_scope(scanner, &end, &scope)) return false;
    if (scope.flags & BRANCH_RESET) {
      if (scanner->captures > scope.maximum) {
        scope.maximum = scanner->captures;
        if (!save_scope(scanner, end, scope)) return false;
      }
      scanner->captures = scope.base;
    }
  }
  advance(lexer);
  return emit(lexer, valid, PIPE);
}

static bool scan_flags(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  const bool disable = valid[DISABLE_FLAGS];
  const enum Token token = disable ? DISABLE_FLAGS : ENABLE_FLAGS;
  if (!valid[token] || !is_option_letter(lexer->lookahead)) return false;
  uint8_t flags = scanner->flags;
  unsigned layout = 0;
  do {
    int32_t c = lexer->lookahead;
    advance(lexer);
    if (c == 'a' && is_one_of("DPSWT", lexer->lookahead)) advance(lexer);
    if (c == 'n') {
      if (disable) flags &= ~NO_CAPTURE;
      else flags |= NO_CAPTURE;
    }
    if (c == 'x') {
      if (lexer->lookahead == 'x') {
        advance(lexer);
        layout = EXTENDED_MORE;
      } else if (!layout) {
        layout = EXTENDED;
      }
    }
  } while (is_option_letter(lexer->lookahead));
  if (layout) {
    if (disable) flags &= ~LAYOUT_MASK;
    else flags = (flags & ~LAYOUT_MASK) | layout;
  }
  return set_flags(scanner, flags) && emit(lexer, valid, token);
}

static bool
scan_newline_name(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  char name[sizeof("ANYCRLF") + 1] = {0};
  unsigned length = 0;
  while (is_ascii_letter(lexer->lookahead) && length < sizeof(name) - 1) {
    name[length++] = (char)lexer->lookahead;
    advance(lexer);
  }
  const unsigned count = sizeof(newline_names) / sizeof(newline_names[0]);
  for (unsigned i = 0; i < count; i++) {
    if (strcmp(name, newline_names[i]) == 0) {
      scanner->newline = (uint8_t)i;
      return emit(lexer, valid, NEWLINE_NAME);
    }
  }
  return false;
}

static bool is_newline(const Scanner *scanner, int32_t c) {
  switch (scanner->newline) {
    case NEWLINE_LF:
      return c == '\n';
    case NEWLINE_CR:
    case NEWLINE_CRLF:
      return c == '\r';
    case NEWLINE_ANYCRLF:
      return c == '\r' || c == '\n';
    case NEWLINE_ANY:
      return c == '\r' ||
        c == '\n' ||
        c == '\v' ||
        c == '\f' ||
        c == 0x85 ||
        c == 0x2028 ||
        c == 0x2029;
    case NEWLINE_NUL:
      return c == 0;
  }
  return false;
}

static bool
scan_comment(const Scanner *scanner, TSLexer *lexer, const bool *valid) {
  bool found = false, ended = false;
  while (!ended && !lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    if (c < 0) break;
    bool crlf = c == '\r' && lexer->lookahead == '\n';
    ended = is_newline(scanner, c) &&
      (crlf || c != '\r' || scanner->newline != NEWLINE_CRLF);
    if (ended && crlf && scanner->newline != NEWLINE_CR) advance(lexer);
    lexer->mark_end(lexer);
    found = true;
  }
  return found && emit(lexer, valid, COMMENT_BODY);
}

static bool
scan_callout_text(TSLexer *lexer, const bool *valid, enum Token token) {
  static const char closing[] = "\x60'\"^%#$}";
  const int32_t delimiter = closing[token - BACKTICK_TEXT];
  bool found = false;
  while (!lexer->eof(lexer)) {
    if (lexer->lookahead == delimiter) {
      advance(lexer);
      if (lexer->lookahead != delimiter) break;
    }
    if (take_scalar(lexer) < 0) break;
    lexer->mark_end(lexer);
    found = true;
  }
  return found && emit(lexer, valid, token);
}

static bool scan_parenthesized_text(TSLexer *lexer, const bool *valid) {
  bool found = false;
  while (!lexer->eof(lexer) && lexer->lookahead != ')') {
    if (take_scalar(lexer) < 0) break;
    lexer->mark_end(lexer);
    found = true;
  }
  return found &&
    emit(
      lexer,
      valid,
      valid[COMMENT_CONTENT] ? COMMENT_CONTENT : VERB_ARGUMENT
    );
}

static bool scan_group_name(TSLexer *lexer, const bool *valid) {
  const uint32_t starts = sizeof(name_start) / sizeof(*name_start);
  const uint32_t digits = sizeof(name_digits) / sizeof(*name_digits);
  bool first = true, supplementary = false;
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    if (
      c < 0x80 &&
      c != '_' &&
      !is_ascii_letter(c) &&
      (first || c < '0' || c > '9')
    )
      break;
    c = take_scalar(lexer);
    if (
      !set_contains(name_start, starts, c) &&
      (first || !set_contains(name_digits, digits, c))
    )
      break;
    first = false;
    supplementary |= c > 0xffff;
    lexer->mark_end(lexer);
  }
  return supplementary && emit(lexer, valid, GROUP_NAME);
}

static bool scan_property_ignored(TSLexer *lexer, const bool *valid) {
  do {
    advance(lexer);
  } while (is_property_ignored(lexer->lookahead));
  return lexer->lookahead == '^' && emit(lexer, valid, PROPERTY_IGNORED);
}

static bool
scan_enclosed(TSLexer *lexer, const char *symbols, int32_t closing) {
  do {
    advance(lexer);
  } while (
    is_ascii_letter(lexer->lookahead) ||
    is_ascii_digit(lexer->lookahead) ||
    is_one_of(symbols, lexer->lookahead) ||
    lexer->lookahead > 0x7f
  );
  return lexer->lookahead == closing;
}

static bool scan_property(TSLexer *lexer) {
  if (lexer->lookahead != '{') return is_ascii_letter(lexer->lookahead);
  return scan_enclosed(lexer, " \t\n\v\f\r_-&^:=", '}');
}

static bool scan_reference(TSLexer *lexer, bool numbered) {
  static const char symbols[] = " \t_+-";
  switch (lexer->lookahead) {
    case '{':
      return scan_enclosed(lexer, symbols, '}');
    case '<':
      return scan_enclosed(lexer, symbols, '>');
    case '\'':
      return scan_enclosed(lexer, symbols, '\'');
  }
  if (is_one_of("+-", lexer->lookahead)) advance(lexer);
  return numbered && is_ascii_digit(lexer->lookahead);
}

static bool scan_quantifier(TSLexer *lexer) {
  skip_horizontal_space(lexer);
  bool minimum = skip_ascii_digits(lexer);
  skip_horizontal_space(lexer);
  bool maximum = false;
  if (lexer->lookahead == ',') {
    advance(lexer);
    skip_horizontal_space(lexer);
    maximum = skip_ascii_digits(lexer);
    skip_horizontal_space(lexer);
  }
  return (minimum || maximum) && lexer->lookahead == '}';
}

static bool scan_code_point(TSLexer *lexer, unsigned radix) {
  bool found = false;
  uint32_t value = 0;
  int digit;
  while (
    (digit = hexadecimal_digit_value(lexer->lookahead)) >= 0 &&
    (unsigned)digit < radix
  ) {
    if (value <= 0x10ffff) value = value * radix + (unsigned)digit;
    found = true;
    advance(lexer);
  }
  if (!found || !is_scalar_value(value)) return false;
  skip_horizontal_space(lexer);
  return lexer->lookahead == '}';
}

static bool scan_braced_code_point(TSLexer *lexer, unsigned radix) {
  advance(lexer);
  skip_horizontal_space(lexer);
  return scan_code_point(lexer, radix);
}

static bool scan_named_code_point(TSLexer *lexer) {
  if (!consume(lexer, '+')) return false;
  if (!is_horizontal_space(lexer->lookahead)) return scan_code_point(lexer, 16);
  skip_horizontal_space(lexer);
  return lexer->lookahead == '}';
}

static bool scan_braced_n(TSLexer *lexer, const bool *valid, bool in_class) {
  advance(lexer);
  skip_horizontal_space(lexer);
  if (consume(lexer, 'U'))
    return emit_prefix(
      lexer,
      valid,
      scan_named_code_point(lexer),
      NAMED_UNICODE_PREFIX
    );
  return !in_class &&
    scan_quantifier(lexer) &&
    emit(lexer, valid, CHARACTER_CLASS_ESCAPE);
}

static bool scan_backreference_number(const Scanner *scanner, TSLexer *lexer) {
  uint64_t value = 0;
  while (is_ascii_digit(lexer->lookahead)) {
    if (value <= UINT32_MAX)
      value = value * 10 + (unsigned)(lexer->lookahead - '0');
    advance(lexer);
  }
  return value < 10 || value <= scanner->captures;
}

static bool scan_digit_escape(
  const Scanner *scanner,
  TSLexer *lexer,
  const bool *valid,
  bool in_class
) {
  const int32_t first = lexer->lookahead;
  if (
    !in_class &&
    first != '0' &&
    (first > '7' || scan_backreference_number(scanner, lexer))
  )
    return emit(lexer, valid, DECIMAL_PREFIX);
  if (is_octal_digit(first)) return emit(lexer, valid, OCTAL_PREFIX);
  advance(lexer);
  lexer->mark_end(lexer);
  return emit(lexer, valid, LITERAL_ESCAPE);
}

static bool scan_escape(
  Scanner *scanner,
  TSLexer *lexer,
  const bool *valid,
  bool in_class
) {
  advance(lexer);
  lexer->mark_end(lexer);
  if (lexer->eof(lexer)) return false;
  const int32_t c = lexer->lookahead;
  if (is_ascii_digit(c))
    return scan_digit_escape(scanner, lexer, valid, in_class);
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  if (c == 'Q' || c == 'E') {
    const enum Token token = c == 'Q' ? QUOTE_START : QUOTE_END;
    if (!valid[token]) return false;
    if (
      c == 'Q' &&
      in_class &&
      !valid[CLASS_CHARACTER] &&
      !(consume(lexer, '\\') && lexer->lookahead == 'E') &&
      !lexer->eof(lexer)
    )
      return false;
    scanner->quoted = c == 'Q';
    return emit(lexer, valid, token);
  }
  if (c == 'c') {
    const bool printable = lexer->lookahead >= ' ' && lexer->lookahead <= '~';
    return emit_prefix(lexer, valid, printable, CONTROL_PREFIX);
  }
  if (c == 'g' || c == 'k') {
    if (in_class) return emit(lexer, valid, LITERAL_ESCAPE);
    const enum Token token = c == 'g' ? G_PREFIX : K_PREFIX;
    return emit_prefix(lexer, valid, scan_reference(lexer, c == 'g'), token);
  }
  if (c == 'p' || c == 'P')
    return emit_prefix(lexer, valid, scan_property(lexer), PROPERTY_PREFIX);
  if (c == 'x') {
    if (lexer->lookahead != '{') return emit(lexer, valid, HEX_SHORT_PREFIX);
    const bool complete = scan_braced_code_point(lexer, 16);
    return emit_prefix(lexer, valid, complete, HEX_BRACE_PREFIX);
  }
  if (c == 'o') {
    const bool complete =
      lexer->lookahead == '{' && scan_braced_code_point(lexer, 8);
    return emit_prefix(lexer, valid, complete, OCTAL_BRACE_PREFIX);
  }
  if (c == 'N' && lexer->lookahead == '{')
    return scan_braced_n(lexer, valid, in_class);
  if (is_one_of("aefnrt", c)) return emit(lexer, valid, CONTROL_ESCAPE);
  if (c == 'b')
    return emit(
      lexer,
      valid,
      in_class ? BACKSPACE_ESCAPE : WORD_BOUNDARY_ESCAPE
    );
  if (is_one_of("dDhHsSvVwW", c))
    return emit(lexer, valid, CHARACTER_CLASS_ESCAPE);
  if (!in_class) {
    if (c == 'B') return emit(lexer, valid, WORD_BOUNDARY_ESCAPE);
    if (is_one_of("CNRX", c)) return emit(lexer, valid, CHARACTER_CLASS_ESCAPE);
    if (is_one_of("AGZz", c)) return emit(lexer, valid, ANCHOR_ESCAPE);
    if (c == 'K') return emit(lexer, valid, MATCH_RESET);
  }
  return !is_ascii_letter(c) && emit(lexer, valid, LITERAL_ESCAPE);
}

static bool scan_quoted(
  Scanner *scanner,
  TSLexer *lexer,
  const bool *valid,
  bool in_class
) {
  if (!valid[QUOTE_END]) return false;
  const enum Token literal = in_class ? CLASS_CHARACTER : LITERAL_CHARACTER;
  if (lexer->lookahead != '\\')
    return take_scalar(lexer) >= 0 && emit(lexer, valid, literal);
  advance(lexer);
  lexer->mark_end(lexer);
  if (!consume(lexer, 'E')) return emit(lexer, valid, literal);
  lexer->mark_end(lexer);
  scanner->quoted = false;
  return emit(lexer, valid, QUOTE_END);
}

static bool scan_class_name(TSLexer *lexer, const bool *valid) {
  if (valid[CLASS_NEGATION] && consume(lexer, '^'))
    return emit(lexer, valid, CLASS_NEGATION);
  bool found = false;
  while (!lexer->eof(lexer)) {
    lexer->mark_end(lexer);
    int32_t c = take_scalar(lexer);
    if (c < 0 || (c == ':' && lexer->lookahead == ']'))
      return found && emit(lexer, valid, CLASS_NAME);
    found = true;
  }
  return false;
}

static bool scan_posix_close(TSLexer *lexer) {
  const int32_t marker = lexer->lookahead;
  if (!is_one_of(":.=", marker)) return false;
  advance(lexer);
  while (!lexer->eof(lexer) && lexer->lookahead != ']') {
    int32_t previous = lexer->lookahead;
    advance(lexer);
    if (
      previous == '\\' && (lexer->lookahead == ']' || lexer->lookahead == '\\')
    )
      advance(lexer);
    else if (previous == '[' && lexer->lookahead == marker) return false;
    else if (previous == marker && lexer->lookahead == ']') return true;
  }
  return false;
}

static bool
scan_class_token(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  const int32_t c = lexer->lookahead;
  if (
    (scanner->flags & LAYOUT_MASK) == EXTENDED_MORE &&
    is_horizontal_space(c) &&
    valid[CLASS_WHITESPACE]
  ) {
    do {
      advance(lexer);
    } while (is_horizontal_space(lexer->lookahead));
    return emit(lexer, valid, CLASS_WHITESPACE);
  }
  if (c == '^' && valid[CLASS_NEGATION] && !valid[ERROR_SENTINEL]) {
    advance(lexer);
    return emit(lexer, valid, CLASS_NEGATION);
  }
  if (c == ']' || c == '-') {
    advance(lexer);
    if (valid[FIRST_CLASS_CHARACTER] && !valid[ERROR_SENTINEL])
      return emit(lexer, valid, FIRST_CLASS_CHARACTER);
    return emit(lexer, valid, c == '-' ? CLASS_HYPHEN : CLASS_CLOSE);
  }
  if (take_scalar(lexer) < 0) return false;
  lexer->mark_end(lexer);
  return emit(
    lexer,
    valid,
    c == '[' && scan_posix_close(lexer) ? POSIX_OPEN : CLASS_CHARACTER
  );
}

static bool
scan_pattern_token(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  const int32_t c = lexer->lookahead;
  if (scanner->flags & LAYOUT_MASK) {
    if (is_layout_space(c) && valid[VERBOSE_WHITESPACE]) {
      do {
        advance(lexer);
      } while (is_layout_space(lexer->lookahead));
      lexer->mark_end(lexer);
      if (lexer->lookahead > 0x7f) advance(lexer);
      return emit(lexer, valid, VERBOSE_WHITESPACE);
    }
    if (c == '#') {
      advance(lexer);
      lexer->mark_end(lexer);
      return emit(
        lexer,
        valid,
        lexer->eof(lexer) ? EMPTY_COMMENT : COMMENT_MARKER
      );
    }
  }
  if (
    c == '(' &&
    (valid[SCOPE_OPEN] ||
      valid[CAPTURE_OPEN] ||
      valid[NO_CAPTURE_OPEN] ||
      valid[ITEM_OPEN] ||
      valid[COMMENT_OPEN] ||
      valid[CONDITION_OPEN])
  )
    return scan_open(scanner, lexer, valid);
  if (c == '|' && valid[PIPE]) return scan_pipe(scanner, lexer, valid);
  if (is_one_of(".^$()[|*+?", c) || !valid[LITERAL_CHARACTER]) return false;
  if (c == '{') {
    advance(lexer);
    lexer->mark_end(lexer);
    return !scan_quantifier(lexer) && emit(lexer, valid, LITERAL_CHARACTER);
  }
  return take_scalar(lexer) >= 0 && emit(lexer, valid, LITERAL_CHARACTER);
}

static bool
scan_token(Scanner *scanner, TSLexer *lexer, const bool *valid, bool in_class) {
  if (lexer->eof(lexer)) return false;
  const bool recovering = valid[ERROR_SENTINEL];
  if (scanner->quoted) return scan_quoted(scanner, lexer, valid, in_class);
  if (
    lexer->lookahead == ')' &&
    (valid[SCOPE_CLOSE] || valid[ITEM_CLOSE]) &&
    !(recovering && in_class)
  )
    return scan_close(scanner, lexer, valid);
  if (recovering) {
    if (scanner->context == IN_ITEM || scanner->context == IN_HEADER)
      return scan_supplementary(lexer, LITERAL_CHARACTER);
    if (lexer->lookahead == '\\')
      return scan_escape(scanner, lexer, valid, in_class);
    if (in_class) return scan_class_token(scanner, lexer, valid);
    if (lexer->lookahead == '[') {
      advance(lexer);
      return emit(lexer, valid, CLASS_OPEN);
    }
    return scan_pattern_token(scanner, lexer, valid);
  }
  if (lexer->lookahead == '[' && valid[CLASS_OPEN]) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (valid[WORD_BOUNDARY_OPEN] && consume(lexer, '[')) {
      bool boundary = consume(lexer, ':') &&
        (consume(lexer, '<') || consume(lexer, '>')) &&
        consume(lexer, ':') &&
        consume(lexer, ']') &&
        consume(lexer, ']');
      return emit(lexer, valid, boundary ? WORD_BOUNDARY_OPEN : CLASS_OPEN);
    }
    return emit(
      lexer,
      valid,
      scan_posix_close(lexer) ? POSIX_OPEN : CLASS_OPEN
    );
  }
  for (enum Token token = BACKTICK_TEXT; token <= BRACE_TEXT; token++) {
    if (valid[token]) return scan_callout_text(lexer, valid, token);
  }
  if (valid[COMMENT_BODY]) return scan_comment(scanner, lexer, valid);
  if (valid[COMMENT_CONTENT] || valid[VERB_ARGUMENT])
    return scan_parenthesized_text(lexer, valid);
  if (valid[GROUP_NAME]) return scan_group_name(lexer, valid);
  if (valid[CLASS_NAME]) return scan_class_name(lexer, valid);
  const int32_t c = lexer->lookahead;
  if (valid[PROPERTY_IGNORED] && is_property_ignored(c))
    return scan_property_ignored(lexer, valid);
  if (valid[NEWLINE_NAME] && is_ascii_letter(c))
    return scan_newline_name(scanner, lexer, valid);
  if (c == '^' && valid[RESET_FLAGS]) {
    advance(lexer);
    return set_flags(scanner, 0) && emit(lexer, valid, RESET_FLAGS);
  }
  if ((valid[ENABLE_FLAGS] || valid[DISABLE_FLAGS]) && is_ascii_letter(c))
    return scan_flags(scanner, lexer, valid);
  if (c == '?' && (valid[PYTHON_QUESTION] || valid[CALLOUT_QUESTION])) {
    advance(lexer);
    if (consume(lexer, 'C')) return emit(lexer, valid, CALLOUT_QUESTION);
    return consume(lexer, 'P') && emit(lexer, valid, PYTHON_QUESTION);
  }
  if (c == '\\') return scan_escape(scanner, lexer, valid, in_class);
  return in_class ? scan_class_token(scanner, lexer, valid)
                  : scan_pattern_token(scanner, lexer, valid);
}

static bool scan(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  const bool recovering = valid[ERROR_SENTINEL];
  if (
    !recovering &&
    valid[PATTERN_CONTEXT] &&
    scanner->context != IN_PATTERN &&
    !lexer->eof(lexer)
  ) {
    scanner->context = IN_PATTERN;
    return emit(lexer, valid, PATTERN_CONTEXT);
  }
  const bool in_class = recovering
    ? scanner->context == IN_CLASS || scanner->context == IN_NESTED_CLASS
    : valid[CLASS_CHARACTER] ||
      valid[FIRST_CLASS_CHARACTER] ||
      valid[CLASS_HYPHEN] ||
      valid[CLASS_CLOSE] ||
      valid[CLASS_WHITESPACE];
  if (!scan_token(scanner, lexer, valid, in_class)) return false;
  switch (lexer->result_symbol) {
    case CLASS_OPEN:
      scanner->context = in_class ? IN_NESTED_CLASS : IN_CLASS;
      break;
    case CLASS_CLOSE:
      scanner->context =
        scanner->context == IN_NESTED_CLASS ? IN_HEADER : IN_PATTERN;
      break;
    case SCOPE_OPEN:
    case CONDITION_OPEN:
      scanner->context = IN_HEADER;
      break;
    case ITEM_OPEN:
    case COMMENT_OPEN:
    case COMMENT_MARKER:
      scanner->context = IN_ITEM;
      break;
    case ITEM_CLOSE:
      if (!in_class) scanner->context = IN_PATTERN;
      break;
    case SCOPE_CLOSE:
    case COMMENT_BODY:
      scanner->context = IN_PATTERN;
      break;
    default:
      if (!recovering && valid[LITERAL_CHARACTER])
        scanner->context = IN_PATTERN;
      break;
  }
  return true;
}

static void reset(Scanner *scanner) {
  scanner->captures = 0;
  scanner->plain_depth = 0;
  scanner->scope_bytes = 0;
  scanner->flags = 0;
  scanner->newline = NEWLINE_LF;
  scanner->quoted = false;
  scanner->context = IN_PATTERN;
}

void *tree_sitter_pcre2_external_scanner_create(void) {
  Scanner *scanner = ts_calloc(1, sizeof(Scanner));
  if (scanner) reset(scanner);
  return scanner;
}

void tree_sitter_pcre2_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

bool tree_sitter_pcre2_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  return payload && scan(payload, lexer, valid);
}

unsigned
tree_sitter_pcre2_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *scanner = payload;
  if (!scanner) return 0;
  memcpy(buffer, &scanner->captures, sizeof(uint32_t));
  memcpy(buffer + sizeof(uint32_t), &scanner->plain_depth, sizeof(uint32_t));
  buffer[SERIAL_HEADER - 3] = (char)scanner->flags;
  buffer[SERIAL_HEADER - 2] = (char)scanner->newline;
  buffer[SERIAL_HEADER - 1] = (char)(scanner->quoted | scanner->context << 1);
  memcpy(buffer + SERIAL_HEADER, scanner->scopes, scanner->scope_bytes);
  return SERIAL_HEADER + scanner->scope_bytes;
}

void tree_sitter_pcre2_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *scanner = payload;
  if (!scanner) return;
  if (
    length < SERIAL_HEADER || length > TREE_SITTER_SERIALIZATION_BUFFER_SIZE
  ) {
    reset(scanner);
    return;
  }
  memcpy(&scanner->captures, buffer, sizeof(uint32_t));
  memcpy(&scanner->plain_depth, buffer + sizeof(uint32_t), sizeof(uint32_t));
  scanner->flags = (uint8_t)buffer[SERIAL_HEADER - 3];
  scanner->newline = (uint8_t)buffer[SERIAL_HEADER - 2];
  scanner->quoted = buffer[SERIAL_HEADER - 1] & 1;
  scanner->context = (Context)(buffer[SERIAL_HEADER - 1] >> 1);
  scanner->scope_bytes = length - SERIAL_HEADER;
  memcpy(scanner->scopes, buffer + SERIAL_HEADER, scanner->scope_bytes);
}
