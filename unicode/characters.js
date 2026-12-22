import data from "./properties.json" with { type: "json" };
import { characterClass } from "./ranges.js";

function bmpCharacters(ranges) {
  return characterClass(
    ranges
      .filter(([start]) => start <= 0xffff)
      .map(([start, end]) => [start, Math.min(end, 0xffff)]),
  );
}

export const jsIdentifierStart = bmpCharacters(data.properties.ID_Start);
export const jsIdentifierContinue = bmpCharacters(data.properties.ID_Continue);

export const rustNameLetters = data.properties.Alphabetic;
export const rustNameNumbers = data.properties.Number;
const alphabetic = bmpCharacters(rustNameLetters);
const numeric = bmpCharacters(rustNameNumbers);
export const rustGroupName = new RegExp(
  `(?:_|${alphabetic})(?:[_.\\x5b\\x5d]|${alphabetic}|${numeric})*`,
  "u",
);
export const rustWhiteSpace = data.properties.White_Space;
