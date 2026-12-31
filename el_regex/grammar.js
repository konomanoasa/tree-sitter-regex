function body($) {
  return optional(field("body", $.alternation));
}

function group($, opening, ...header) {
  return seq(
    field("opening", opening),
    ...header,
    body($),
    field("closing", "\\)"),
  );
}

function repeated($, operand) {
  return prec.left(
    seq(field("operand", operand), field("quantifier", $.quantifier)),
  );
}

function classRange($, start) {
  return seq(
    field("start", start),
    field("operator", alias($._range_operator, "-")),
    field("end", $._class_character),
  );
}

export default grammar({
  name: "el_regex",
  extras: () => [],
  externals: ($) => [
    $._source_character,
    $._escaped_character,
    $._branch_anchor,
    $._end_anchor,
    $._special_group_open,
    $._literal_interval_open,
    $._class_open,
    $._class_literal_open,
    $._range_operator,
    $._error_sentinel,
  ],
  rules: {
    pattern: ($) => body($),
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(
          optional($.concatenation),
          repeat1(seq("\\|", optional($.concatenation))),
        ),
      ),
    concatenation: ($) =>
      choice(seq($._branch_start, repeat($._term)), repeat1($._term)),
    _branch_start: ($) =>
      choice(
        $._leading_operator_term,
        seq(
          alias($._branch_anchor, $.anchor),
          optional($._leading_operator_term),
        ),
      ),
    _term: ($) =>
      choice(
        $._atom,
        $.repetition,
        seq(alias("\\`", $.anchor), optional($._leading_operator_term)),
      ),
    _leading_operand: ($) =>
      choice(
        alias(choice("*", "+", "?"), $.literal_character),
        alias($._literal_interval_open, $.literal_escape),
      ),
    _leading_operator_term: ($) =>
      choice($._leading_operand, alias($._leading_repetition, $.repetition)),
    _leading_repetition: ($) => repeated($, $._leading_operator_term),
    repetition: ($) => repeated($, choice($._atom, $.repetition)),
    quantifier: ($) =>
      choice(
        prec.right(
          seq(
            field("operator", choice("*", "+", "?")),
            repeat(
              choice(
                field("operator", choice("*", "+")),
                field("modifier", "?"),
              ),
            ),
          ),
        ),
        seq(
          field("opening", "\\{"),
          choice(
            optional(field("count", $.decimal_digits)),
            seq(
              optional(field("minimum", $.decimal_digits)),
              ",",
              optional(field("maximum", $.decimal_digits)),
            ),
          ),
          field("closing", "\\}"),
        ),
      ),
    decimal_digits: () => /[0-9]+/,
    _atom: ($) =>
      choice(
        $.literal_character,
        alias($._source_character, $.literal_character),
        $.literal_escape,
        alias($._escaped_character, $.literal_escape),
        $.wildcard,
        $.anchor,
        alias($._end_anchor, $.anchor),
        $.word_boundary,
        $.symbol_boundary,
        $.word_class,
        $.syntax_class,
        $.category_class,
        $.backreference,
        $.capturing_group,
        $.non_capturing_group,
        $.numbered_capturing_group,
        $.character_class,
      ),
    literal_character: () =>
      new RustRegex(String.raw`[\x01-\x7f&&[^.\\\x5b*+?]]`),
    literal_escape: () =>
      new RustRegex(String.raw`\\[\x01-\x7f&&[^()|{1-9wWsScCbB<>_='\x60]]`),
    wildcard: () => ".",
    anchor: () => /\\['=]/,
    word_boundary: () => /\\[bB<>]/,
    symbol_boundary: () => /\\_[<>]/,
    word_class: () => /\\[wW]/,
    syntax_class: ($) => seq(choice("\\s", "\\S"), field("code", $._code)),
    category_class: ($) => seq(choice("\\c", "\\C"), field("code", $._code)),
    _code: ($) =>
      choice($.class_code, alias($._source_character, $.class_code)),
    class_code: () => new RustRegex(String.raw`[\x01-\x7f]`),
    backreference: ($) =>
      seq("\\", field("group", alias(/[1-9]/, $.decimal_digits))),
    capturing_group: ($) => group($, "\\("),
    non_capturing_group: ($) =>
      group($, alias($._special_group_open, "\\("), "?", ":"),
    numbered_capturing_group: ($) =>
      group(
        $,
        alias($._special_group_open, "\\("),
        "?",
        field("number", alias(/[1-9][0-9]*/, $.decimal_digits)),
        ":",
      ),
    character_class: ($) =>
      seq(
        field("opening", "["),
        optional("^"),
        choice(
          $._member,
          alias("]", $.class_character),
          alias($.initial_range, $.class_range),
        ),
        repeat($._member),
        field("closing", "]"),
      ),
    _class_character: ($) =>
      choice(
        $.class_character,
        alias($._source_character, $.class_character),
        alias($._class_literal_open, $.class_character),
      ),
    class_character: () => new RustRegex(String.raw`[\x01-\x7f&&[^\x5d]]`),
    _member: ($) => choice($._class_character, $.class_range, $.named_class),
    class_range: ($) => classRange($, $._class_character),
    initial_range: ($) => classRange($, alias("]", $.class_character)),
    named_class: ($) =>
      seq(
        field("opening", alias($._class_open, "[")),
        ":",
        field("name", $.class_name),
        ":",
        field("closing", "]"),
      ),
    class_name: () => /[a-z]+/,
  },
});
