import { swiftGroupName } from "../unicode/characters.js";

function body($) {
  return optional(field("body", $.alternation));
}

const spaces = /[ \t-\r\u0085\u2028\u2029]+/;

const options = [
  "CRLF",
  "CR",
  "ANYCRLF",
  "ANY",
  "LF",
  "NUL",
  "BSR_ANYCRLF",
  "BSR_UNICODE",
  "NOTEMPTY_ATSTART",
  "NOTEMPTY",
  "NO_AUTO_POSSESS",
  "NO_DOTSTAR_ANCHOR",
  "NO_JIT",
  "NO_START_OPT",
  "UTF",
  "UCP",
];
const limits = ["LIMIT_DEPTH", "LIMIT_HEAP", "LIMIT_MATCH"];

const modes = ["normal", "verbose", "explicit", "explicit_verbose"];

const groupKinds = [
  ["atomic_group", ">", "atomic"],
  ["positive_lookahead_assertion", "=", "pla", "positive_lookahead"],
  ["negative_lookahead_assertion", "!", "nla", "negative_lookahead"],
  ["positive_lookbehind_assertion", "<=", "plb", "positive_lookbehind"],
  ["negative_lookbehind_assertion", "<!", "nlb", "negative_lookbehind"],
  [
    "non_atomic_lookahead_assertion",
    "*",
    "napla",
    "non_atomic_positive_lookahead",
  ],
  [
    "non_atomic_lookbehind_assertion",
    "<*",
    "naplb",
    "non_atomic_positive_lookbehind",
  ],
];

function delimited(open, content, close) {
  return seq(field("opening", open), content, field("closing", close));
}

function binaryClass($, operator) {
  return prec.left(
    seq(
      field("left", $._set),
      field("operator", operator),
      field("right", $.class_union),
    ),
  );
}

function groupRules(mode) {
  const rule = (name) => `_${name}_${mode}`;
  const open = ($) => field("opening", alias($[`_open_${mode}`], "("));
  const close = ($) => field("closing", alias($[`_restore_${mode}`], ")"));
  const group = ($, ...prefix) => seq(open($), ...prefix, body($), close($));
  return {
    [rule("plain")]: ($) => group($),
    [rule("non_capturing_group")]: ($) => group($, "?", ":"),
    [rule("scoped_flags_group")]: ($) =>
      group($, alias($._scope_question, "?"), $._flags, ":"),
    [rule("named_capturing_group")]: ($) =>
      group(
        $,
        choice(
          seq(choice("?", "?P"), "<", $._capture_name, ">"),
          seq("?", "'", $._capture_name, "'"),
        ),
      ),
    [rule("branch_reset_group")]: ($) => group($, "?", "|"),
    [rule("script_run_group")]: ($) => group($, "*", $.script_run_kind, ":"),
    [rule("absent_function")]: ($) => group($, "?", "~"),
    [rule("conditional_group")]: ($) =>
      seq(
        open($),
        "?",
        field("condition", choice($.reference_condition, $._assertion)),
        optional(field("consequence", $.concatenation)),
        optional(seq("|", optional(field("alternative", $.concatenation)))),
        close($),
      ),
    ...Object.fromEntries(
      groupKinds.map(([name, symbol, ...words]) => [
        rule(name),
        ($) =>
          group(
            $,
            choice(
              seq("?", field("operator", symbol)),
              seq(
                "*",
                alias(
                  words.length === 1 ? words[0] : choice(...words),
                  $.group_kind,
                ),
                ":",
              ),
            ),
          ),
      ]),
    ),
  };
}

function group($, name) {
  return choice(
    ...modes.map((mode) => {
      const type =
        name === "plain"
          ? mode.startsWith("explicit")
            ? "non_capturing_group"
            : "capturing_group"
          : name;
      return alias($[`_${name}_${mode}`], $[type]);
    }),
  );
}

export default grammar({
  name: "swift_regex",
  word: ($) => $.group_name,
  reserved: {
    global: () => [],
    callout: () => [...options, ...limits],
  },
  externals: ($) => [
    $.multiline_start,
    $.verbose_whitespace,
    $.verbose_comment,
    $.literal_character,
    $._open_normal,
    $._open_verbose,
    $._open_explicit,
    $._open_explicit_verbose,
    $._restore_normal,
    $._restore_verbose,
    $._restore_explicit,
    $._restore_explicit_verbose,
    $._scope_question,
    $._setting_question,
    $._quoted_character,
    $.quote_end,
    $._quote_eof,
    $._count_open,
    $._bare_hex,
    $._non_newline,
    $._byte_class,
    $._class_open,
    $._negated_open,
    $._posix_open,
    $.class_character,
    $._range_operator,
    $._trailing_hyphen,
    $._error_sentinel,
  ],
  inline: ($) => [$._open],
  extras: ($) => [$.verbose_whitespace, $.verbose_comment],
  rules: {
    pattern: ($) =>
      seq(optional($.multiline_start), repeat($.global_option), body($)),
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(optional($.concatenation), repeat1($._alternative)),
      ),
    _alternative: ($) => seq("|", optional($.concatenation)),
    concatenation: ($) => $._terms,
    _terms: ($) =>
      seq(
        optional($._terms),
        choice(
          $._atom,
          $.repetition,
          $.anchor,
          $.word_boundary,
          $._assertion,
          $.flag_setting,
          $.backtracking_directive,
          $.callout,
          $.comment_group,
          $.quoted_sequence,
        ),
      ),
    repetition: ($) =>
      seq(field("operand", $._atom), field("quantifier", $.quantifier)),
    quantifier: ($) =>
      seq(
        choice(
          field("operator", choice("*", "+", "?")),
          seq(
            field("opening", alias($._count_open, "{")),
            optional($.count_whitespace),
            choice(
              field("count", $.decimal_digits),
              seq(
                field("minimum", $.decimal_digits),
                optional($.count_whitespace),
                ",",
                optional(
                  seq(
                    optional($.count_whitespace),
                    field("maximum", $.decimal_digits),
                  ),
                ),
              ),
              seq(
                ",",
                optional($.count_whitespace),
                field("maximum", $.decimal_digits),
              ),
            ),
            optional($.count_whitespace),
            field("closing", "}"),
          ),
        ),
        optional(field("modifier", choice("+", "?"))),
      ),
    decimal_digits: () => /[0-9]+/,
    count_whitespace: () => spaces,
    _atom: ($) =>
      choice(
        $.literal_character,
        $.wildcard,
        $._escape,
        $.perl_class,
        $.builtin_class,
        $.unicode_class,
        $.posix_class,
        $.character_class,
        $.numeric_backreference,
        $.backreference,
        $.subpattern_call,
        group($, "plain"),
        group($, "named_capturing_group"),
        group($, "branch_reset_group"),
        group($, "script_run_group"),
        group($, "atomic_group"),
        group($, "absent_function"),
        group($, "conditional_group"),
        group($, "non_capturing_group"),
        group($, "scoped_flags_group"),
      ),
    character_class: ($) =>
      seq(
        choice(
          field("opening", alias($._class_open, "[")),
          seq(field("opening", alias($._negated_open, "[")), "^"),
        ),
        field("body", $._set),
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
    class_union: ($) =>
      repeat1(
        choice(
          $._endpoint,
          $.class_range,
          seq(
            choice(
              $.perl_class,
              $.unicode_class,
              $.posix_class,
              $.character_class,
            ),
            optional(alias($._trailing_hyphen, $.class_character)),
          ),
        ),
      ),
    _endpoint: ($) =>
      choice(
        $.class_character,
        alias("\\b", $.control_escape),
        $._escape,
        alias($._class_quote, $.quoted_sequence),
      ),
    class_range: ($) =>
      seq(
        field("start", $._endpoint),
        field("operator", alias($._range_operator, "-")),
        field("end", $._endpoint),
      ),
    _class_quote: ($) =>
      seq(
        $.quote_start,
        repeat1(alias($._quoted_character, $.class_character)),
        $.quote_end,
      ),
    posix_class: ($) =>
      seq(
        field("opening", alias($._posix_open, "[")),
        ":",
        optional("^"),
        field("name", $.class_name),
        ":",
        field("closing", "]"),
      ),
    class_name: () => /[^:\]^][^:\]]*/,
    wildcard: () => ".",
    anchor: () => /[\^$]|\\[AGzZ]/,
    word_boundary: () => /\\[bByY]/,
    _escape: ($) =>
      choice(
        $.literal_escape,
        $.control_escape,
        $.control_sequence,
        $.octal_escape,
        $.hex_escape,
        $.unicode_escape,
        $.named_unicode_escape,
      ),
    literal_escape: () => /\\[\t\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/,
    control_escape: () => /\\[aefnrt]/,
    control_sequence: ($) =>
      seq(
        choice("\\c", "\\C-", "\\M-"),
        optional(choice("\\c", "\\C-", "\\M-")),
        $.control_character,
      ),
    control_character: () => /[ -~]/,
    octal_escape: ($) =>
      choice(
        seq("\\", field("digits", alias(/0[0-7]{0,3}/, $.octal_digits))),
        seq(
          "\\o",
          field("opening", "{"),
          field("digits", $.octal_digits),
          field("closing", "}"),
        ),
      ),
    octal_digits: () => /[0-7]+/,
    hex_escape: ($) =>
      choice(
        alias($._bare_hex, "\\x"),
        seq("\\x", field("digits", alias(/[0-9a-fA-F]{1,2}/, $.hex_digits))),
        seq(
          "\\x",
          field("opening", "{"),
          field("digits", $.hex_digits),
          field("closing", "}"),
        ),
      ),
    hex_digits: () => /[0-9a-fA-F]+/,
    unicode_escape: ($) =>
      choice(
        seq("\\u", field("digits", alias(/[0-9a-fA-F]{4}/, $.hex_digits))),
        seq("\\U", field("digits", alias(/[0-9a-fA-F]{8}/, $.hex_digits))),
        seq(
          "\\u",
          field("opening", "{"),
          optional($.escape_whitespace),
          field("digits", $.hex_digits),
          repeat(seq($.escape_whitespace, field("digits", $.hex_digits))),
          optional($.escape_whitespace),
          field("closing", "}"),
        ),
      ),
    escape_whitespace: () => spaces,
    named_unicode_escape: ($) =>
      seq(
        "\\N",
        field("opening", "{"),
        optional(
          choice(
            seq(token(prec(1, "U+")), field("digits", $.hex_digits)),
            field("name", $.character_name),
          ),
        ),
        field("closing", "}"),
      ),
    character_name: () => /[^}]+/,
    perl_class: () => /\\[dDhHsSvVwW]/,
    builtin_class: ($) => choice(/\\[ORX]/, $._byte_class, $._non_newline),
    unicode_class: ($) =>
      seq(
        choice("\\p", "\\P"),
        field("opening", "{"),
        $._property,
        field("closing", "}"),
      ),
    _property: ($) =>
      seq(
        field("name", $.property_name),
        optional(seq("=", field("value", $.property_name))),
      ),
    property_name: () => /[^}:=]+/,
    ...Object.assign({}, ...modes.map(groupRules)),
    _open: ($) =>
      choice(...modes.map((mode) => alias($[`_open_${mode}`], "("))),
    _assertion: ($) =>
      choice(...groupKinds.slice(1).map(([name]) => group($, name))),
    script_run_kind: () =>
      choice("sr", "script_run", "asr", "atomic_script_run"),
    group_name: () => new RustRegex(swiftGroupName),
    _capture_name: ($) =>
      choice(
        field("name", $.group_name),
        seq(
          optional(field("name", $.group_name)),
          "-",
          field("subtract", $.group_name),
        ),
      ),
    _reference: ($) => choice(field("name", $.group_name), $._number),
    _number: ($) =>
      seq(optional(choice("-", "+")), field("group", $.group_number)),
    group_number: () => /[0-9]+/,
    recursion_level: ($) => seq(choice("-", "+"), $.decimal_digits),
    _level_reference: ($) => seq($._reference, optional($.recursion_level)),
    numeric_backreference: ($) =>
      seq("\\", field("group", alias(/[1-9][0-9]*/, $.group_number))),
    backreference: ($) =>
      choice(
        seq("\\g", choice(delimited("{", $._reference, "}"), $._number)),
        seq(
          "\\k",
          choice(
            delimited("<", $._level_reference, ">"),
            delimited("'", $._level_reference, "'"),
            delimited("{", field("name", $.group_name), "}"),
          ),
        ),
        delimited($._open, seq("?P", "=", field("name", $.group_name)), ")"),
      ),
    subpattern_call: ($) =>
      choice(
        seq(
          "\\g",
          choice(
            delimited("<", $._level_reference, ">"),
            delimited("'", $._level_reference, "'"),
          ),
        ),
        delimited(
          $._open,
          choice(
            seq("?", choice("R", $._number)),
            seq(
              choice(seq("?P", ">"), seq("?", "&")),
              field("name", $.group_name),
            ),
          ),
          ")",
        ),
      ),
    reference_condition: ($) =>
      delimited(
        $._open,
        choice(
          $._reference,
          delimited("<", $._reference, ">"),
          delimited("'", $._reference, "'"),
          seq("R", "&", field("name", $.group_name)),
          seq(
            "VERSION",
            choice("=", ">="),
            $.decimal_digits,
            ".",
            $.decimal_digits,
          ),
          "DEFINE",
          "R",
        ),
        ")",
      ),
    global_option: ($) =>
      delimited(
        $._open,
        seq(
          "*",
          choice(
            field("name", $.option_name),
            seq(
              field("name", $.limit_name),
              "=",
              field("value", $.decimal_digits),
            ),
          ),
        ),
        ")",
      ),
    option_name: () => choice(...options),
    limit_name: () => choice(...limits),
    backtracking_directive: ($) =>
      delimited(
        $._open,
        seq(
          "*",
          choice(
            seq(
              optional(alias("MARK", $.directive_name)),
              ":",
              $.directive_argument,
            ),
            seq($.directive_name, optional(seq(":", $.directive_argument))),
          ),
        ),
        ")",
      ),
    directive_name: () =>
      choice("ACCEPT", "FAIL", "F", "COMMIT", "PRUNE", "SKIP", "THEN"),
    directive_argument: () => /[^)]+/,
    callout: ($) =>
      delimited(
        $._open,
        choice(
          seq(
            "?C",
            optional(
              choice(field("number", $.decimal_digits), $.callout_string),
            ),
          ),
          seq(
            "*",
            field("name", reserved("callout", $.group_name)),
            optional($.callout_tag),
            optional($.callout_arguments),
          ),
          seq(
            "?",
            $.callout_block,
            optional($.callout_tag),
            optional(choice("X", "<", ">")),
          ),
        ),
        ")",
      ),
    callout_tag: ($) => delimited("[", field("name", $.group_name), "]"),
    callout_arguments: ($) =>
      delimited(
        "{",
        seq($.callout_argument, repeat(seq(",", $.callout_argument))),
        "}",
      ),
    callout_argument: () => /[^,}]+/,
    callout_block: ($) =>
      delimited(
        "{",
        repeat(choice(alias(/[^{}]+/, $.callout_text), $.callout_block)),
        "}",
      ),
    callout_string: ($) =>
      choice(
        ...["\x60", "'", '"', "^", "%", "#", "$", "{"].map((opening) => {
          const closing = opening === "{" ? "}" : opening;
          return delimited(
            opening,
            optional(alias(new RegExp(`[^${closing}]+`), $.callout_text)),
            closing,
          );
        }),
      ),
    flag_setting: ($) =>
      seq(
        field("opening", $._open),
        alias($._setting_question, "?"),
        optional($._flags),
        field("closing", ")"),
      ),
    _flags: ($) =>
      choice(
        field("enable", $.flag_set),
        seq("^", optional(field("enable", $.flag_set))),
        seq(
          optional(field("enable", $.flag_set)),
          "-",
          optional(field("disable", $.flag_set)),
        ),
      ),
    flag_set: () => /([iJmnsUxwDPSWXub]|y\{[gw]\})+/,
    comment_group: ($) =>
      seq(
        field("opening", $._open),
        "?",
        "#",
        optional($.comment_text),
        field("closing", ")"),
      ),
    comment_text: () => /[^)]+/,
    quoted_sequence: ($) =>
      seq(
        $.quote_start,
        repeat(alias($._quoted_character, $.literal_character)),
        choice($.quote_end, $._quote_eof),
      ),
    quote_start: () => "\\Q",
  },
});
