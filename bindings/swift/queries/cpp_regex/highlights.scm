(source_character) @string.regexp

(class_atom
  "-" @string.regexp)

(atom
  "." @character.special)

[
  (class_name)
  (character_class_escape)
] @character.special

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

[
  ":"
  ","
] @punctuation.delimiter

(class_atom_collating_element
  "." @punctuation.delimiter)

(class_atom_equivalence
  "=" @punctuation.delimiter)

; Without the leading siblings, only the first opener would be tried.
(ERROR
  [
    _
    (ERROR)
  ]*
  "["
  .
  [
    "."
    "="
  ] @punctuation.delimiter)

("("
  .
  "?" @punctuation.special)

(ERROR
  [
    _
    (ERROR)
  ]*
  "("
  .
  "?" @punctuation.special)

("("
  .
  (ERROR
    .
    "?" @punctuation.special))

("?"
  .
  "=" @operator)

(ERROR
  [
    _
    (ERROR)
  ]*
  "?"
  .
  "=" @operator)

[
  "|"
  "^"
  "$"
  "\\B"
  "*"
  "+"
  "!"
] @operator

(assertion
  "\\b" @operator)

(_
  operator: "-" @operator)

(quantifier_prefix
  "?" @operator)

(quantifier
  "?" @operator)

(quantifier_prefix
  (decimal_digits) @number)

(ERROR
  [
    _
    (ERROR)
  ]*
  "{"
  .
  [
    (decimal_digits)
    ","
  ]*
  .
  (decimal_digits) @number)

(decimal_escape
  "\\" @string.special.symbol
  group: (decimal_digits) @string.special.symbol)

(class_escape
  "\\b" @string.escape)

(character_escape
  (control_letter) @string.escape)

[
  "\\u"
  "\\x"
  "\\c"
  "\\0"
  (control_escape)
  (hex_digits)
  (hex4_digits)
  (identity_escape)
] @string.escape
