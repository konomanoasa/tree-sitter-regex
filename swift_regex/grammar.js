function body($) {
  return optional(field("body", $.alternation));
}

function property($) {
  return seq(
    field("name", alias($._property_text, $.property_name)),
    optional(
      seq("=", field("value", alias($._property_text, $.property_value))),
    ),
  );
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
    "non_atomic_positive_lookahead_assertion",
    "*",
    "napla",
    "non_atomic_positive_lookahead",
  ],
  [
    "non_atomic_positive_lookbehind_assertion",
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
    seq(alias(marker, "#"), alias($._comment_body, $.comment_content)),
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
    choice(field("enable", $.flag_set), field("enable", $.text_segment_option)),
  );
}

function binaryClass($, operator) {
  return prec.left(
    seq(
      field("left", $._set),
      field("operator", operator),
      field("right", $._set_operand),
    ),
  );
}

function captureHeader($, balancing) {
  const name = field("name", alias($._capture_name, $.group_name));
  const names = balancing
    ? seq(optional(name), "-", field("subtract", $.group_name))
    : name;
  return choice(
    seq(choice("?", alias($._python_question, "?P")), "<", names, ">"),
    seq("?", "'", names, "'"),
  );
}

function groupRules(mode) {
  const rule = (name) => `_${name}_${mode}`;
  const open = ($) => field("opening", alias($[`_open_${mode}`], "("));
  const close = ($) => field("closing", alias($[`_restore_${mode}`], ")"));
  const group = ($, ...prefix) => seq(open($), ...prefix, $[rule("body")]);
  return {
    [rule("body")]: ($) => seq(body($), close($)),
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
    [rule("named_capturing_group")]: ($) => group($, $._named_header),
    [rule("balancing_group")]: ($) => group($, $._balancing_header),
    [rule("branch_reset_group")]: ($) => group($, "?", "|"),
    [rule("script_run_group")]: ($) =>
      group($, "*", choice("sr", "script_run"), ":"),
    [rule("atomic_script_run_group")]: ($) =>
      group($, "*", choice("asr", "atomic_script_run"), ":"),
    [rule("absent_function")]: ($) =>
      choice(
        group($, "?", "~"),
        seq(
          open($),
          alias($._absent_question, "?"),
          "~",
          "|",
          optional(field("absent", $.concatenation)),
          optional(seq("|", optional(field("expression", $.concatenation)))),
          close($),
        ),
      ),
    [rule("conditional_group")]: ($) =>
      seq(
        open($),
        "?",
        field(
          "condition",
          choice(
            $.reference_condition,
            $.recursion_condition,
            $.define_condition,
            $.version_condition,
            $._group,
            $._assertion,
          ),
        ),
        optional(field("yes_pattern", $.concatenation)),
        optional(seq("|", optional(field("no_pattern", $.concatenation)))),
        close($),
      ),
    ...Object.fromEntries(
      groupKinds.map(([name]) => [
        rule(name),
        ($) => group($, $[`_${name}_header`]),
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
    $._block_question,
    $._callout_question,
    $._line_scope_question,
    $._python_question,
    $._scope_question,
    $._setting_question,
    $.quote_start,
    $._quoted_character,
    $._quote_eof,
    $._count_open,
    $._count_whitespace,
    $._escape_whitespace,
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
    $._class_close,
    $._negated_open,
    $._posix_open,
    $._negated_posix_open,
    $.class_character,
    $._range_operator,
    $._trailing_hyphen,
    $._reference_digits,
    $.group_name,
    $._capture_name,
    $._condition_open,
    $._named_condition_open,
    $._callout_name,
    $._property_text,
    $.unicode_character_name,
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
    concatenation: ($) => $._terms,
    _terms: ($) =>
      seq(
        optional($._terms),
        choice(
          $._atom,
          $.repetition,
          $.anchor,
          $.match_reset,
          $._assertion,
          $.flag_setting,
          $.backtracking_directive,
          $.comment_group,
          alias($._line_comment, $.verbose_comment),
          $.quoted_sequence,
        ),
      ),
    repetition: ($) =>
      seq(field("operand", $._atom), field("quantifier", $.quantifier)),
    quantifier: ($) =>
      seq(
        field("amount", $.quant_amount),
        optional(field("modifier", choice("+", "?"))),
      ),
    quant_amount: ($) =>
      choice(
        field("operator", choice("*", "+", "?")),
        delimited(alias($._count_open, "{"), $.quant_range, "}"),
      ),
    quant_range: ($) => {
      const space = optional(alias($._count_whitespace, $.verbose_whitespace));
      const maximum = field("maximum", $.decimal_digits);
      return seq(
        space,
        choice(
          field("count", $.decimal_digits),
          seq(
            field("minimum", $.decimal_digits),
            space,
            ",",
            optional(seq(space, maximum)),
          ),
          seq(",", space, maximum),
        ),
        space,
      );
    },
    decimal_digits: () => /[0-9]+/,
    _atom: ($) =>
      choice(
        $.literal_character,
        $.wildcard,
        $.callout,
        alias($._accept, $.backtracking_directive),
        $._escape,
        $._class_escape,
        alias(/\\[ORX]/, $.character_class_escape),
        alias($._byte_class, $.character_class_escape),
        alias($._non_newline, $.character_class_escape),
        $.character_property,
        $.posix_character_property,
        $.character_class,
        $.backreference,
        $.subpattern_call,
        $._group,
        group($, "absent_function"),
        group($, "conditional_group"),
      ),
    _group: ($) =>
      choice(
        group($, "plain"),
        group($, "balancing_group"),
        group($, "named_capturing_group"),
        group($, "branch_reset_group"),
        group($, "script_run_group"),
        group($, "atomic_group"),
        group($, "atomic_script_run_group"),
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
        field("closing", alias($._class_close, "]")),
      ),
    _set: ($) =>
      choice(
        $._set_operand,
        $.class_intersection,
        $.class_subtraction,
        $.class_symmetric_difference,
      ),
    class_intersection: ($) => binaryClass($, "&&"),
    class_subtraction: ($) => binaryClass($, "--"),
    class_symmetric_difference: ($) => binaryClass($, "~~"),
    _set_operand: ($) => choice($._member, $.class_union),
    class_union: ($) =>
      choice(
        seq(repeat1($._member), $._member),
        seq(
          repeat($._member),
          $._non_endpoint,
          alias($._trailing_hyphen, $.class_character),
        ),
      ),
    _member: ($) => choice($._endpoint, $.class_range, $._non_endpoint),
    _non_endpoint: ($) =>
      choice(
        $._class_escape,
        $.character_property,
        $.posix_character_property,
        $.character_class,
        alias($._class_quote, $.quoted_sequence),
      ),
    _endpoint: ($) =>
      choice($.class_character, alias("\\b", $.backspace_escape), $._escape),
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
    posix_character_property: ($) =>
      seq(
        choice(
          seq(field("opening", alias($._posix_open, "[")), ":"),
          seq(field("opening", alias($._negated_posix_open, "[")), ":", "^"),
        ),
        property($),
        ":",
        field("closing", "]"),
      ),
    wildcard: () => /[.]/,
    anchor: () => /[\^$]|\\[AGzZbByY]/,
    match_reset: () => "\\K",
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
        shortEscape("\\x", $._short_hex, /[0-9a-fA-F]/, $.hexadecimal_digits),
        shortEscape("\\x", $._byte_hex, /[0-9a-fA-F]{2}/, $.hexadecimal_digits),
        seq(
          "\\x",
          field("opening", "{"),
          field("digits", $.hexadecimal_digits),
          field("closing", "}"),
        ),
      ),
    hexadecimal_digits: () => /[0-9a-fA-F]+/,
    unicode_escape: ($) =>
      choice(
        seq(
          "\\u",
          field("digits", alias(/[0-9a-fA-F]{4}/, $.hexadecimal_digits)),
        ),
        seq(
          "\\U",
          field("digits", alias(/[0-9a-fA-F]{8}/, $.hexadecimal_digits)),
        ),
        seq(
          "\\u",
          field("opening", "{"),
          optional(alias($._escape_whitespace, $.verbose_whitespace)),
          field("digits", $.hexadecimal_digits),
          repeat(
            seq(
              alias($._escape_whitespace, $.verbose_whitespace),
              field("digits", $.hexadecimal_digits),
            ),
          ),
          optional(alias($._escape_whitespace, $.verbose_whitespace)),
          field("closing", "}"),
        ),
      ),
    named_unicode_escape: ($) =>
      seq(
        "\\N",
        field("opening", "{"),
        optional(
          choice(
            seq("U+", field("digits", $.hexadecimal_digits)),
            field("name", $.unicode_character_name),
          ),
        ),
        field("closing", "}"),
      ),
    _class_escape: ($) => alias(/\\[dDhHsSvVwW]/, $.character_class_escape),
    character_property: ($) =>
      seq(
        choice("\\p", "\\P"),
        field("opening", "{"),
        property($),
        field("closing", "}"),
      ),
    ...Object.fromEntries(
      groupKinds.map(([name, symbol, ...words]) => [
        `_${name}_header`,
        () =>
          choice(
            seq("?", field("operator", symbol)),
            seq("*", words.length === 1 ? words[0] : choice(...words), ":"),
          ),
      ]),
    ),
    _named_header: ($) => captureHeader($, false),
    _balancing_header: ($) => captureHeader($, true),
    ...Object.assign({}, ...modes.map(groupRules)),
    _open: ($) =>
      choice(...modes.map((mode) => alias($[`_open_${mode}`], "("))),
    _assertion: ($) =>
      choice(...groupKinds.slice(1).map(([name]) => group($, name))),
    _reference: ($) => choice(field("name", $.group_name), $._number),
    _number: ($) =>
      seq(optional(choice("-", "+")), field("group", $.decimal_digits)),
    recursion_level: ($) => seq(choice("-", "+"), $.decimal_digits),
    _level_reference: ($) =>
      seq($._reference, optional(field("level", $.recursion_level))),
    backreference: ($) =>
      choice(
        seq("\\", field("group", alias($._reference_digits, $.decimal_digits))),
        seq(
          "\\g",
          choice(
            delimited("{", $._reference, "}"),
            seq(
              optional(choice("-", "+")),
              field("group", alias($._reference_digits, $.decimal_digits)),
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
      choice(
        delimited(
          alias($._condition_open, "("),
          choice(
            seq($._number, optional(field("level", $.recursion_level))),
            seq("<", $._reference, ">"),
            seq("'", $._reference, "'"),
          ),
          ")",
        ),
        delimited(
          alias($._named_condition_open, "("),
          seq(
            field("name", $.group_name),
            optional(field("level", $.recursion_level)),
          ),
          ")",
        ),
      ),
    recursion_condition: ($) =>
      delimited(
        alias($._condition_open, "("),
        seq(
          "R",
          optional(
            choice(
              field("group", $.decimal_digits),
              seq("&", field("name", $.group_name)),
            ),
          ),
        ),
        ")",
      ),
    define_condition: ($) =>
      delimited(alias($._condition_open, "("), "DEFINE", ")"),
    version_condition: ($) =>
      delimited(
        alias($._condition_open, "("),
        seq(
          "VERSION",
          field("operator", choice("=", ">=")),
          field("major", $.decimal_digits),
          ".",
          field("minor", $.decimal_digits),
        ),
        ")",
      ),
    global_option: ($) =>
      delimited(
        $._open,
        seq(
          "*",
          choice(
            field("name", alias(choice(...options), $.option_name)),
            seq(
              field("name", alias(choice(...limits), $.option_name)),
              "=",
              field("value", $.decimal_digits),
            ),
          ),
        ),
        ")",
      ),
    _directive_argument: ($) =>
      seq(":", field("argument", alias($._paren_text, $.directive_argument))),
    _accept: ($) =>
      delimited(
        $._open,
        seq(
          "*",
          field("name", alias("ACCEPT", $.directive_name)),
          optional($._directive_argument),
        ),
        ")",
      ),
    backtracking_directive: ($) =>
      delimited(
        $._open,
        seq(
          "*",
          choice(
            seq(
              optional(field("name", alias("MARK", $.directive_name))),
              $._directive_argument,
            ),
            seq(
              field(
                "name",
                alias(
                  choice("FAIL", "F", "COMMIT", "PRUNE", "SKIP", "THEN"),
                  $.directive_name,
                ),
              ),
              optional($._directive_argument),
            ),
          ),
        ),
        ")",
      ),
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
            field("name", alias($._callout_name, $.callout_name)),
            optional($.callout_tag),
            optional($.callout_arguments),
          ),
          seq(
            alias($._block_question, "?"),
            $.callout_block,
            optional($.callout_tag),
            optional(choice("X", "<", ">")),
          ),
        ),
        ")",
      ),
    callout_tag: ($) =>
      delimited(
        "[",
        field("name", alias($.group_name, $.callout_tag_name)),
        "]",
      ),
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
    text_segment_option: () =>
      seq("y", field("opening", "{"), choice("g", "w"), field("closing", "}")),
    flag_set: () => /[iJmnsUxwDPSWXub]+/,
    comment_group: ($) =>
      seq(
        field("opening", $._open),
        "?",
        "#",
        optional(alias($._paren_text, $.comment_content)),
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
