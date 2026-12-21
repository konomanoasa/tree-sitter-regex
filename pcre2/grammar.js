import { pcre2GroupName } from "../unicode/characters.js";

const LOOKAROUNDS = {
  positive_lookahead_assertion: ["=", "pla", "positive_lookahead"],
  negative_lookahead_assertion: ["!", "nla", "negative_lookahead"],
  positive_lookbehind_assertion: ["<=", "plb", "positive_lookbehind"],
  negative_lookbehind_assertion: ["<!", "nlb", "negative_lookbehind"],
};

const NON_ATOMIC_LOOKAROUNDS = {
  non_atomic_lookahead_assertion: [
    "*",
    "napla",
    "non_atomic_positive_lookahead",
  ],
  non_atomic_lookbehind_assertion: [
    "<*",
    "naplb",
    "non_atomic_positive_lookbehind",
  ],
};

function body($) {
  return optional(field("body", $.alternation));
}

function resumePattern($, ...content) {
  return seq(...content, optional($._pattern_context));
}

function group(name, prefix) {
  const header = `_${name}_header`;
  return {
    [name]: ($) =>
      seq($[header], body($), field("closing", alias($._scope_close, ")"))),
    [header]: ($) =>
      resumePattern($, field("opening", alias($._scope_open, "(")), prefix($)),
  };
}

function item($, ...content) {
  return seq(
    field("opening", alias($._item_open, "(")),
    ...content,
    field("closing", ")"),
  );
}

function braced($, ...content) {
  return [
    field("opening", "{"),
    optional($._escape_space),
    ...content,
    optional($._escape_space),
    field("closing", "}"),
  ];
}

function reference($, open, close, named = false) {
  const name = field("name", $.group_name);
  const group = named ? name : choice(name, field("group", $.group_number));
  return seq(
    ...(open === "{"
      ? braced($, group)
      : [field("opening", open), group, field("closing", close)]),
  );
}

function classRange($, start) {
  return seq(
    field("start", start),
    repeat($._class_layout),
    field("operator", "-"),
    repeat($._class_layout),
    field("end", choice($._class_endpoint, alias("-", $.class_character))),
  );
}

export default grammar({
  name: "pcre2",
  externals: ($) => [
    $._scope_open,
    $._capture_open,
    $._no_capture_open,
    $._item_open,
    $._scope_close,
    $._pipe,
    $._condition_open,
    $._enable_flags,
    $._disable_flags,
    $._reset_flags,
    $.literal_character,
    $.class_character,
    $._first_class_character,
    $.verbose_whitespace,
    $._class_whitespace,
    $._comment_marker,
    $._empty_comment,
    $._comment_body,
    $.quote_start,
    $.quote_end,
    $._octal_prefix,
    $._decimal_prefix,
    $._hex_short_prefix,
    $._hex_brace_prefix,
    $._named_unicode_prefix,
    $._control_prefix,
    $.literal_escape,
    $.character_class_escape,
    $.control_escape,
    $.backspace_escape,
    $.anchor_escape,
    $.word_boundary_escape,
    $.match_reset,
    $._quantifier_open,
    $._property_prefix,
    $._newline_name,
    $.comment_content,
    $.verb_argument,
    $._octal_brace_prefix,
    $._class_negation,
    $._quantifier_star,
    $._quantifier_plus,
    $._quantifier_question,
    $._property_ignored,
    $._posix_open,
    $._class_open,
    $._g_prefix,
    $._k_prefix,
    $.group_name,
    $._pattern_context,
    $._error_sentinel,
  ],
  extras: () => [],
  conflicts: ($) => [
    [$._concatenation, $.repetition],
    [$._class_member, $.class_range],
    [$.quantifier],
    [$._set_expression, $.class_intersection],
    [$.class_union, $.class_intersection],
    [$.class_subtraction, $.class_intersection],
    [$.class_symmetric_difference, $.class_intersection],
  ],
  rules: {
    pattern: ($) => seq(repeat(resumePattern($, $.start_option)), body($)),
    alternation: ($) =>
      choice(
        $.concatenation,
        seq(
          optional($.concatenation),
          repeat1(seq(alias($._pipe, "|"), optional($.concatenation))),
        ),
      ),
    concatenation: ($) => $._concatenation,
    _concatenation: ($) => {
      const term = choice(
        $._quantifiable,
        $.repetition,
        $.start_anchor,
        $.end_anchor,
        $.anchor_escape,
        $.word_boundary_escape,
        $.match_reset,
        resumePattern(
          $,
          choice($.global_flags, $.callout, $.control_verb, $._layout),
        ),
      );
      return choice(term, seq($._concatenation, term));
    },
    repetition: ($) =>
      seq(
        field("operand", $._quantifiable),
        repeat($._layout),
        field("quantifier", $.quantifier),
      ),
    _quantifiable: ($) =>
      choice(
        $.literal_character,
        $.wildcard,
        $.character_class_escape,
        resumePattern(
          $,
          choice(
            $._character_escape,
            $.unicode_property,
            $.word_boundary_assertion,
            $.numeric_backreference,
            $.backreference,
            $.subroutine_call,
            $.character_class,
            $.extended_character_class,
            alias($._accept_verb, $.control_verb),
          ),
        ),
        $.capturing_group,
        $.non_capturing_group,
        $.named_capturing_group,
        $.branch_reset_group,
        $.atomic_group,
        $.scoped_flags_group,
        $.positive_lookahead_assertion,
        $.negative_lookahead_assertion,
        $.positive_lookbehind_assertion,
        $.negative_lookbehind_assertion,
        $.non_atomic_lookahead_assertion,
        $.non_atomic_lookbehind_assertion,
        $.scan_substring_assertion,
        $.script_run_group,
        $.atomic_script_run_group,
        $.conditional_group,
      ),
    wildcard: () => ".",
    start_anchor: () => "^",
    end_anchor: () => "$",
    word_boundary_assertion: ($) =>
      seq(
        alias($._class_open, "["),
        alias($._posix_open, "["),
        ":",
        choice("<", ">"),
        ":",
        "]",
        "]",
      ),
    capturing_group: ($) =>
      seq(
        field("opening", alias($._capture_open, "(")),
        body($),
        field("closing", alias($._scope_close, ")")),
      ),
    non_capturing_group: ($) =>
      seq(
        choice(
          field("opening", alias($._no_capture_open, "(")),
          $._non_capturing_group_header,
        ),
        body($),
        field("closing", alias($._scope_close, ")")),
      ),
    _non_capturing_group_header: ($) =>
      resumePattern($, field("opening", alias($._scope_open, "(")), "?", ":"),
    ...group("named_capturing_group", ($) =>
      choice(
        seq(choice("?", "?P"), "<", field("name", $.group_name), ">"),
        seq("?", "'", field("name", $.group_name), "'"),
      ),
    ),
    ...group("branch_reset_group", () => seq("?", "|")),
    ...group("atomic_group", () =>
      choice(seq("?", ">"), seq("*", "atomic", ":")),
    ),
    ...Object.fromEntries(
      Object.entries({ ...LOOKAROUNDS, ...NON_ATOMIC_LOOKAROUNDS }).flatMap(
        ([rule, [symbol, ...names]]) =>
          Object.entries(
            group(rule, () =>
              choice(seq("?", symbol), seq("*", choice(...names), ":")),
            ),
          ),
      ),
    ),
    ...group("script_run_group", () =>
      seq("*", choice("sr", "script_run"), ":"),
    ),
    ...group("atomic_script_run_group", () =>
      seq("*", choice("asr", "atomic_script_run"), ":"),
    ),
    ...group("scan_substring_assertion", ($) =>
      seq("*", choice("scs", "scan_substring"), ":", $.group_list),
    ),
    group_list: ($) =>
      seq(
        field("opening", "("),
        $._group_list_item,
        repeat(seq(",", $._group_list_item)),
        field("closing", ")"),
      ),
    _group_list_item: ($) =>
      choice(
        field("group", $.group_number),
        seq("<", field("name", $.group_name), ">"),
        seq("'", field("name", $.group_name), "'"),
      ),
    group_name: () => pcre2GroupName,
    group_number: ($) =>
      choice(/[0-9]+/, seq(field("sign", choice("+", "-")), $.decimal_digits)),
    global_flags: ($) => item($, "?", optional($._flags)),
    ...group("scoped_flags_group", ($) => seq("?", $._flags, ":")),
    _flags: ($) => {
      const enable = field("enable", alias($._enable_flags, $.flag_set));
      const disable = seq(
        "-",
        optional(field("disable", alias($._disable_flags, $.flag_set))),
      );
      return choice(
        seq(enable, optional(disable)),
        disable,
        seq(alias($._reset_flags, "^"), optional(enable)),
      );
    },
    conditional_group: ($) => {
      const yesPattern = optional(field("yes_pattern", $.concatenation));
      return seq(
        choice(
          seq($._define_group_header, yesPattern),
          seq(
            $._conditional_group_header,
            yesPattern,
            optional(
              seq(
                alias($._pipe, "|"),
                optional(field("no_pattern", $.concatenation)),
              ),
            ),
          ),
        ),
        field("closing", alias($._scope_close, ")")),
      );
    },
    _define_group_header: ($) =>
      seq(
        field("opening", alias($._scope_open, "(")),
        "?",
        alias($._condition_open, "("),
        field("condition", $.define_condition),
        alias($._scope_close, ")"),
      ),
    _conditional_group_header: ($) => {
      const condition = (content) =>
        seq(alias($._condition_open, "("), content, alias($._scope_close, ")"));
      const named = (open, close) =>
        seq(open, field("condition", $.group_name), close);
      const check = choice(
        field(
          "condition",
          choice(
            $._condition_name,
            $.group_number,
            $.recursion_condition,
            $.version_condition,
            $.assertion_condition,
          ),
        ),
        named("<", ">"),
        named("'", "'"),
      );
      const assertionPrefix = choice(
        seq($.callout, repeat($._layout)),
        seq(
          $.comment_group,
          repeat($._layout),
          optional(seq($.callout, repeat($._layout))),
        ),
      );
      return seq(
        field("opening", alias($._scope_open, "(")),
        "?",
        choice(
          condition(check),
          seq(
            assertionPrefix,
            condition(field("condition", $.assertion_condition)),
          ),
        ),
      );
    },
    _condition_name: ($) =>
      choice(
        alias("R", $.condition_name),
        alias($.group_name, $.condition_name),
      ),
    define_condition: () => "DEFINE",
    recursion_condition: ($) => seq("R", "&", field("name", $.group_name)),
    version_condition: ($) =>
      seq(
        token(prec(1, "VERSION")),
        choice("=", ">="),
        $.decimal_digits,
        optional(seq(".", $.decimal_digits)),
      ),
    assertion_condition: ($) => seq($._assertion_condition_header, body($)),
    _assertion_condition_header: ($) => {
      const forms = Object.values(LOOKAROUNDS);
      return resumePattern(
        $,
        choice(
          seq("?", choice(...forms.map(([symbol]) => symbol))),
          seq("*", choice(...forms.flatMap(([, ...names]) => names)), ":"),
        ),
      );
    },
    numeric_backreference: ($) =>
      seq(
        alias($._decimal_prefix, "\\"),
        field("group", alias($.decimal_digits, $.group_number)),
      ),
    backreference: ($) =>
      choice(
        seq(
          alias($._g_prefix, "\\g"),
          choice(field("group", $.group_number), reference($, "{", "}")),
        ),
        seq(
          alias($._k_prefix, "\\k"),
          choice(
            reference($, "<", ">", true),
            reference($, "'", "'", true),
            reference($, "{", "}", true),
          ),
        ),
        item($, "?P", "=", field("name", $.group_name)),
      ),
    subroutine_call: ($) =>
      choice(
        item(
          $,
          "?",
          choice("R", field("group", $.group_number)),
          optional($.group_list),
        ),
        item(
          $,
          choice(seq("?", "&"), seq("?P", ">")),
          field("name", $.group_name),
          optional($.group_list),
        ),
        seq(
          alias($._g_prefix, "\\g"),
          choice(reference($, "<", ">"), reference($, "'", "'")),
        ),
      ),
    _character_escape: ($) =>
      choice(
        $.literal_escape,
        $.control_escape,
        $.control_character_escape,
        $.octal_escape,
        $.hex_escape,
        $.unicode_escape,
      ),
    control_character_escape: ($) =>
      seq(
        alias($._control_prefix, "\\c"),
        field("character", alias(/[ -~]/, $.control_character)),
      ),
    octal_escape: ($) =>
      choice(
        seq(
          alias($._octal_prefix, "\\"),
          field("digits", alias(/[0-7]{1,3}/, $.octal_digits)),
        ),
        seq(
          alias($._octal_brace_prefix, "\\o"),
          ...braced($, field("digits", alias(/[0-7]+/, $.octal_digits))),
        ),
      ),
    hex_escape: ($) =>
      choice(
        seq(
          alias($._hex_short_prefix, "\\x"),
          field("digits", alias(/[0-9A-Fa-f]{1,2}/, $.hexadecimal_digits)),
        ),
        seq(alias($._hex_brace_prefix, "\\x"), $._braced_hexadecimal),
      ),
    unicode_escape: ($) =>
      seq(
        alias($._named_unicode_prefix, "\\N"),
        ...braced(
          $,
          "U+",
          optional(
            field("digits", alias(/[0-9A-Fa-f]+/, $.hexadecimal_digits)),
          ),
        ),
      ),
    _braced_hexadecimal: ($) =>
      seq(
        ...braced(
          $,
          field("digits", alias(/[0-9A-Fa-f]+/, $.hexadecimal_digits)),
        ),
      ),
    _escape_space: ($) => alias(/[ \t]+/, $.escape_whitespace),
    property_name: () => /[A-Za-z0-9_ \t\n\v\f\r&-]+/,
    _property_value: ($) =>
      seq(
        choice(":", "="),
        optional(field("value", alias($.property_name, $.property_value))),
      ),
    unicode_property: ($) =>
      seq(
        alias($._property_prefix, $.property_escape),
        choice(
          field("name", alias(/[A-Za-z]/, $.property_name)),
          seq(
            field("opening", "{"),
            optional(
              seq(
                optional(alias($._property_ignored, $.property_ignored)),
                "^",
              ),
            ),
            choice(
              seq(field("name", $.property_name), repeat($._property_value)),
              repeat1($._property_value),
            ),
            field("closing", "}"),
          ),
        ),
      ),
    quantifier: ($) =>
      seq(
        choice(
          field(
            "operator",
            choice(
              alias($._quantifier_star, "*"),
              alias($._quantifier_plus, "+"),
              alias($._quantifier_question, "?"),
            ),
          ),
          resumePattern(
            $,
            field("opening", alias($._quantifier_open, "{")),
            optional($._quantifier_space),
            choice(
              field("count", $.decimal_digits),
              seq(
                optional(field("minimum", $.decimal_digits)),
                optional($._quantifier_space),
                ",",
                optional($._quantifier_space),
                optional(field("maximum", $.decimal_digits)),
              ),
            ),
            optional($._quantifier_space),
            field("closing", "}"),
          ),
        ),
        optional(
          seq(
            repeat($._layout),
            field(
              "modifier",
              choice(
                alias($._quantifier_question, "?"),
                alias($._quantifier_plus, "+"),
              ),
            ),
          ),
        ),
      ),
    _quantifier_space: ($) => alias(/[ \t]+/, $.quantifier_whitespace),
    decimal_digits: () => token.immediate(/[0-9]+/),
    character_class: ($) =>
      seq(
        field("opening", alias($._class_open, "[")),
        repeat($._class_layout),
        optional(seq(alias($._class_negation, "^"), repeat($._class_layout))),
        $._class_members,
        field("closing", "]"),
      ),
    _class_members: ($) =>
      choice(
        seq(
          choice(
            $._class_member,
            alias($._first_class_character, $.class_character),
          ),
          repeat($._class_layout),
          optional($._class_following),
        ),
        seq(
          choice(
            $.class_range,
            alias($._class_range_from_first, $.class_range),
          ),
          repeat($._class_layout),
          optional($._class_after_range),
        ),
      ),
    _class_following: ($) =>
      choice(
        seq(
          $._class_member,
          repeat($._class_layout),
          optional($._class_following),
        ),
        seq(
          $.class_range,
          repeat($._class_layout),
          optional($._class_after_range),
        ),
        seq(alias("-", $.class_character), repeat($._class_layout)),
      ),
    _class_after_range: ($) =>
      choice(
        $._class_following,
        seq(
          alias("-", $.class_character),
          repeat($._class_layout),
          $._class_following,
        ),
        seq(
          alias($._class_range_from_hyphen, $.class_range),
          repeat($._class_layout),
          optional($._class_after_range),
        ),
      ),
    _class_member: ($) =>
      choice(
        $._class_endpoint,
        $.character_class_escape,
        $.unicode_property,
        $.posix_character_class,
      ),
    _class_endpoint: ($) =>
      choice($.class_character, $._character_escape, $.backspace_escape),
    class_range: ($) => classRange($, $._class_endpoint),
    _class_range_from_first: ($) =>
      classRange($, alias($._first_class_character, $.class_character)),
    _class_range_from_hyphen: ($) =>
      classRange($, alias("-", $.class_character)),
    posix_character_class: ($) =>
      seq(
        field("opening", alias($._posix_open, "[")),
        ":",
        optional("^"),
        field(
          "name",
          alias(
            choice(
              "alnum",
              "alpha",
              "ascii",
              "blank",
              "cntrl",
              "digit",
              "graph",
              "lower",
              "print",
              "punct",
              "space",
              "upper",
              "word",
              "xdigit",
            ),
            $.class_name,
          ),
        ),
        ":",
        field("closing", "]"),
      ),
    _extended_character_class_header: ($) =>
      seq(field("opening", alias($._scope_open, "(")), "?", "["),
    extended_character_class: ($) =>
      seq(
        $._extended_character_class_header,
        repeat($._class_layout),
        field("expression", $._set_expression),
        repeat($._class_layout),
        "]",
        field("closing", alias($._scope_close, ")")),
      ),
    _set_expression: ($) =>
      choice(
        $._set_intersection,
        $.class_union,
        $.class_subtraction,
        $.class_symmetric_difference,
      ),
    _set_intersection: ($) => choice($._set_unary, $.class_intersection),
    _set_unary: ($) => choice($._set_operand, $.class_complement),
    _set_operand: ($) =>
      choice(
        $.character_class,
        $.posix_character_class,
        $._character_escape,
        $.backspace_escape,
        $.character_class_escape,
        $.unicode_property,
        $.class_parenthesized_expression,
      ),
    class_parenthesized_expression: ($) =>
      seq(
        field("opening", "("),
        repeat($._class_layout),
        $._set_expression,
        repeat($._class_layout),
        field("closing", ")"),
      ),
    class_complement: ($) =>
      seq("!", repeat($._class_layout), field("operand", $._set_unary)),
    ...Object.fromEntries(
      [
        { rule: "class_intersection", operator: "&", precedence: 2 },
        { rule: "class_union", operator: choice("|", "+"), precedence: 1 },
        { rule: "class_subtraction", operator: "-", precedence: 1 },
        { rule: "class_symmetric_difference", operator: "^", precedence: 1 },
      ].map(({ rule, operator, precedence }) => [
        rule,
        ($) =>
          seq(
            field(
              "left",
              precedence === 2 ? $._set_intersection : $._set_expression,
            ),
            repeat($._class_layout),
            operator,
            repeat($._class_layout),
            field(
              "right",
              precedence === 2 ? $._set_unary : $._set_intersection,
            ),
          ),
      ]),
    ),
    _class_layout: ($) =>
      choice(
        alias($._class_whitespace, $.verbose_whitespace),
        $.quote_start,
        $.quote_end,
      ),
    _layout: ($) =>
      choice(
        $.verbose_whitespace,
        $.verbose_comment,
        $.comment_group,
        $.quote_start,
        $.quote_end,
      ),
    verbose_comment: ($) =>
      choice(
        alias($._empty_comment, "#"),
        seq(
          alias($._comment_marker, "#"),
          alias($._comment_body, $.comment_content),
        ),
      ),
    comment_group: ($) => item($, "?", "#", optional($.comment_content)),
    callout: ($) =>
      item(
        $,
        "?C",
        optional(choice(field("number", $.decimal_digits), $.callout_string)),
      ),
    callout_string: ($) =>
      choice(
        ...["`", "'", '"', "^", "%", "#", "$", "{"].map((open) => {
          const close = open === "{" ? "}" : open;
          return seq(
            field("opening", open),
            optional(
              field(
                "content",
                alias(
                  token(
                    repeat1(
                      choice(
                        new RegExp(`[^${close}]`),
                        close + close,
                        prec(1, "\0"),
                      ),
                    ),
                  ),
                  $.callout_content,
                ),
              ),
            ),
            field("closing", close),
          );
        }),
      ),
    control_verb: ($) =>
      item(
        $,
        "*",
        choice(
          seq(
            field(
              "name",
              alias(
                choice("FAIL", "F", "COMMIT", "PRUNE", "SKIP", "THEN"),
                $.verb_name,
              ),
            ),
            optional(seq(":", optional($.verb_argument))),
          ),
          seq(
            optional(field("name", alias("MARK", $.verb_name))),
            ":",
            $.verb_argument,
          ),
        ),
      ),
    _accept_verb: ($) =>
      item(
        $,
        "*",
        field("name", alias("ACCEPT", $.verb_name)),
        optional(seq(":", optional($.verb_argument))),
      ),
    start_option: ($) =>
      item(
        $,
        "*",
        choice(
          field("name", alias($._newline_name, $.option_name)),
          field(
            "name",
            alias(
              choice(
                "UTF",
                "UTF8",
                "UCP",
                "NOTEMPTY",
                "NOTEMPTY_ATSTART",
                "NO_AUTO_POSSESS",
                "NO_DOTSTAR_ANCHOR",
                "NO_JIT",
                "NO_START_OPT",
                "CASELESS_RESTRICT",
                "TURKISH_CASING",
                "BSR_ANYCRLF",
                "BSR_UNICODE",
              ),
              $.option_name,
            ),
          ),
          seq(
            field(
              "name",
              alias(
                choice(
                  "LIMIT_DEPTH",
                  "LIMIT_RECURSION",
                  "LIMIT_HEAP",
                  "LIMIT_MATCH",
                ),
                $.option_name,
              ),
            ),
            "=",
            field("value", $.decimal_digits),
          ),
        ),
      ),
  },
});
