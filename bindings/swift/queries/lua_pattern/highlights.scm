[
  (literal_character)
  (set_character)
  (balance_character)
] @string.regexp

[
  (wildcard)
  (predefined_class)
] @character.special

(literal_escape) @string.escape

[
  (start_anchor)
  (end_anchor)
  "^"
  "*"
  "+"
  "-"
  "?"
  "%f"
] @operator

[
  "("
  ")"
  "["
  "]"
] @punctuation.bracket

"%b" @punctuation.special

[
  "%"
  (capture_index)
] @string.special.symbol
