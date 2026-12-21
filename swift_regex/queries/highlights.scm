[
  (literal_character)
  (class_character)
] @string.regexp

[
  (perl_class)
  (builtin_class)
  (property_name)
  (class_name)
  "\\p"
  "\\P"
] @character.special

(wildcard
  "." @character.special)

[
  (literal_escape)
  (control_escape)
  (control_character)
  (hex_digits)
  (octal_digits)
  (character_name)
  "\\"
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

(verbose_comment
  "#" @comment)

(comment_text) @comment

[
  (flag_set)
  "y"
] @keyword.modifier

[
  "?"
  "?P"
  "?C"
  "\\g"
  "\\k"
  (quote_start)
  (quote_end)
] @punctuation.special

[
  ":"
  ","
  "="
] @punctuation.delimiter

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
  (word_boundary)
  "|"
  "*"
  "+"
  "-"
  "^"
] @operator

(quantifier
  "?" @operator)

(group_name) @label

(group_number) @string.special.symbol

(numeric_backreference
  "\\" @string.special.symbol)

[
  (group_kind)
  (directive_name)
  "DEFINE"
  "VERSION"
  "R"
] @keyword

(script_run_kind
  _ @keyword)

(option_name
  _ @keyword.modifier)

(limit_name
  _ @keyword.modifier)

[
  (callout_argument)
  (callout_text)
  (directive_argument)
] @string

[
  "!"
  "<="
  "<!"
  "<*"
  "~"
  "&&"
  "--"
  "~~"
  "&"
  ">="
] @operator

(atomic_group
  ">" @operator)

(positive_lookahead_assertion
  "=" @operator)

(backreference
  "=" @operator)

(subpattern_call
  ">" @operator)

(comment_group
  [
    "?"
    "#"
  ] @comment)

(callout_string
  [
    "`"
    "\""
    "^"
    "%"
    "#"
    "$"
  ] @punctuation.bracket)

(callout
  "X" @operator)

(reference_condition
  "." @punctuation.delimiter)

(_
  "*" @punctuation.special
  [
    (group_kind)
    (script_run_kind)
    (option_name)
    (limit_name)
    (directive_name)
    (group_name)
    ":"
  ])
