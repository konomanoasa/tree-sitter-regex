[
  (literal_character)
  (class_character)
] @string.regexp

[
  (wildcard)
  (word_class)
  (class_name)
  (class_code)
  "\\s"
  "\\S"
  "\\c"
  "\\C"
] @character.special

(literal_escape) @string.escape

(decimal_digits) @number

[
  "\\("
  "\\)"
  "["
  "]"
  "\\{"
  "\\}"
] @punctuation.bracket

[
  ","
  ":"
] @punctuation.delimiter

"?" @punctuation.special

[
  (anchor)
  (word_boundary)
  (symbol_boundary)
  "\\|"
  "^"
  "-"
  "*"
  "+"
] @operator

(quantifier
  "?" @operator)

(backreference
  "\\" @string.special.symbol
  (decimal_digits) @string.special.symbol)
