import {
  jsIdentifierContinue,
  jsIdentifierStart,
} from "../unicode/characters.js";

function alternation(member) {
  return choice(
    member,
    seq(optional(member), repeat1(seq("|", optional(member)))),
  );
}

function classRange(start, end) {
  return seq(field("start", start), field("operator", "-"), field("end", end));
}

function bracedQuantifier($) {
  return seq(
    field("opening", alias($._quantifier_open, "{")),
    choice(
      field("count", $.decimal_digits),
      seq(
        field("minimum", $.decimal_digits),
        ",",
        optional(field("maximum", $.decimal_digits)),
      ),
    ),
    field("closing", "}"),
  );
}

function unicodeEscape($) {
  return choice(
    seq(
      alias($._unicode_pair_start, "\\u"),
      field("digits", $.hex_lead_surrogate),
      alias($._unicode_pair_separator, "\\u"),
      field("digits", $.hex_trail_surrogate),
    ),
    seq(
      alias($._unicode_lead_start, "\\u"),
      field("digits", $.hex_lead_surrogate),
    ),
    seq(
      alias($._unicode_trail_start, "\\u"),
      field("digits", $.hex_trail_surrogate),
    ),
    seq(
      alias($._unicode_non_surrogate_start, "\\u"),
      field("digits", $.hex_non_surrogate),
    ),
    seq(
      alias($._unicode_code_point_start, "\\u"),
      field("opening", "{"),
      field("digits", $.code_point),
      field("closing", "}"),
    ),
  );
}

function lookaround($, operators) {
  return seq(
    field("opening", "("),
    "?",
    operators,
    optional(field("body", $.disjunction)),
    field("closing", ")"),
  );
}

export default grammar({
  name: "js_regex",
  extras: () => [],
  conflicts: ($) => [[$.nonempty_class_ranges_no_dash]],
  externals: ($) => [
    $._pattern_start,
    $._decimal_start,
    $._octal_start,
    $._identity_source,
    $._supplementary_character,
    $._null_zero,
    $._hex_start,
    $._unicode_fixed_start,
    $._unicode_pair_start,
    $._unicode_lead_start,
    $._unicode_trail_start,
    $._unicode_non_surrogate_start,
    $._unicode_code_point_start,
    $._control_start,
    $._class_control_start,
    $._named_reference_start,
    $._literal_backslash,
    $._class_literal_backslash,
    $._literal_open_brace,
    $._quantifier_open,
    $._unicode_pair_separator,
    $._error_sentinel,
  ],
  rules: {
    pattern: ($) =>
      seq($._pattern_start, optional(field("body", $.disjunction))),
    disjunction: ($) => alternation($.alternative),
    alternative: ($) => repeat1($.term),
    term: ($) =>
      choice(
        $.assertion,
        prec.right(
          seq(
            field("operand", $.extended_atom),
            optional(field("quantifier", $.quantifier)),
          ),
        ),
        prec(
          1,
          seq(
            field("operand", $.quantifiable_assertion),
            field("quantifier", $.quantifier),
          ),
        ),
      ),
    assertion: ($) =>
      choice(
        "^",
        "$",
        "\\b",
        "\\B",
        $.quantifiable_assertion,
        lookaround($, choice("<=", "<!")),
      ),
    quantifiable_assertion: ($) => lookaround($, choice("=", "!")),
    extended_atom: ($) =>
      choice(
        $.extended_pattern_character,
        ".",
        $.atom_escape,
        $.character_class,
        seq(
          field("opening", "("),
          optional($.group_specifier),
          optional(field("body", $.disjunction)),
          field("closing", ")"),
        ),
        seq(
          field("opening", "("),
          "?",
          optional(field("enable", $.regular_expression_modifiers)),
          optional(
            seq(
              "-",
              optional(field("disable", $.regular_expression_modifiers)),
            ),
          ),
          ":",
          optional(field("body", $.disjunction)),
          field("closing", ")"),
        ),
        alias($._literal_backslash, "\\"),
        $.invalid_braced_quantifier,
      ),
    extended_pattern_character: ($) =>
      choice(
        alias(
          new RustRegex(
            String.raw`[\x01-\u{d7ff}\u{e000}-\u{ffff}&&[^$()*+.?\[^{|\\]]`,
          ),
          $.source_character,
        ),
        alias("\0", $.source_character),
        alias($._supplementary_character, $.source_character),
        alias($._literal_open_brace, $.source_character),
      ),
    group_specifier: ($) => seq("?", $.group_name),
    group_name: ($) =>
      seq(
        field("opening", "<"),
        field("name", $.reg_exp_identifier_name),
        field("closing", ">"),
      ),
    reg_exp_identifier_name: ($) =>
      choice(
        $.identifier_text,
        seq(
          optional($.identifier_text),
          repeat1(
            seq(
              alias(
                $._identifier_unicode_escape_sequence,
                $.reg_exp_unicode_escape_sequence,
              ),
              optional(alias($._identifier_part_text, $.identifier_text)),
            ),
          ),
        ),
      ),
    identifier_text: ($) =>
      seq(
        choice($._identifier_start, $._supplementary_character),
        optional($._identifier_part_text),
      ),
    _identifier_start: () =>
      token(choice(new RustRegex(jsIdentifierStart), "$", "_")),
    _identifier_part_text: ($) =>
      repeat1(
        choice(
          token(repeat1(choice(new RustRegex(jsIdentifierContinue), "$"))),
          $._supplementary_character,
        ),
      ),
    regular_expression_modifiers: () => /[ims]+/,
    quantifier: ($) =>
      seq($.quantifier_prefix, optional(field("modifier", "?"))),
    quantifier_prefix: ($) =>
      choice(field("operator", choice("*", "+", "?")), bracedQuantifier($)),
    invalid_braced_quantifier: bracedQuantifier,
    decimal_digits: () => /[0-9]+/,
    atom_escape: ($) =>
      choice(
        $.decimal_escape,
        $.character_class_escape,
        $.character_escape,
        seq(alias($._named_reference_start, "\\k"), $.group_name),
      ),
    decimal_escape: ($) =>
      seq(alias($._decimal_start, "\\"), field("group", $.decimal_digits)),
    character_escape: ($) =>
      choice(
        $.control_escape,
        seq(alias($._control_start, "\\c"), $.ascii_letter),
        alias($._null_zero, "\\0"),
        $.hex_escape_sequence,
        $.reg_exp_unicode_escape_sequence,
        $.identity_escape,
        $.legacy_octal_escape_sequence,
      ),
    control_escape: () => /\\[fnrtv]/,
    ascii_letter: () => /[A-Za-z]/,
    hex_escape_sequence: ($) =>
      seq(
        alias($._hex_start, "\\x"),
        field("digits", alias(/[0-9A-Fa-f]{2}/, $.hex_digits)),
      ),
    reg_exp_unicode_escape_sequence: ($) =>
      seq(alias($._unicode_fixed_start, "\\u"), field("digits", $.hex4_digits)),
    _identifier_unicode_escape_sequence: unicodeEscape,
    hex_lead_surrogate: ($) => $.hex4_digits,
    hex_trail_surrogate: ($) => $.hex4_digits,
    hex_non_surrogate: ($) => $.hex4_digits,
    hex4_digits: () => /[0-9A-Fa-f]{4}/,
    code_point: ($) => $.hex_digits,
    hex_digits: () => /[0-9A-Fa-f]+/,
    identity_escape: ($) => $.source_character_identity_escape,
    source_character_identity_escape: ($) =>
      choice($._identity_source, /\\[89]/),
    legacy_octal_escape_sequence: ($) =>
      seq(alias($._octal_start, "\\"), field("digits", $.octal_digits)),
    octal_digits: () => /[0-3][0-7]{0,2}|[4-7][0-7]?/,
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
        seq(repeat1($._class_range), optional($._class_tail)),
        $._class_tail,
      ),
    _class_range: ($) => classRange($.class_atom, $.class_atom),
    _class_tail: ($) =>
      seq($.class_atom, optional($.nonempty_class_ranges_no_dash)),
    nonempty_class_ranges_no_dash: ($) =>
      seq(
        repeat($.class_atom_no_dash),
        choice(
          $.class_atom,
          seq(
            classRange($.class_atom_no_dash, $.class_atom),
            optional($.nonempty_class_ranges),
          ),
        ),
      ),
    class_atom: ($) => choice("-", $.class_atom_no_dash),
    class_atom_no_dash: ($) =>
      choice(
        alias(
          new RustRegex(String.raw`[\x01-\u{d7ff}\u{e000}-\u{ffff}&&[^\\\]-]]`),
          $.source_character,
        ),
        alias("\0", $.source_character),
        alias($._supplementary_character, $.source_character),
        $.class_escape,
        alias($._class_literal_backslash, "\\"),
      ),
    class_escape: ($) =>
      choice(
        "\\b",
        $.character_class_escape,
        $.character_escape,
        seq(alias($._class_control_start, "\\c"), $.class_control_letter),
      ),
    class_control_letter: () => /[0-9_]/,
  },
});
