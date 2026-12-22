[
  (literal_character)
  (class_character)
] @string.regexp

[
  (wildcard)
  (character_class_escape)
  (property_name)
  (property_value)
  "\\p"
  "\\P"
] @character.special

[
  (literal_escape)
  (control_escape)
  (backspace_escape)
  (control_character)
  (hexadecimal_digits)
  (octal_digits)
  (unicode_character_name)
  "\\c"
  "\\C-"
  "\\M-"
  "\\0"
  "\\o"
  "\\x"
  "\\u"
  "\\U"
  "\\N"
  "U+"
] @string.escape

(decimal_digits) @number

(_
  group: (decimal_digits) @string.special.symbol)

(backreference
  "\\" @string.special.symbol)

[
  (group_name)
  (callout_name)
  (callout_tag_name)
] @label

[
  (callout_argument)
  (callout_text)
  (directive_argument)
] @string

[
  (directive_name)
  "DEFINE"
  "VERSION"
  "R"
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
] @keyword

[
  (option_name)
  (flag_set)
  "y"
  "g"
  "w"
] @keyword.modifier

[
  "?"
  "?P"
  "?C"
  "*"
  "~"
  "\\g"
  "\\k"
  (quote_start)
  (quote_end)
] @punctuation.special

(absent_function
  "|" @punctuation.special)

[
  ":"
  ","
  "."
  "="
] @punctuation.delimiter

(absent_function
  "|"
  "|" @punctuation.delimiter)

[
  "("
  ")"
  "{"
  "}"
  "<"
  ">"
  "'"
  "["
  "]"
] @punctuation.bracket

[
  (anchor)
  (match_reset)
  "+"
  "-"
  "^"
  "!"
  "<="
  "<!"
  "<*"
  "&&"
  "--"
  "~~"
  "&"
  ">="
] @operator

(alternation
  "|" @operator)

(conditional_group
  "|" @operator)

(branch_reset_group
  "|" @operator)

(quant_amount
  [
    "*"
    "?"
  ] @operator)

(quantifier
  "?" @operator)

(non_atomic_positive_lookahead_assertion
  operator: "*" @operator)

(atomic_group
  ">" @operator)

(positive_lookahead_assertion
  "=" @operator)

(backreference
  "=" @operator)

(subpattern_call
  ">" @operator)

(version_condition
  "=" @operator)

(callout
  [
    "X"
    "<"
    ">"
  ] @operator)

(comment_group
  "#" @comment)

(verbose_comment
  "#" @comment)

(comment_content) @comment

(callout_string
  [
    "`"
    "\""
    "^"
    "%"
    "#"
    "$"
  ] @punctuation.bracket)
