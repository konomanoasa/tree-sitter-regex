(ordinary_character) @string.regexp

(end_range
  (collating_element_single) @string.regexp)

(collating_symbol
  (collating_element_single) @character.special)

(equivalence_class
  (collating_element_single) @character.special)

(quoted_character) @string.escape

(backreference
  "\\" @string.special.symbol
  group: (group_number) @string.special.symbol)

[
  (class_name)
  (collating_element_multi)
  (meta_character)
] @character.special

(one_char_or_coll_elem_bre
  "." @character.special)

(duplication_count) @number

[
  "\\("
  "\\)"
  "\\{"
  "\\}"
  "["
  "]"
] @punctuation.bracket

"," @punctuation.delimiter

[
  "^"
  "$"
  "*"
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
