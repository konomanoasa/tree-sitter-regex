function body($) {
  return optional(field("body", $.alternation));
}

function range($, start) {
  return seq(
    field("start", start),
    repeat1(
      seq(
        field("operator", alias($._range_operator, "-")),
        field("end", $._class_character),
      ),
    ),
  );
}

export default grammar({
  name: "cmake_regex",
  extras: () => [],
  externals: ($) => [
    $._source_character,
    $.literal_escape,
    $._range_operator,
    $._error_sentinel,
  ],
  rules: {
    pattern: ($) => body($),
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(optional($.concatenation), repeat1($._alternative)),
      ),
    _alternative: ($) => seq("|", optional($.concatenation)),
    concatenation: ($) => repeat1(choice($._atom, $.repetition)),
    repetition: ($) =>
      seq(
        field("operand", $._atom),
        field("quantifier", choice("*", "+", "?")),
      ),
    _atom: ($) =>
      choice(
        $.literal_character,
        alias($._source_character, $.literal_character),
        $.literal_escape,
        alias("]", $.literal_character),
        alias(choice("^", "$"), $.anchor),
        $.wildcard,
        $.capturing_group,
        $.character_class,
      ),
    literal_character: () =>
      new RustRegex(String.raw`[\x01-\x7f&&[^$()*+.?\x5b-\x5e|]]`),
    wildcard: () => ".",
    capturing_group: ($) =>
      seq(field("opening", "("), body($), field("closing", ")")),
    character_class: ($) =>
      seq(
        field("opening", "["),
        optional("^"),
        choice(
          $._class_item,
          alias("]", $.class_character),
          alias($.initial_range, $.class_range),
        ),
        repeat($._class_item),
        field("closing", "]"),
      ),
    _class_item: ($) => choice($._class_character, $.class_range),
    _class_character: ($) =>
      choice(
        $.class_character,
        alias($.literal_character, $.class_character),
        alias($._source_character, $.class_character),
      ),
    class_character: () => /[$()*+.?\x5b\\^|]/,
    class_range: ($) => range($, $._class_character),
    initial_range: ($) => range($, alias("]", $.class_character)),
  },
});
