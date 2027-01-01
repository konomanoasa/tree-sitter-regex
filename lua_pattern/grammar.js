function range($, start) {
  return seq(
    field("start", start),
    field("operator", alias($._range_operator, "-")),
    field("end", $._set_atom),
  );
}

export default grammar({
  name: "lua_pattern",
  extras: () => [],
  externals: ($) => [
    $.end_anchor,
    $._range_operator,
    $._source_character,
    $._escaped_character,
  ],
  rules: {
    pattern: ($) =>
      seq(optional($.start_anchor), repeat($._element), optional($.end_anchor)),
    start_anchor: () => token(prec(1, /\^/)),
    _element: ($) => choice($.pattern_item, $.capture, $.position_capture),
    capture: ($) =>
      seq(
        field("opening", "("),
        field("body", alias($._subpattern, $.pattern)),
        field("closing", ")"),
      ),
    _subpattern: ($) => repeat1($._element),
    position_capture: () => seq(field("opening", "("), field("closing", ")")),
    pattern_item: ($) =>
      choice(
        seq(
          field("operand", $.character_class),
          optional(field("quantifier", choice("*", "+", "-", "?"))),
        ),
        $.backreference,
        $.balanced_match,
        $.frontier_pattern,
      ),
    backreference: ($) => seq("%", field("group", $.capture_index)),
    capture_index: () => /[1-9]/,
    balanced_match: ($) =>
      seq(
        "%b",
        field("opening", $._balance_character),
        field("closing", $._balance_character),
      ),
    _balance_character: ($) =>
      choice(
        $.balance_character,
        alias($._source_character, $.balance_character),
      ),
    balance_character: () => new RustRegex(String.raw`[\x01-\x7f]`),
    frontier_pattern: ($) => seq("%f", field("set", $.character_set)),
    character_class: ($) =>
      choice(
        $.literal_character,
        $.wildcard,
        $.predefined_class,
        $.literal_escape,
        $.character_set,
      ),
    literal_character: ($) =>
      choice(
        new RustRegex(String.raw`[\x01-\x7f&&[^%.()\x5b]]`),
        $._source_character,
      ),
    wildcard: () => ".",
    predefined_class: () => token(prec(1, /%[acdglpsuwxzACDGLPSUWXZ]/)),
    literal_escape: ($) =>
      choice(
        new RustRegex(String.raw`%[\x01-\x7f&&[^0-9bf]]`),
        $._escaped_character,
      ),
    character_set: ($) =>
      seq(
        field("opening", "["),
        optional("^"),
        choice(
          $._set_element,
          alias("]", $.set_character),
          alias($.initial_range, $.set_range),
        ),
        repeat($._set_element),
        field("closing", "]"),
      ),
    _set_element: ($) => choice($._set_atom, $.set_range),
    _set_atom: ($) =>
      choice(
        $.set_character,
        $.predefined_class,
        alias($._set_escape, $.literal_escape),
      ),
    _set_escape: ($) =>
      choice(new RustRegex(String.raw`%[\x01-\x7f]`), $._escaped_character),
    set_character: ($) =>
      choice(
        new RustRegex(String.raw`[\x01-\x7f&&[^%\x5d]]`),
        $._source_character,
      ),
    set_range: ($) => range($, $.set_character),
    initial_range: ($) => range($, alias("]", $.set_character)),
  },
});
