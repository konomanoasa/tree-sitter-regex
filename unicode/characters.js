import data from "./properties.json" with { type: "json" };
import { characterClass } from "./ranges.js";

const js = data.languages.js_regex.properties;
const pcre2 = data.languages.pcre2.properties;
const rust = data.languages.rs_regex.properties;

function bmpCharacters(ranges) {
  return characterClass(
    ranges
      .filter(([start]) => start <= 0xffff)
      .map(([start, end]) => [start, Math.min(end, 0xffff)]),
  );
}

export const jsIdentifierStart = bmpCharacters(js.ID_Start);
export const jsIdentifierContinue = bmpCharacters(js.ID_Continue);

export const pcre2NameStart = [...pcre2.Letter, [0x5f, 0x5f]].sort(
  ([a], [b]) => a - b,
);
export const pcre2NameDigits = pcre2.Decimal_Number;
const nameStart = bmpCharacters(pcre2NameStart);
export const pcre2GroupName = new RegExp(
  `${nameStart}(?:${nameStart}|${bmpCharacters(pcre2NameDigits)})*`,
  "u",
);

export const rustNameLetters = rust.Alphabetic;
export const rustNameNumbers = rust.Number;
const alphabetic = bmpCharacters(rustNameLetters);
const numeric = bmpCharacters(rustNameNumbers);
export const rustGroupName = new RegExp(
  `(?:_|${alphabetic})(?:[_.\\x5b\\x5d]|${alphabetic}|${numeric})*`,
  "u",
);
export const rustWhiteSpace = rust.White_Space;

export const swiftCanonicalMappings =
  data.languages.swift_regex.canonicalMappings;
export const swiftCharacterRanges = Object.entries(
  data.languages.swift_regex.properties,
);
