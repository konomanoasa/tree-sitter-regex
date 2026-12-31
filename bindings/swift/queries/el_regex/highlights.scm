[
  (literal_character)
  (class_character)
] @string.regexp

[
  (wildcard)
  (word_class)
  (class_code)
  "\\s"
  "\\S"
  "\\c"
  "\\C"
] @character.special

(literal_escape) @string.escape

(numbered_capturing_group
  number: (decimal_digits) @number)

; Without the leading siblings, only the first opener would be tried.
(ERROR
  [
    _
    (ERROR)
  ]*
  "\\("
  .
  "?"
  .
  (decimal_digits) @number)

(quantifier
  (decimal_digits) @number)

(ERROR
  [
    _
    (ERROR)
  ]*
  "\\{"
  .
  [
    (decimal_digits)
    ","
  ]*
  .
  (decimal_digits) @number)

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

(":"
  .
  (class_name) @character.special)

(ERROR
  [
    _
    (ERROR)
  ]*
  ":"
  .
  (class_name) @character.special)

("\\("
  .
  "?" @punctuation.special)

(ERROR
  [
    _
    (ERROR)
  ]*
  "\\("
  .
  "?" @punctuation.special)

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
