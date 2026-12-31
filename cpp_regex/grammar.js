function group($, ...prefix) {
  return seq(
    field("opening", "("),
    ...prefix,
    optional(field("body", $.disjunction)),
    field("closing", ")"),
  );
}

function classRange(start, end) {
  return seq(field("start", start), field("operator", "-"), field("end", end));
}

function compound($, marker, token, role) {
  const opening = marker === "." ? $._collating_opening : $._set_opening;
  return seq(
    field("opening", alias(opening, "[")),
    marker,
    field(role, alias(token, $.class_name)),
    marker,
    field("closing", "]"),
  );
}

export default grammar({
  name: "cpp_regex",
  extras: () => [],
  inline: ($) => [$._single_atom],
  conflicts: ($) => [[$.nonempty_class_ranges_no_dash]],
  externals: ($) => [
    $.identity_escape,
    $._supplementary_character,
    $._set_opening,
    $._collating_opening,
    $._class_name,
    $._collating_name,
    $._equivalence_name,
    $._error_sentinel,
  ],
  rules: {
    pattern: ($) => optional(field("body", $.disjunction)),
    disjunction: ($) =>
      choice(
        $.alternative,
        seq(
          optional($.alternative),
          repeat1(seq("|", optional($.alternative))),
        ),
      ),
    alternative: ($) => repeat1($.term),
    term: ($) =>
      choice(
        $.assertion,
        field("operand", alias($.lookahead, $.atom)),
        seq(
          field("operand", $.atom),
          optional(field("quantifier", $.quantifier)),
        ),
      ),
    assertion: () => choice("^", "$", "\\b", "\\B"),
    lookahead: ($) => group($, "?", choice("=", "!")),
    atom: ($) =>
      choice(
        $.pattern_character,
        ".",
        $.atom_escape,
        $.character_class,
        group($, optional(seq("?", ":"))),
      ),
    decimal_digits: () => /[0-9]+/,
    pattern_character: ($) =>
      choice(
        alias($._ordinary_character, $.source_character),
        alias("-", $.source_character),
        alias("\0", $.source_character),
        alias($._supplementary_character, $.source_character),
      ),
    // Error recovery reads a letter as the first rule that matches it.
    _ordinary_character: () =>
      token(
        choice(
          "\r\n",
          new RustRegex(
            String.raw`[\x01-\u{d7ff}\u{e000}-\u{ffff}&&[^$()*+.?\[\]^{}|\\-]]`,
          ),
        ),
      ),
    quantifier: ($) =>
      seq($.quantifier_prefix, optional(field("modifier", "?"))),
    quantifier_prefix: ($) =>
      choice(
        field("operator", choice("*", "+", "?")),
        seq(
          field("opening", "{"),
          choice(
            field("count", $.decimal_digits),
            seq(
              field("minimum", $.decimal_digits),
              ",",
              optional(field("maximum", $.decimal_digits)),
            ),
          ),
          field("closing", "}"),
        ),
      ),
    atom_escape: ($) =>
      choice($.decimal_escape, $.character_escape, $.character_class_escape),
    decimal_escape: ($) =>
      choice(
        "\\0",
        seq("\\", field("group", alias(/[1-9][0-9]*/, $.decimal_digits))),
      ),
    character_escape: ($) =>
      choice(
        $.control_escape,
        seq("\\c", $.control_letter),
        $.hex_escape_sequence,
        $.unicode_escape_sequence,
        $.identity_escape,
      ),
    control_escape: () => /\\[fnrtv]/,
    control_letter: () => /[a-zA-Z]/,
    hex_escape_sequence: ($) => seq("\\x", field("digits", $.hex_digits)),
    unicode_escape_sequence: ($) => seq("\\u", field("digits", $.hex4_digits)),
    hex_digits: () => /[0-9a-fA-F]{2}/,
    hex4_digits: () => /[0-9a-fA-F]{4}/,
    character_class_escape: () => /\\[dDsSwW]/,
    character_class: ($) =>
      seq(
        field("opening", "["),
        optional("^"),
        optional($.nonempty_class_ranges),
        field("closing", "]"),
      ),
    nonempty_class_ranges: ($) =>
      choice(
        seq(repeat1($._range_or_set), optional($._class_tail)),
        $._class_tail,
      ),
    _range_or_set: ($) =>
      choice(
        classRange($.class_atom, $.class_atom),
        alias($._named_set, $.class_atom),
      ),
    _class_tail: ($) =>
      seq($._single_atom, optional($.nonempty_class_ranges_no_dash)),
    nonempty_class_ranges_no_dash: ($) =>
      seq(
        repeat(
          choice(
            $.class_atom_no_dash,
            alias($._escape_set, $.class_atom_no_dash),
            alias($._collating_atom, $.class_atom),
          ),
        ),
        choice(
          $._single_atom,
          seq(
            choice(
              classRange(
                choice(
                  $.class_atom_no_dash,
                  alias($._collating_atom, $.class_atom),
                ),
                $.class_atom,
              ),
              alias($._named_set, $.class_atom),
            ),
            optional($.nonempty_class_ranges),
          ),
        ),
      ),
    _single_atom: ($) =>
      choice($.class_atom, alias($._escape_set_atom, $.class_atom)),
    _escape_set_atom: ($) => alias($._escape_set, $.class_atom_no_dash),
    _escape_set: ($) => alias($._set_escape, $.class_escape),
    _set_escape: ($) => $.character_class_escape,
    _named_set: ($) => choice($.class_atom_ex_class, $.class_atom_equivalence),
    _collating_atom: ($) => $.class_atom_collating_element,
    class_atom: ($) =>
      choice("-", $.class_atom_no_dash, $.class_atom_collating_element),
    class_atom_no_dash: ($) =>
      choice(
        alias($._ordinary_character, $.source_character),
        alias(/[$()*+.?^{}|]/, $.source_character),
        alias("[", $.source_character),
        alias("\0", $.source_character),
        alias($._supplementary_character, $.source_character),
        $.class_escape,
      ),
    class_escape: ($) =>
      choice(
        "\\b",
        alias($._zero_escape, $.decimal_escape),
        $.character_escape,
      ),
    _zero_escape: () => "\\0",
    class_atom_ex_class: ($) => compound($, ":", $._class_name, "name"),
    class_atom_collating_element: ($) =>
      compound($, ".", $._collating_name, "element"),
    class_atom_equivalence: ($) =>
      compound($, "=", $._equivalence_name, "element"),
  },
});
