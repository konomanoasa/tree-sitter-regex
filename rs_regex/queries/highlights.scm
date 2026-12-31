[
  (literal_character)
  (class_character)
] @string.regexp

[
  (wildcard)
  (perl_class)
  (class_name)
  (property_text)
  "\\p"
  "\\P"
] @character.special

[
  (control_escape)
  (literal_escape)
  (hex_digits)
  "\\x"
  "\\u"
  "\\U"
] @string.escape

(group_name) @label

(decimal_number
  (decimal_digits) @number)

(flag_set) @keyword.modifier

(verbose_comment
  "#" @comment)

(comment_text) @comment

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
  "="
  "!"
  "!="
] @punctuation.delimiter

"?P" @punctuation.special

("("
  .
  [
    (verbose_whitespace)
    (verbose_comment)
  ]*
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
  [
    (verbose_whitespace)
    (verbose_comment)
  ]*
  .
  "?" @punctuation.special)

[
  (anchor)
  (boundary_text)
  "\\b"
  "\\B"
  "\\<"
  "\\>"
  "|"
  "^"
  "-"
  "*"
  "+"
  "&&"
  "--"
  "~~"
] @operator

(quantifier
  "?" @operator)
