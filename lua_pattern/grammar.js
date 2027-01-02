function aliases(tokens, kind) {
  return tokens.map((token) => alias(token, kind));
}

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
    $._error_sentinel,
  ],
  rules: {
    pattern: ($) =>
      prec(
        1,
        seq(
          optional(alias("^", $.start_anchor)),
          repeat($._element),
          optional($.end_anchor),
        ),
      ),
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
        prec.right(
          seq(
            field("operand", $.character_class),
            optional(field("quantifier", choice("*", "+", "-", "?"))),
          ),
        ),
        $.backreference,
        $.balanced_match,
        $.frontier_pattern,
      ),
    backreference: ($) => seq("%", field("group", $.capture_index)),
    balanced_match: ($) =>
      seq(
        "%b",
        field("opening", $._balance_character),
        field("closing", $._balance_character),
      ),
    _balance_character: ($) =>
      choice(
        ...aliases(
          [$.literal_character, $._source_character, ..."$%()*+-.?[]"],
          $.balance_character,
        ),
      ),
    frontier_pattern: ($) => seq("%f", field("set", $.character_set)),
    character_class: ($) =>
      choice(
        $.literal_character,
        ...aliases([$._source_character, ..."$*+-?]^"], $.literal_character),
        alias(".", $.wildcard),
        $.predefined_class,
        $.literal_escape,
        alias($._escaped_character, $.literal_escape),
        $.character_set,
      ),
    literal_character: () =>
      new RustRegex(String.raw`[\x01-\x7f&&[^$%()*+\-.?\x5b\x5d]]`),
    capture_index: () => /[1-9]/,
    predefined_class: () => token(prec(1, /%[acdglpsuwxzACDGLPSUWXZ]/)),
    literal_escape: () => new RustRegex(String.raw`%[\x01-\x7f&&[^0-9bf]]`),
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
        $._set_character,
        $.predefined_class,
        $.literal_escape,
        alias(
          choice($._escaped_character, $._digit_escape, "%b", "%f"),
          $.literal_escape,
        ),
      ),
    _digit_escape: () => /%[0-9]/,
    _set_character: ($) =>
      choice(
        ...aliases(
          [$.literal_character, $._source_character, ..."$()*+-.?["],
          $.set_character,
        ),
      ),
    set_range: ($) => range($, $._set_character),
    initial_range: ($) => range($, alias("]", $.set_character)),
  },
});
