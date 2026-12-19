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

export const pcre2NameStart = [...pcre2.Letter, [0x5f, 0x5f]].sort(
  ([a], [b]) => a - b,
);
export const pcre2NameDigits = pcre2.Decimal_Number;
const nameStart = characterClass(pcre2NameStart);
export const pcre2GroupName = new RegExp(
  `${nameStart}(?:${nameStart}|${characterClass(pcre2NameDigits)})*`,
  "u",
);

const alphabetic = characterClass(rust.Alphabetic);
const numeric = characterClass(rust.Number);
export const rustGroupName = new RegExp(
  `(?:_|${alphabetic})(?:[_.\\x5b\\x5d]|${alphabetic}|${numeric})*`,
  "u",
);
export const rustWhiteSpace = rust.White_Space;

const swift = data.languages.swift_regex.properties;
export const swiftGraphemeRanges = Object.entries(swift).filter(
  ([key]) =>
    key.startsWith("GCB_") ||
    key.startsWith("InCB_") ||
    key === "Extended_Pictographic",
);

const swiftAlphabetic = characterClass(swift.Alphabetic);
const swiftNumber = characterClass(swift.Number);
const swiftMark = characterClass(swift.Mark);
export const swiftGroupName = `[_[${swiftAlphabetic}--[${swiftNumber}${swiftMark}]]][_${swiftAlphabetic}${swiftNumber}${swiftMark}]*`;
