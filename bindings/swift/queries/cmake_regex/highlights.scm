[
  (literal_character)
  (class_character)
] @string.regexp

(wildcard) @character.special

(literal_escape) @string.escape

[
  "("
  ")"
  "["
  "]"
] @punctuation.bracket

[
  (anchor)
  "^"
  "|"
  "-"
  "*"
  "+"
  "?"
] @operator
