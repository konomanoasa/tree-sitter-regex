[
  (literal_character)
  (class_character)
] @string.regexp

[
  (character_class_escape)
  (property_escape)
  (property_name)
  (property_value)
  (class_name)
] @character.special

(wildcard
  "." @character.special)

[
  (literal_escape)
  (control_escape)
  (backspace_escape)
  (hexadecimal_digits)
  (octal_digits)
  "\\x"
  "\\N"
  "\\o"
  "\\c"
  "U+"
] @string.escape

[
  (condition_name)
  (verb_argument)
] @label

[
  (named_capturing_group
    (group_name) @label)
  (conditional_group
    (group_name) @label)
  (recursion_condition
    (group_name) @label)
  (backreference
    (group_name) @label)
  (subroutine_call
    (group_name) @label)
  (group_list
    (group_name) @label)
  (ERROR
    [
      _
      (ERROR)
    ]*
    [
      "<"
      "'"
      "{"
      "="
      ">"
      "&"
    ]
    .
    (group_name) @label)
]

[
  (quantifier
    (decimal_digits) @number)
  (version_condition
    (decimal_digits) @number)
  (start_option
    (decimal_digits) @number)
  (callout
    (decimal_digits) @number)
]

; Without the leading siblings, only the first opener would be tried.
(ERROR
  [
    _
    (ERROR)
  ]*
  [
    "?C"
    (option_name)
    "VERSION"
  ]
  .
  [
    "="
    ">="
    (decimal_digits)
    "."
  ]*
  .
  (decimal_digits) @number)

[
  (flag_set)
  (option_name)
] @keyword.modifier

[
  (verb_name)
  (define_condition)
  "atomic"
  "pla"
  "positive_lookahead"
  "nla"
  "negative_lookahead"
  "plb"
  "positive_lookbehind"
  "nlb"
  "negative_lookbehind"
  "napla"
  "non_atomic_positive_lookahead"
  "naplb"
  "non_atomic_positive_lookbehind"
  "sr"
  "script_run"
  "asr"
  "atomic_script_run"
  "scs"
  "scan_substring"
  "VERSION"
  "R"
] @keyword

(comment_content) @comment

(callout_content) @string

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
  "<"
  "'"
  "\""
  "`"
  "%"
] @punctuation.bracket

(_
  [
    (group_name)
    (group_number)
  ]
  .
  ">" @punctuation.bracket)

(ERROR
  [
    _
    (ERROR)
  ]*
  [
    (group_name)
    (group_number)
  ]
  .
  ">" @punctuation.bracket)

[
  ","
  ":"
] @punctuation.delimiter

[
  (quote_start)
  (quote_end)
  "?P"
  "?C"
  "\\g"
  "\\k"
] @punctuation.special

("("
  .
  [
    "?"
    "*"
  ] @punctuation.special)

(ERROR
  [
    _
    (ERROR)
  ]*
  "("
  .
  [
    "?"
    "*"
  ] @punctuation.special)

(assertion_condition
  .
  [
    "?"
    "*"
  ] @punctuation.special)

[
  (anchor_escape)
  (word_boundary_escape)
  (match_reset)
  "|"
  "^"
  "$"
  "-"
  "+"
  "!"
  "<="
  "<!"
  "<*"
  ">="
  "&"
] @operator

(_
  [
    "?"
    "?P"
    "VERSION"
  ]
  .
  "=" @operator)

(ERROR
  [
    _
    (ERROR)
  ]*
  [
    "?"
    "?P"
    "VERSION"
  ]
  .
  "=" @operator)

; Anchoring avoids a pending match per open group.
(atomic_group
  .
  ">" @operator)

(ERROR
  [
    _
    (ERROR)
  ]*
  [
    "?"
    "?P"
  ]
  .
  ">" @operator)

(subroutine_call
  "?P"
  ">" @operator)

(quantifier
  [
    "*"
    "?"
  ] @operator)

(non_atomic_lookahead_assertion
  .
  "?"
  .
  "*" @operator)

(numeric_backreference
  [
    "\\"
    (group_number
      !sign)
  ] @string.special.symbol)

(octal_escape
  "\\" @string.escape)

(control_character_escape
  (control_character) @string.escape)

(backreference
  (group_number
    !sign) @string.special.symbol)

(conditional_group
  condition: (group_number
    !sign) @string.special.symbol)

(ERROR
  [
    _
    (ERROR)
  ]*
  "?"
  .
  "("
  .
  (decimal_digits) @string.special.symbol)

(subroutine_call
  (group_number
    !sign) @label)

(group_list
  (group_number
    !sign) @label)

(ERROR
  [
    _
    (ERROR)
  ]*
  (group_number
    !sign) @label)

[
  (backreference
    (group_number
      (decimal_digits) @string.special.symbol))
  (conditional_group
    condition: (group_number
      (decimal_digits) @string.special.symbol))
]

[
  (subroutine_call
    (group_number
      (decimal_digits) @label))
  (group_list
    (group_number
      (decimal_digits) @label))
]

(ERROR
  [
    _
    (ERROR)
  ]*
  "?C"
  .
  [
    "^"
    "$"
    "#"
  ] @punctuation.bracket)

(callout_string
  [
    "^"
    "$"
    "#"
  ] @punctuation.bracket)

(comment_group
  "#" @comment)

(ERROR
  [
    _
    (ERROR)
  ]*
  "?"
  .
  "#" @comment)

(verbose_comment
  "#" @comment)

(word_boundary_assertion
  [
    "["
    "]"
    ":"
    "<"
    ">"
  ] @operator)

(start_option
  "=" @punctuation.delimiter)

(version_condition
  "." @punctuation.delimiter)

(unicode_property
  "=" @punctuation.delimiter)

(ERROR
  [
    _
    (ERROR)
  ]*
  [
    (option_name)
    (property_name)
  ]
  .
  "=" @punctuation.delimiter)

(ERROR
  [
    _
    (ERROR)
  ]*
  "VERSION"
  .
  [
    "="
    ">="
  ]
  .
  (decimal_digits)
  .
  "." @punctuation.delimiter)
