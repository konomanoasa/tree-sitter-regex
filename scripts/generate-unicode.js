import { readFileSync, writeFileSync } from "node:fs";
import decimalDigits from "@unicode/unicode-17.0.0/General_Category/Decimal_Number/code-points.mjs";
import letters from "@unicode/unicode-17.0.0/General_Category/Letter/code-points.mjs";
import alphabetic from "@unicode/unicode-18.0.0/Binary_Property/Alphabetic/code-points.mjs";
import idContinue from "@unicode/unicode-18.0.0/Binary_Property/ID_Continue/code-points.mjs";
import idStart from "@unicode/unicode-18.0.0/Binary_Property/ID_Start/code-points.mjs";
import rustLetters from "@unicode/unicode-18.0.0/General_Category/Letter/code-points.mjs";
import numbers from "@unicode/unicode-18.0.0/General_Category/Number/code-points.mjs";
import { characterClass } from "../unicode/ranges.js";

const dataSets = {
  js_regex: {
    version: "18.0.0",
    file: "DerivedCoreProperties.txt",
    properties: { ID_Continue: idContinue, ID_Start: idStart },
  },
  pcre2: {
    version: "17.0.0",
    file: "UnicodeData.txt",
    properties: { Decimal_Number: decimalDigits, Letter: letters },
  },
  rs_regex: {
    version: "18.0.0",
    file: "UCD.zip",
    properties: { Alphabetic: alphabetic, Number: numbers },
  },
};

function propertyRanges(codePoints) {
  const ranges = [];
  for (const codePoint of codePoints.toSorted((left, right) => left - right)) {
    const previous = ranges.at(-1);
    if (previous && codePoint === previous[1] + 1) previous[1] = codePoint;
    else ranges.push([codePoint, codePoint]);
  }
  return ranges;
}

function generateUnicode({ version, file, properties }) {
  const data = {
    version,
    source: `https://www.unicode.org/Public/${version}/ucd/${file}`,
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, points]) => [
        name,
        propertyRanges(points),
      ]),
    ),
  };
  const json = JSON.stringify(data, null, 2).replace(
    /\[\n +([0-9]+),\n +([0-9]+)\n +\]/g,
    "[$1, $2]",
  );
  return `${json}\n`;
}

function writeOrCheck(file, generated, check) {
  const path = new URL(`../${file}`, import.meta.url);
  if (!check) writeFileSync(path, generated);
  else if (readFileSync(path, "utf8") !== generated) {
    throw new Error(`${file} is stale. Run npm run generate.`);
  }
}

function main(args) {
  if (args.length > 1 || (args.length && args[0] !== "--check")) {
    throw new Error("Usage: node scripts/generate-unicode.js [--check]");
  }
  const check = args[0] === "--check";
  for (const [name, dataSet] of Object.entries(dataSets)) {
    writeOrCheck(`unicode/${name}.json`, generateUnicode(dataSet), check);
  }
  writeOrCheck(
    "rs_regex/letter.txt",
    `${characterClass(propertyRanges(rustLetters))}\n`,
    check,
  );
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
