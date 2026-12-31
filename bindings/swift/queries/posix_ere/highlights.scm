(ordinary_character) @string.regexp

(end_range
  (collating_element_single) @string.regexp)

(collating_symbol
  (collating_element_single) @character.special)

(equivalence_class
  (collating_element_single) @character.special)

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
  ]
  .
  (collating_element_single) @character.special)

(quoted_character) @string.escape

[
  (collating_element_multi)
  (meta_character)
] @character.special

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

(one_char_or_coll_elem_ere
  "." @character.special)

(duplication_count) @number

(ere_dupl_symbol
  modifier: (repetition_modifier) @operator)

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

"," @punctuation.delimiter

[
  "|"
  "^"
  "$"
  "*"
  "+"
  "?"
] @operator

(start_range
  "-" @operator)

(range_expression
  "-" @string.regexp)

(bracket_list
  "-" @string.regexp)

(collating_symbol
  "." @punctuation.delimiter)

(equivalence_class
  "=" @punctuation.delimiter)

(character_class
  ":" @punctuation.delimiter)

(ERROR
  [
    _
    (ERROR)
  ]*
  (class_name)
  .
  ":" @punctuation.delimiter)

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
    ":"
  ] @punctuation.delimiter)
