function body($) {
  return optional(field("body", $.alternation));
}

function property($, type) {
  const text = alias($._property_text, type);
  return seq(field("name", text), optional(seq("=", field("value", text))));
}

const calloutQuotes = [
  ["\x60", "_backtick_text"],
  ["'", "_single_quote_text"],
  ['"', "_double_quote_text"],
  ["^", "_caret_text"],
  ["%", "_percent_text"],
  ["#", "_hash_text"],
  ["$", "_dollar_text"],
  ["{", "_brace_text"],
];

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

function comment($, marker, empty) {
  return choice(
    alias(empty, "#"),
    seq(alias(marker, "#"), alias($._comment_body, $.comment_text)),
  );
}

function shortEscape(prefix, marker, digits, type) {
  return seq(
    alias(marker, prefix),
    field("digits", alias(token.immediate(digits), type)),
  );
}

function enabledFlags($) {
  return repeat1(
    choice(
      field("enable", $.flag_set),
      seq("y", "{", field("enable", alias(/[gw]/, $.flag_set)), "}"),
    ),
  );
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
    [rule("plain")]: ($) =>
      group($, optional(alias($._group_whitespace, $.verbose_whitespace))),
    [rule("non_capturing_group")]: ($) => group($, "?", ":"),
    [rule("scoped_flags_group")]: ($) => {
      const scoped = (question) =>
        group($, alias(question, "?"), $._flags, ":");
      const normal = scoped($._scope_question);
      if (!mode.endsWith("verbose")) return normal;
      return choice(
        normal,
        seq(scoped($._line_scope_question), $._line_scope_end),
      );
    },
    [rule("named_capturing_group")]: ($) =>
      group(
        $,
        choice(
          seq(
            choice("?", alias($._python_question, "?P")),
            "<",
            $._capture_name,
            ">",
          ),
          seq("?", "'", $._capture_name, "'"),
        ),
      ),
    [rule("branch_reset_group")]: ($) => group($, "?", "|"),
    [rule("script_run_group")]: ($) => group($, "*", $.script_run_kind, ":"),
    [rule("absent_function")]: ($) =>
      choice(
        group($, "?", "~"),
        seq(
          open($),
          alias($._absent_question, "?"),
          "~",
          field("body", alias($._absent_alternatives, $.alternation)),
          close($),
        ),
      ),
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
  },
  externals: ($) => [
    $.multiline_start,
    $.verbose_whitespace,
    $._group_whitespace,
    $._class_comment_marker,
    $._empty_class_comment,
    $._comment_marker,
    $._empty_comment,
    $._comment_body,
    $.literal_character,
    $._open_normal,
    $._open_verbose,
    $._open_explicit,
    $._open_explicit_verbose,
    $._restore_normal,
    $._restore_verbose,
    $._restore_explicit,
    $._restore_explicit_verbose,
    $._line_scope_end,
    $._absent_question,
    $._callout_question,
    $._line_scope_question,
    $._python_question,
    $._scope_question,
    $._setting_question,
    $.quote_start,
    $._quoted_character,
    $._quote_eof,
    $._count_open,
    $.count_whitespace,
    $.escape_whitespace,
    $._escaped_whitespace,
    $._control_whitespace,
    $._octal_one,
    $._octal_two,
    $._octal_three,
    $._bare_hex,
    $._short_hex,
    $._byte_hex,
    $._non_newline,
    $._byte_class,
    $._class_open,
    $._negated_open,
    $._posix_open,
    $._negated_posix_open,
    $.class_character,
    $._range_operator,
    $._trailing_hyphen,
    $._reference_digits,
    $.group_name,
    $._callout_name,
    $._property_text,
    $.character_name,
    $._paren_text,
    $.callout_argument,
    $._block_text,
    ...calloutQuotes.map(([, name]) => $[name]),
    $._error_sentinel,
  ],
  inline: ($) => [$._open],
  extras: ($) => [$.verbose_whitespace, $.verbose_comment],
  rules: {
    pattern: ($) =>
      seq(
        optional(choice($.multiline_start, repeat1($.global_option))),
        body($),
      ),
    verbose_comment: ($) =>
      comment($, $._class_comment_marker, $._empty_class_comment),
    _line_comment: ($) => comment($, $._comment_marker, $._empty_comment),
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(optional($.concatenation), repeat1($._alternative)),
      ),
    _alternative: ($) => seq("|", optional($.concatenation)),
    _absent_alternatives: ($) => seq($._alternative, optional($._alternative)),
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
          alias($._line_comment, $.verbose_comment),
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
              alias($._class_quote, $.quoted_sequence),
            ),
            optional(alias($._trailing_hyphen, $.class_character)),
          ),
        ),
      ),
    _endpoint: ($) =>
      choice($.class_character, alias("\\b", $.control_escape), $._escape),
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
        choice(
          seq(field("opening", alias($._posix_open, "[")), ":"),
          seq(field("opening", alias($._negated_posix_open, "[")), ":", "^"),
        ),
        property($, $.class_name),
        ":",
        field("closing", "]"),
      ),
    wildcard: () => ".",
    anchor: () => /[\^$]|\\[AGzZ]/,
    word_boundary: () => /\\[bByY]/,
    _escape: ($) =>
      choice(
        $.literal_escape,
        alias($._escaped_whitespace, $.literal_escape),
        $.control_escape,
        $.control_sequence,
        $.octal_escape,
        $.hex_escape,
        $.unicode_escape,
        $.named_unicode_escape,
      ),
    literal_escape: () => /\\[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/,
    control_escape: () => /\\[aefnrt]/,
    control_sequence: ($) => {
      const printable = /[ -~]/;
      const target = (character) =>
        choice(
          alias(character, $.control_character),
          alias($._control_whitespace, $.control_character),
        );
      // Distinct lexical precedences prevent the lexer from matching \C- after every prefix.
      return choice(
        seq(choice("\\c", "\\C-", seq("\\M-", "\\C-")), target(printable)),
        seq("\\M-", target(token(prec(-1, printable)))),
      );
    },
    octal_escape: ($) =>
      choice(
        "\\0",
        shortEscape("\\0", $._octal_one, /[0-7]/, $.octal_digits),
        shortEscape("\\0", $._octal_two, /[0-7]{2}/, $.octal_digits),
        shortEscape("\\0", $._octal_three, /[0-7]{3}/, $.octal_digits),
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
        shortEscape("\\x", $._short_hex, /[0-9a-fA-F]/, $.hex_digits),
        shortEscape("\\x", $._byte_hex, /[0-9a-fA-F]{2}/, $.hex_digits),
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
    named_unicode_escape: ($) =>
      seq(
        "\\N",
        field("opening", "{"),
        optional(
          choice(
            seq("U+", field("digits", $.hex_digits)),
            field("name", $.character_name),
          ),
        ),
        field("closing", "}"),
      ),
    perl_class: () => /\\[dDhHsSvVwW]/,
    builtin_class: ($) => choice(/\\[ORX]/, $._byte_class, $._non_newline),
    unicode_class: ($) =>
      seq(
        choice("\\p", "\\P"),
        field("opening", "{"),
        property($, $.property_name),
        field("closing", "}"),
      ),
    ...Object.assign({}, ...modes.map(groupRules)),
    _open: ($) =>
      choice(...modes.map((mode) => alias($[`_open_${mode}`], "("))),
    _assertion: ($) =>
      choice(...groupKinds.slice(1).map(([name]) => group($, name))),
    script_run_kind: () =>
      choice("sr", "script_run", "asr", "atomic_script_run"),
    group_name: () => /[A-Za-z_][A-Za-z0-9_]*/,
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
      seq("\\", field("group", alias($._reference_digits, $.group_number))),
    backreference: ($) =>
      choice(
        seq(
          "\\g",
          choice(
            delimited("{", $._reference, "}"),
            seq(
              optional(choice("-", "+")),
              field("group", alias($._reference_digits, $.group_number)),
            ),
          ),
        ),
        seq(
          "\\k",
          choice(
            delimited("<", $._level_reference, ">"),
            delimited("'", $._level_reference, "'"),
            delimited("{", field("name", $.group_name), "}"),
          ),
        ),
        delimited(
          $._open,
          seq(
            alias($._python_question, "?P"),
            "=",
            field("name", $.group_name),
          ),
          ")",
        ),
      ),
    subpattern_call: ($) =>
      choice(
        seq(
          "\\g",
          choice(
            delimited("<", $._reference, ">"),
            delimited("'", $._reference, "'"),
          ),
        ),
        delimited(
          $._open,
          choice(
            seq("?", choice("R", $._number)),
            seq(
              choice(seq(alias($._python_question, "?P"), ">"), seq("?", "&")),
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
    backtracking_directive: ($) => {
      const argument = seq(":", alias($._paren_text, $.directive_argument));
      const name = alias(
        choice("ACCEPT", "FAIL", "F", "COMMIT", "PRUNE", "SKIP", "THEN"),
        $.directive_name,
      );
      return delimited(
        $._open,
        seq(
          "*",
          choice(
            seq(optional(alias("MARK", $.directive_name)), argument),
            seq(name, optional(argument)),
          ),
        ),
        ")",
      );
    },
    callout: ($) =>
      delimited(
        $._open,
        choice(
          seq(
            alias($._callout_question, "?C"),
            optional(
              choice(field("number", $.decimal_digits), $.callout_string),
            ),
          ),
          seq(
            "*",
            field("name", alias($._callout_name, $.group_name)),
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
    callout_block: ($) =>
      delimited(
        "{",
        choice(alias($._block_text, $.callout_text), $.callout_block),
        "}",
      ),
    callout_string: ($) =>
      choice(
        ...calloutQuotes.map(([opening, name]) =>
          delimited(
            opening,
            optional(alias($[name], $.callout_text)),
            opening === "{" ? "}" : opening,
          ),
        ),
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
        enabledFlags($),
        seq("^", optional(enabledFlags($))),
        seq(
          optional(enabledFlags($)),
          "-",
          optional(field("disable", alias(/[iJmnsUxwDPSW]+/, $.flag_set))),
        ),
      ),
    flag_set: () => /[iJmnsUxwDPSWXub]+/,
    comment_group: ($) =>
      seq(
        field("opening", $._open),
        "?",
        "#",
        optional(alias($._paren_text, $.comment_text)),
        field("closing", ")"),
      ),
    quote_end: () => token.immediate("\\E"),
    quoted_sequence: ($) =>
      seq(
        $.quote_start,
        repeat(alias($._quoted_character, $.literal_character)),
        choice($.quote_end, $._quote_eof),
      ),
  },
});
