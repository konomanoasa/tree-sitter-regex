[
  (literal_character)
  (class_character)
] @string.regexp

[
  (wildcard)
  (perl_class)
  (class_name)
  (property_name)
  "\\p"
  "\\P"
] @character.special

[
  (control_escape)
  (literal_escape)
  (octal_digits)
  (hex_digits)
  "\\"
  "\\x"
] @string.escape

(group_name) @label

(quantifier
  (decimal_digits) @number)

(flag_set) @keyword.modifier

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
  "<"
  ">"
] @punctuation.bracket

[
  ","
  ":"
] @punctuation.delimiter

[
  "?P"
  (quote_start)
  (quote_end)
] @punctuation.special

("("
  .
  (ignored_cr)*
  .
  "?" @punctuation.special)

; Without the leading siblings, only the first opener would be tried.
(ERROR
  [
    _
    (ERROR)
  ]*
  "("
  .
  (ignored_cr)*
  .
  "?" @punctuation.special)

[
  (anchor)
  (word_boundary)
  "^"
  "|"
  "-"
  "*"
  "+"
] @operator

(quantifier
  "?" @operator)
