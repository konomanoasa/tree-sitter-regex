import data from "./properties.json" with { type: "json" };
import { characterClass, mergeRanges } from "./ranges.js";

const js = data.languages.js_regex.properties;
const pcre2 = data.languages.pcre2.properties;
const rust = data.languages.rs_regex.properties;

function bmpRanges(ranges) {
  return ranges
    .filter(([start]) => start <= 0xffff)
    .map(([start, end]) => [start, Math.min(end, 0xffff)]);
}

function bmpCharacters(ranges) {
  return characterClass(bmpRanges(ranges));
}

const dollar = [0x24, 0x24];
const underscore = [0x5f, 0x5f];

export const jsNameStart = mergeRanges([
  ...bmpRanges(js.ID_Start),
  dollar,
  underscore,
]);
export const jsNameContinue = mergeRanges([
  ...bmpRanges(js.ID_Continue),
  dollar,
]);
const identifierPart = characterClass(jsNameContinue);
export const jsIdentifierPartText = new RegExp(`${identifierPart}+`, "u");
export const jsIdentifierText = new RegExp(
  `${characterClass(jsNameStart)}${identifierPart}*`,
  "u",
);

export const pcre2NameStart = mergeRanges([...pcre2.Letter, underscore]);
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
