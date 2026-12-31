(source_character) @string.regexp

"." @character.special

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
  ":"
  ","
] @punctuation.delimiter

[
  "|"
  "^"
  "$"
  "\\b"
  "\\B"
  "*"
  "+"
  "="
  "!"
  "<="
  "<!"
] @operator

("("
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
  "?" @punctuation.special)

("("
  .
  (ERROR
    .
    "?" @punctuation.special))

(group_specifier
  "?" @punctuation.special)

(_
  operator: "-" @operator)

(extended_atom
  "-" @operator)

(ERROR
  [
    _
    (ERROR)
  ]*
  [
    "?"
    (regular_expression_modifiers)
  ]
  .
  "-" @operator)

(quantifier_prefix
  (decimal_digits) @number)

(invalid_braced_quantifier
  (decimal_digits) @number)

(decimal_escape
  "\\" @string.special.symbol
  group: (decimal_digits) @string.special.symbol)

(regular_expression_modifiers) @keyword.modifier

(identifier_text) @label

[
  "\\u"
  "\\x"
  "\\c"
  "\\0"
  (ascii_letter)
  (control_escape)
  (hex_digits)
  (hex4_digits)
  (octal_digits)
  (source_character_identity_escape)
  (class_control_letter)
] @string.escape

(legacy_octal_escape_sequence
  "\\" @string.escape)

(class_escape
  "\\b" @string.escape)

(extended_atom
  .
  "\\" @string.regexp)

(class_atom_no_dash
  "\\" @string.regexp)

(character_class_escape) @character.special

"\\k" @punctuation.special

(quantifier_prefix
  "?" @operator)

(quantifier
  "?" @operator)

(class_atom
  "-" @string.regexp)
