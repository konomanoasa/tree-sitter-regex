const BRACKET_CHARACTER = new RustRegex(String.raw`[\x01-\x7f&&[^\x5b]]`);
const COLLATING_ELEMENT_SINGLE = new RustRegex(
  String.raw`[\x01-\x7f&&[^\]\x5b-]]`,
);
const CLASS_NAME = /[A-Za-z][A-Za-z0-9]*/;
const DUPLICATION_COUNT = /[0-9]+/;
const ORDINARY_CHARACTER = new RustRegex(
  String.raw`[\x01-\x7f&&[^^.\x5b$()|*+?{\\]]`,
);
const QUOTED_CHARACTER = /\\[.\x5b\]$()|*+?{}\\^]/;

function leading($, name) {
  return alias($[`_leading_${name}`], $[name]);
}

function sourceCharacter($, name) {
  return alias($._source_character, $[name]);
}

function interval($) {
  return seq(
    field("opening", "{"),
    choice(
      field("count", $.duplication_count),
      seq(
        field("minimum", $.duplication_count),
        ",",
        optional(field("maximum", $.duplication_count)),
      ),
    ),
    field("closing", "}"),
  );
}

function levelRules(nested) {
  const name = (rule) => (nested ? `_nested_${rule}` : rule);
  const sequence = nested ? "_nested_ere_sequence" : "_ere_sequence";
  const reference = ($, rule) =>
    nested ? alias($[name(rule)], $[rule]) : $[rule];
  return {
    [name("extended_reg_exp")]: ($) =>
      seq(
        reference($, "ere_branch"),
        repeat(seq("|", reference($, "ere_branch"))),
      ),
    [name("ere_branch")]: ($) => $[sequence],
    [sequence]: ($) =>
      choice(
        reference($, "ere_expression"),
        seq($[sequence], reference($, "ere_expression")),
      ),
    [name("ere_expression")]: ($) =>
      seq(
        choice(
          field("operand", reference($, "one_char_or_coll_elem_ere")),
          "^",
          "$",
          seq(
            field("opening", "("),
            optional(
              field(
                "body",
                alias($._nested_extended_reg_exp, $.extended_reg_exp),
              ),
            ),
            field("closing", ")"),
          ),
        ),
        repeat(field("quantifier", $.ere_dupl_symbol)),
      ),
    [name("one_char_or_coll_elem_ere")]: ($) =>
      choice(
        $.ordinary_character,
        ...(nested ? [] : [alias(")", $.ordinary_character)]),
        sourceCharacter($, "ordinary_character"),
        $.quoted_character,
        ".",
        $.bracket_expression,
      ),
  };
}

function expressionTermRules(first) {
  const name = (rule) => (first ? `_leading_${rule}` : rule);
  const reference = ($, rule) => (first ? leading($, rule) : $[rule]);
  return {
    [name("expression_term")]: ($) =>
      choice(
        reference($, "single_expression"),
        reference($, "range_expression"),
      ),
    [name("single_expression")]: ($) =>
      choice(reference($, "end_range"), $.character_class, $.equivalence_class),
    [name("range_expression")]: ($) =>
      seq(reference($, "start_range"), field("end", choice($.end_range, "-"))),
    [name("start_range")]: ($) =>
      seq(field("start", reference($, "end_range")), field("operator", "-")),
    [name("end_range")]: ($) =>
      choice(
        first
          ? alias($._leading_bracket_character, $.collating_element_single)
          : $.collating_element_single,
        sourceCharacter($, "collating_element_single"),
        alias($._bracket_open_character, $.collating_element_single),
        $.collating_symbol,
      ),
  };
}

export default grammar({
  name: "posix_ere",

  extras: () => [],

  externals: ($) => [
    $._collating_symbol_single,
    $._collating_symbol_multi,
    $._collating_symbol_meta,
    $._equivalence_class_single,
    $._equivalence_class_multi,
    $._source_character,
    $._bracket_open_character,
    $._trailing_bracket_hyphen,
    $._error_sentinel,
  ],

  rules: {
    ...levelRules(false),
    ...levelRules(true),
    ere_dupl_symbol: ($) =>
      prec.right(
        seq(
          choice(field("operator", choice("*", "+", "?")), interval($)),
          optional(field("modifier", alias("?", $.repetition_modifier))),
        ),
      ),
    ordinary_character: () => ORDINARY_CHARACTER,
    quoted_character: () => QUOTED_CHARACTER,
    duplication_count: () => DUPLICATION_COUNT,

    bracket_expression: ($) =>
      seq(
        field("opening", "["),
        choice($.matching_list, $.nonmatching_list),
        field("closing", "]"),
      ),
    matching_list: ($) => $.bracket_list,
    nonmatching_list: ($) => seq("^", $.bracket_list),
    bracket_list: ($) =>
      seq($.follow_list, optional(alias($._trailing_bracket_hyphen, "-"))),
    follow_list: ($) =>
      seq(leading($, "expression_term"), repeat($.expression_term)),
    ...expressionTermRules(false),
    ...expressionTermRules(true),
    _leading_bracket_character: () => BRACKET_CHARACTER,

    collating_symbol: ($) =>
      seq(
        "[",
        ".",
        field(
          "element",
          choice(
            alias($._collating_symbol_single, $.collating_element_single),
            alias($._collating_symbol_multi, $.collating_element_multi),
            alias($._collating_symbol_meta, $.meta_character),
          ),
        ),
        ".",
        "]",
      ),
    equivalence_class: ($) =>
      seq(
        "[",
        "=",
        field(
          "element",
          choice(
            alias($._equivalence_class_single, $.collating_element_single),
            alias($._equivalence_class_multi, $.collating_element_multi),
          ),
        ),
        "=",
        "]",
      ),
    character_class: ($) =>
      seq("[", ":", field("name", $.class_name), ":", "]"),
    class_name: () => CLASS_NAME,
    collating_element_single: () => COLLATING_ELEMENT_SINGLE,
  },
});
