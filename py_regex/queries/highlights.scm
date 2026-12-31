[
  (literal_character)
  (class_character)
] @string.regexp

[
  (wildcard)
  (character_class_escape)
] @character.special

[
  (literal_escape)
  (control_escape)
  (backspace_escape)
  (hexadecimal_digits)
  (octal_digits)
  (unicode_character_name)
  "\\x"
  "\\u"
  "\\U"
  "\\N"
] @string.escape

(group_name) @label

(quantifier
  (decimal_digits) @number)

(flag_set) @keyword.modifier

(comment_content) @comment

(comment_group
  "#" @comment)

(verbose_comment
  "#" @comment)

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
  "<"
] @punctuation.bracket

((group_name)
  .
  ">" @punctuation.bracket)

; Without the leading siblings, only the first opener would be tried.
(ERROR
  [
    _
    (ERROR)
  ]*
  (group_name)
  .
  ">" @punctuation.bracket)

[
  ","
  ":"
] @punctuation.delimiter

"?P" @punctuation.special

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

[
  (start_anchor)
  (end_anchor)
  (anchor_escape)
  (word_boundary_escape)
  "|"
  "^"
  "-"
  "*"
  "+"
  "="
  "!"
  "<="
  "<!"
] @operator

("?"
  .
  ">" @operator)

(ERROR
  [
    _
    (ERROR)
  ]*
  "?"
  .
  ">" @operator)

(ERROR
  [
    _
    (ERROR)
  ]*
  "?"
  .
  "#" @comment)

(quantifier
  "?" @operator)

(octal_escape
  "\\" @string.escape)

(group_id) @string.special.symbol

(ERROR
  [
    _
    (ERROR)
  ]*
  "?"
  .
  "("
  .
  (decimal_digits) @string.special.symbol)

(numeric_backreference
  "\\" @string.special.symbol)
