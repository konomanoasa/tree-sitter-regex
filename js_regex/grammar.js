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
      alias($._unicode_pair_start, "u"),
      field("digits", $.hex_lead_surrogate),
      alias($._unicode_pair_separator, "\\u"),
      field("digits", $.hex_trail_surrogate),
    ),
    seq(
      alias($._unicode_lead_start, "u"),
      field("digits", $.hex_lead_surrogate),
    ),
    seq(
      alias($._unicode_trail_start, "u"),
      field("digits", $.hex_trail_surrogate),
    ),
    seq(
      alias($._unicode_non_surrogate_start, "u"),
      field("digits", $.hex_non_surrogate),
    ),
    seq(
      alias($._unicode_code_point_start, "u"),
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

function identifierChar($, character) {
  return choice(
    character,
    $.unicode_surrogate_pair,
    seq(
      "\\",
      alias(
        $._identifier_unicode_escape_sequence,
        $.reg_exp_unicode_escape_sequence,
      ),
    ),
  );
}

export default grammar({
  name: "js_regex",
  extras: () => [],
  conflicts: ($) => [[$.nonempty_class_ranges_no_dash]],
  externals: ($) => [
    $._pattern_start,
    $._decimal_start,
    $._octal_zero,
    $._octal_nonzero,
    $._octal_zero_two,
    $._octal_four_two,
    $._octal_zero_three,
    $._identity_source,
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
        seq("\\", $.atom_escape),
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
        alias(new RustRegex(String.raw`[^$()*+.?\[^{|\\]`), $.source_character),
        alias("\0", $.source_character),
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
      seq($.reg_exp_identifier_start, repeat($.reg_exp_identifier_part)),
    reg_exp_identifier_start: ($) => identifierChar($, $.identifier_start_char),
    reg_exp_identifier_part: ($) => identifierChar($, $.identifier_part_char),
    identifier_start_char: ($) => choice($.unicode_id_start, "$", "_"),
    identifier_part_char: ($) => choice($.unicode_id_continue, "$"),
    unicode_id_start: () => new RustRegex(jsIdentifierStart),
    unicode_id_continue: () => new RustRegex(jsIdentifierContinue),
    unicode_surrogate_pair: () => /[\u{10000}-\u{10ffff}]/u,
    regular_expression_modifiers: ($) => repeat1($.regular_expression_modifier),
    regular_expression_modifier: () => /[ims]/,
    quantifier: ($) =>
      seq($.quantifier_prefix, optional(field("modifier", "?"))),
    quantifier_prefix: ($) =>
      choice(field("operator", choice("*", "+", "?")), bracedQuantifier($)),
    invalid_braced_quantifier: bracedQuantifier,
    decimal_digits: ($) => repeat1($.decimal_digit),
    decimal_digit: () => token(prec(1, /[0-9]/)),
    atom_escape: ($) =>
      choice(
        field("group", $.decimal_escape),
        $.character_class_escape,
        $.character_escape,
        seq(alias($._named_reference_start, "k"), $.group_name),
      ),
    decimal_escape: ($) =>
      seq(
        alias($._decimal_start, $.non_zero_digit),
        optional($.decimal_digits),
      ),
    character_escape: ($) =>
      choice(
        $.control_escape,
        seq(alias($._control_start, "c"), $.ascii_letter),
        alias($._null_zero, "0"),
        $.hex_escape_sequence,
        $.reg_exp_unicode_escape_sequence,
        $.identity_escape,
        $.legacy_octal_escape_sequence,
      ),
    control_escape: () => /[fnrtv]/,
    ascii_letter: () => /[A-Za-z]/,
    hex_escape_sequence: ($) =>
      seq(
        alias($._hex_start, "x"),
        field("digits", seq($.hex_digit, $.hex_digit)),
      ),
    reg_exp_unicode_escape_sequence: ($) =>
      seq(alias($._unicode_fixed_start, "u"), field("digits", $.hex4_digits)),
    _identifier_unicode_escape_sequence: unicodeEscape,
    hex_lead_surrogate: ($) => $.hex4_digits,
    hex_trail_surrogate: ($) => $.hex4_digits,
    hex_non_surrogate: ($) => $.hex4_digits,
    hex4_digits: ($) => seq($.hex_digit, $.hex_digit, $.hex_digit, $.hex_digit),
    code_point: ($) => $.hex_digits,
    hex_digits: ($) => repeat1($.hex_digit),
    hex_digit: () => /[0-9A-Fa-f]/,
    identity_escape: ($) => $.source_character_identity_escape,
    source_character_identity_escape: ($) =>
      alias($._identity_source, $.source_character),
    legacy_octal_escape_sequence: ($) =>
      field(
        "digits",
        choice(
          alias($._octal_zero, "0"),
          $.non_zero_octal_digit,
          seq(alias($._octal_zero_two, $.zero_to_three), $.octal_digit),
          seq(alias($._octal_four_two, $.four_to_seven), $.octal_digit),
          seq(
            alias($._octal_zero_three, $.zero_to_three),
            $.octal_digit,
            $.octal_digit,
          ),
        ),
      ),
    non_zero_octal_digit: ($) => alias($._octal_nonzero, $.octal_digit),
    octal_digit: () => /[0-7]/,
    character_class_escape: () => /[dDsSwW]/,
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
        alias(new RustRegex(String.raw`[^\\\]-]`), $.source_character),
        alias("\0", $.source_character),
        seq("\\", $.class_escape),
        alias($._class_literal_backslash, "\\"),
      ),
    class_escape: ($) =>
      choice(
        "b",
        $.character_class_escape,
        $.character_escape,
        seq(alias($._class_control_start, "c"), $.class_control_letter),
      ),
    class_control_letter: ($) => choice($.decimal_digit, "_"),
  },
});
