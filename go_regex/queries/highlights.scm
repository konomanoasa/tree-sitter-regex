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

(decimal_digits) @number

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
  "?"
  "?P"
  (quote_start)
  (quote_end)
] @punctuation.special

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
