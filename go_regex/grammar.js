function body($) {
  return optional(field("body", $.alternation));
}

function group($, ...prefix) {
  return seq(field("opening", "("), ...prefix, body($), field("closing", ")"));
}

function classRange($, start) {
  return seq(
    field("start", start),
    field("operator", alias($._range_operator, "-")),
    field("end", $._endpoint),
  );
}

export default grammar({
  name: "go_regex",
  externals: ($) => [
    $._source_character,
    $._property_negation,
    $.property_name,
    $._flag_open,
    $._python_question,
    $._literal_brace,
    $.quote_start,
    $.quote_end,
    $._quoted_character,
    $.literal_escape,
    $.class_character,
    $._ascii_open,
    $._range_operator,
    $._error_sentinel,
  ],
  extras: ($) => [$.ignored_cr],
  rules: {
    pattern: ($) => body($),
    ignored_cr: () => /\r+/,
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(optional($.concatenation), repeat1($._alternative)),
      ),
    _alternative: ($) => seq("|", optional($.concatenation)),
    concatenation: ($) =>
      repeat1(choice($._term, $.flag_setting, $.quote_start, $.quote_end)),
    _term: ($) =>
      prec.right(
        seq(
          choice($._atom, $.repetition),
          repeat($._marker),
          optional($.quote_start),
        ),
      ),
    _marker: ($) =>
      choice($.flag_setting, $.quote_end, seq($.quote_start, $.quote_end)),
    repetition: ($) =>
      seq(
        choice(
          seq(field("operand", $._atom), repeat($._marker)),
          seq(field("operand", $.repetition), repeat1($._marker)),
        ),
        field("quantifier", $.quantifier),
      ),
    quantifier: ($) =>
      seq(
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
        optional(field("modifier", "?")),
      ),
    _atom: ($) =>
      choice(
        $.literal_character,
        alias($._source_character, $.literal_character),
        alias($._quoted_character, $.literal_character),
        alias($._literal_brace, $.literal_character),
        $.wildcard,
        $.anchor,
        $.word_boundary,
        $._escape,
        $.perl_class,
        $.unicode_class,
        $.character_class,
        $.capturing_group,
        $.non_capturing_group,
        $.named_capturing_group,
        $.scoped_flags_group,
      ),
    // Error recovery reads a digit as the first rule that matches it.
    literal_character: () =>
      new RustRegex(String.raw`[\x01-\x7f&&[^\r.^$\\()\x5b*+?|{]]`),
    decimal_digits: () => /[0-9](\r*[0-9])*/,
    wildcard: () => ".",
    anchor: () => /[\^$]|\\\r*[Az]/,
    word_boundary: () => /\\\r*[bB]/,
    capturing_group: ($) => group($),
    non_capturing_group: ($) => group($, "?", ":"),
    named_capturing_group: ($) =>
      group(
        $,
        choice("?", alias($._python_question, "?P")),
        "<",
        field("name", $.group_name),
        ">",
      ),
    group_name: () => /[a-zA-Z0-9_](\r*[a-zA-Z0-9_])*/,
    flag_setting: ($) =>
      seq(
        field("opening", alias($._flag_open, "(")),
        "?",
        optional($._flags),
        field("closing", ")"),
      ),
    scoped_flags_group: ($) => group($, "?", $._flags, ":"),
    _flags: ($) =>
      choice(
        field("enable", $.flag_set),
        seq(
          optional(field("enable", $.flag_set)),
          "-",
          field("disable", $.flag_set),
        ),
      ),
    flag_set: () => /[imsU](\r*[imsU])*/,
    _escape: ($) =>
      choice($.literal_escape, $.control_escape, $.octal_escape, $.hex_escape),
    control_escape: () => /\\\r*[afnrtv]/,
    octal_escape: ($) => seq("\\", field("digits", $.octal_digits)),
    octal_digits: () => /0|[0-7]\r*[0-7](\r*[0-7])?/,
    hex_escape: ($) =>
      seq(
        alias(/\\\r*x/, "\\x"),
        choice(
          field("digits", alias(/[0-9a-fA-F]\r*[0-9a-fA-F]/, $.hex_digits)),
          seq(
            field("opening", "{"),
            field("digits", $.hex_digits),
            field("closing", "}"),
          ),
        ),
      ),
    hex_digits: () =>
      /(0\r*)*([0-9a-fA-F](\r*[0-9a-fA-F]){0,4}|1\r*0(\r*[0-9a-fA-F]){4})/,
    perl_class: () => /\\\r*[dDsSwW]/,
    unicode_class: ($) =>
      seq(
        choice(alias(/\\\r*p/, "\\p"), alias(/\\\r*P/, "\\P")),
        choice(
          field("name", alias(/[A-Za-z]/, $.property_name)),
          seq(
            field("opening", "{"),
            optional(alias($._property_negation, "^")),
            field("name", $.property_name),
            field("closing", "}"),
          ),
        ),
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
    _member: ($) =>
      choice(
        $._endpoint,
        $.class_range,
        $.perl_class,
        $.unicode_class,
        $.ascii_class,
      ),
    _endpoint: ($) =>
      choice(
        $.class_character,
        alias($.literal_character, $.class_character),
        alias($._source_character, $.class_character),
        $._escape,
      ),
    class_character: () => /[.^$()\x5b*+?|{]/,
    class_range: ($) => classRange($, $._endpoint),
    initial_range: ($) => classRange($, alias("]", $.class_character)),
    ascii_class: ($) =>
      seq(
        field("opening", alias($._ascii_open, "[")),
        ":",
        optional("^"),
        field("name", $.class_name),
        ":",
        field("closing", "]"),
      ),
    class_name: () => /[A-Za-z](\r*[A-Za-z0-9])*/,
  },
});
