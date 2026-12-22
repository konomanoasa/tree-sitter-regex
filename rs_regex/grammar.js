import { rustGroupName, rustWhiteSpace } from "../unicode/characters.js";
import { characterClass } from "../unicode/ranges.js";

function body($) {
  return optional(field("body", $.alternation));
}

function groupRules(mode) {
  const open = ($) => field("opening", alias($[`_open_${mode}`], "("));
  const close = ($) =>
    field("closing", choice(alias($[`_restore_${mode}`], ")"), ")"));
  return {
    [`_capturing_group_${mode}`]: ($) => seq(open($), body($), close($)),
    [`_non_capturing_group_${mode}`]: ($) =>
      seq(open($), alias($._group_question, "?"), ":", body($), close($)),
    [`_named_capturing_group_${mode}`]: ($) =>
      seq(
        open($),
        choice(alias($._group_question, "?"), alias($._python_question, "?P")),
        "<",
        field("name", $.group_name),
        alias($._name_close, ">"),
        body($),
        close($),
      ),
    [`_scoped_flags_group_${mode}`]: ($) =>
      seq(open($), $._flags, ":", body($), close($)),
  };
}

function group($, name) {
  return choice(
    ...["normal", "verbose"].map((mode) =>
      alias($[`_${name}_${mode}`], $[name]),
    ),
  );
}

function binaryClass($, operator) {
  return prec.left(
    seq(
      optional(field("left", $._set)),
      operator,
      optional(field("right", $.class_union)),
    ),
  );
}

function classMembers($) {
  return choice($._after_single, $._after_other);
}

function classRange($, start) {
  return seq(
    field("start", start),
    field("operator", "-"),
    field(
      "end",
      choice(
        $._endpoint,
        ...["[", "]", "-"].map((c) => alias(c, $.class_character)),
      ),
    ),
  );
}

const fixedHexDigits = Object.fromEntries(
  Array.from({ length: 8 }, (_, index) => {
    const width = index + 1;
    return [
      `_hex${width}`,
      ($) =>
        choice(
          ...Array.from({ length: width }, (_, i) => {
            const size = i + 1;
            const digits = alias(
              new RegExp(`[0-9a-fA-F]{${size}}`),
              $.hex_digits,
            );
            return size === width
              ? digits
              : seq(digits, $[`_hex${width - size}`]);
          }),
        ),
    ];
  }),
);

function hexEscape($, prefix, marker, width) {
  return seq(
    alias(prefix, marker),
    choice(
      field("digits", $[`_hex${width}`]),
      seq(
        field("opening", "{"),
        field("digits", repeat1($.hex_digits)),
        field("closing", "}"),
      ),
    ),
  );
}

function propertyName($, ...texts) {
  return repeat1(
    choice(
      ...[...texts, "#", $._source_character].map((text) =>
        alias(text, $.property_text),
      ),
      $.property_whitespace,
    ),
  );
}

function propertyPair($, opening, name, separator) {
  return seq(
    field("opening", alias(opening, "{")),
    optional(field("name", alias(name, $.property_name))),
    separator,
    optional(field("value", $.property_name)),
    field("closing", "}"),
  );
}

export default grammar({
  name: "rs_regex",
  externals: ($) => [
    $._open_normal,
    $._open_verbose,
    $._restore_normal,
    $._restore_verbose,
    $._group_question,
    $._python_question,
    $.group_name,
    $._name_close,
    $._flag_question,
    $._class_open,
    $._ascii_open,
    $._initial_character,
    $._literal_hyphen,
    $._boundary_start,
    $._source_character,
    $.literal_escape,
    $._property_plain,
    $._property_equal,
    $._property_colon,
    $._property_unequal,
    $._property_bang,
    $._plain_text,
    $._equal_text,
    $._colon_text,
    $._unequal_text,
    $._whitespace,
    $._hex_byte,
    $._hex_short,
    $._hex_long,
    $._star_before_question,
    $._plus_before_question,
    $._question_before_question,
    $.verbose_whitespace,
    $._comment_marker,
    $._empty_comment,
    $._comment_body,
    $._recovery_backslash,
  ],
  extras: ($) => [$.verbose_whitespace, $.verbose_comment],
  rules: {
    pattern: ($) => body($),
    verbose_comment: ($) =>
      choice(
        alias($._empty_comment, "#"),
        seq(
          alias($._comment_marker, "#"),
          alias($._comment_body, $.comment_text),
        ),
      ),
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(optional($.concatenation), repeat1($._alternative)),
      ),
    _alternative: ($) => seq("|", optional($.concatenation)),
    concatenation: ($) => $._terms,
    _terms: ($) => seq(optional($._terms), choice($._operand, $.flag_setting)),
    _operand: ($) => choice($._atom, $.repetition),
    repetition: ($) =>
      prec.left(
        seq(field("operand", $._operand), field("quantifier", $.quantifier)),
      ),
    quantifier: ($) =>
      choice(
        field("operator", choice("*", "+", "?")),
        seq(
          field(
            "operator",
            choice(
              alias($._star_before_question, "*"),
              alias($._plus_before_question, "+"),
              alias($._question_before_question, "?"),
            ),
          ),
          field("modifier", "?"),
        ),
        prec.right(
          seq(
            $._counted,
            optional(
              field(
                "modifier",
                choice("?", alias($._question_before_question, "?")),
              ),
            ),
          ),
        ),
      ),
    _counted: ($) => {
      const paddedNumber = (role) =>
        seq(field(role, $.decimal_number), optional($.interval_whitespace));
      return seq(
        field("opening", "{"),
        optional($.interval_whitespace),
        choice(
          paddedNumber("count"),
          seq(
            paddedNumber("minimum"),
            ",",
            optional(
              seq(optional($.interval_whitespace), paddedNumber("maximum")),
            ),
          ),
        ),
        field("closing", "}"),
      );
    },
    decimal_number: ($) => repeat1($.decimal_digits),
    decimal_digits: () => /[0-9]+/,
    interval_whitespace: ($) => $._whitespace,
    _whitespace: () => new RegExp(`${characterClass(rustWhiteSpace)}+`, "u"),
    _atom: ($) =>
      choice(
        $.literal_character,
        alias($._source_character, $.literal_character),
        $.wildcard,
        $.anchor,
        $.word_boundary,
        $.character_class,
        $._escape,
        $.perl_class,
        $.unicode_class,
        group($, "capturing_group"),
        group($, "non_capturing_group"),
        group($, "named_capturing_group"),
        group($, "scoped_flags_group"),
      ),
    literal_character: () =>
      new RustRegex(String.raw`\r\n|[\x01-\x7f&&[^.^$\\()\x5b*+?|{]]`),
    wildcard: () => ".",
    anchor: () => token(choice("^", "$", "\\A", "\\z")),
    word_boundary: ($) =>
      choice(
        "\\b",
        "\\B",
        "\\<",
        "\\>",
        seq(
          alias($._boundary_start, "\\b"),
          field("opening", "{"),
          field("kind", $.word_boundary_kind),
          field("closing", "}"),
        ),
      ),
    word_boundary_kind: ($) => repeat1($.boundary_text),
    boundary_text: () => /[a-z-]+/,
    ...groupRules("normal"),
    ...groupRules("verbose"),
    group_name: () => rustGroupName,
    flag_setting: ($) =>
      seq(
        field(
          "opening",
          choice(alias($._open_normal, "("), alias($._open_verbose, "(")),
        ),
        $._flags,
        field("closing", ")"),
      ),
    _flags: ($) =>
      seq(
        alias($._flag_question, "?"),
        choice(
          field("enable", $.flag_set),
          seq(
            optional(field("enable", $.flag_set)),
            "-",
            field("disable", $.flag_set),
          ),
        ),
      ),
    flag_set: () => /[a-zA-Z]+/,
    _escape: ($) => choice($.literal_escape, $.control_escape, $.hex_escape),
    control_escape: () => /\\[afnrtv]/,
    hex_escape: ($) =>
      choice(
        hexEscape($, $._hex_byte, "\\x", 2),
        hexEscape($, $._hex_short, "\\u", 4),
        hexEscape($, $._hex_long, "\\U", 8),
      ),
    ...fixedHexDigits,
    hex_digits: () => /[0-9a-fA-F]+/,
    perl_class: () => /\\[dDsSwW]/,
    unicode_class: ($) =>
      seq(
        choice("\\p", "\\P"),
        choice(
          field(
            "name",
            alias(
              choice(
                new RustRegex(String.raw`\r\n|[\x01-\x7f&&[^\\{]]`),
                $._source_character,
              ),
              $.property_text,
            ),
          ),
          seq(
            field("opening", alias($._property_plain, "{")),
            optional(field("name", $.property_name)),
            field("closing", "}"),
          ),
          propertyPair($, $._property_equal, $._equal_name, "="),
          propertyPair($, $._property_colon, $._colon_name, ":"),
          propertyPair(
            $,
            $._property_unequal,
            $._unequal_name,
            choice("!=", seq(alias($._property_bang, "!"), "=")),
          ),
        ),
      ),
    property_name: ($) => propertyName($, $._plain_text),
    _equal_name: ($) => propertyName($, $._equal_text),
    _colon_name: ($) => propertyName($, $._colon_text),
    _unequal_name: ($) => propertyName($, $._unequal_text, "!"),
    property_whitespace: ($) => $._whitespace,
    character_class: ($) =>
      seq(
        field("opening", alias($._class_open, "[")),
        optional("^"),
        $._set,
        field("closing", "]"),
      ),
    _set: ($) =>
      choice(
        $.class_union,
        $.class_intersection,
        $.class_difference,
        $.class_symmetric_difference,
      ),
    class_intersection: ($) => binaryClass($, "&&"),
    class_difference: ($) => binaryClass($, "--"),
    class_symmetric_difference: ($) => binaryClass($, "~~"),
    class_union: classMembers,
    _after_single: ($) =>
      seq(
        optional(classMembers($)),
        choice($._endpoint, $.perl_class, $.unicode_class),
      ),
    _after_other: ($) =>
      choice(
        seq(
          optional(classMembers($)),
          choice(
            $.class_range,
            $.character_class,
            $.ascii_class,
            alias($._initial_character, $.class_character),
          ),
        ),
        seq(
          optional($._after_other),
          choice(
            alias("-", $.class_character),
            alias($._hyphen_range, $.class_range),
          ),
        ),
      ),
    class_range: ($) => classRange($, $._endpoint),
    _hyphen_range: ($) => prec(1, classRange($, alias("-", $.class_character))),
    _endpoint: ($) =>
      choice(
        $.class_character,
        alias($._source_character, $.class_character),
        alias($._literal_hyphen, $.class_character),
        $._escape,
      ),
    class_character: () =>
      new RustRegex(String.raw`\r\n|[\x01-\x7f&&[^\\\x5b\x5d-]]`),
    ascii_class: ($) =>
      seq(
        field("opening", alias($._ascii_open, "[")),
        ":",
        optional("^"),
        field("name", $.class_name),
        ":",
        field("closing", "]"),
      ),
    class_name: () => /[a-z]+/,
  },
});
