import data from "./properties.json" with { type: "json" };
import { characterClass } from "./ranges.js";

const js = data.languages.js_regex.properties;
const pcre2 = data.languages.pcre2.properties;
const rust = data.languages.rs_regex.properties;

function regexIdentifierCharacters(ranges) {
  return String.raw`[${characterClass(ranges)}&&[\u{0}-\u{ffff}]]`;
}

export const jsIdentifierStart = regexIdentifierCharacters(js.ID_Start);
export const jsIdentifierContinue = regexIdentifierCharacters(js.ID_Continue);

const letter = characterClass(pcre2.Letter);
const digit = characterClass(pcre2.Decimal_Number);
export const pcre2GroupName = new RegExp(
  `(?:_|${letter})(?:_|${letter}|${digit})*`,
  "u",
);

const alphabetic = characterClass(rust.Alphabetic);
const numeric = characterClass(rust.Number);
export const rustGroupName = new RegExp(
  `(?:_|${alphabetic})(?:[_.\\x5b\\x5d]|${alphabetic}|${numeric})*`,
  "u",
);
export const rustLetter = new RegExp(characterClass(rust.Letter), "u");
export const rustWhiteSpace = rust.White_Space;
