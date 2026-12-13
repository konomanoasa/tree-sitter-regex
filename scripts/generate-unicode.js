import { readFileSync, writeFileSync } from "node:fs";
import decimalDigits from "@unicode/unicode-17.0.0/General_Category/Decimal_Number/code-points.mjs";
import letters from "@unicode/unicode-17.0.0/General_Category/Letter/code-points.mjs";
import alphabetic from "@unicode/unicode-18.0.0/Binary_Property/Alphabetic/code-points.mjs";
import idContinue from "@unicode/unicode-18.0.0/Binary_Property/ID_Continue/code-points.mjs";
import idStart from "@unicode/unicode-18.0.0/Binary_Property/ID_Start/code-points.mjs";
import whiteSpace from "@unicode/unicode-18.0.0/Binary_Property/White_Space/code-points.mjs";
import rustLetters from "@unicode/unicode-18.0.0/General_Category/Letter/code-points.mjs";
import numbers from "@unicode/unicode-18.0.0/General_Category/Number/code-points.mjs";

import { propertyRanges } from "../unicode/ranges.js";

const output = new URL("../unicode/properties.json", import.meta.url);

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
    properties: {
      Alphabetic: alphabetic,
      Letter: rustLetters,
      Number: numbers,
      White_Space: whiteSpace,
    },
  },
};

function languageData({ version, file, properties }) {
  return {
    version,
    sources: [`https://www.unicode.org/Public/${version}/ucd/${file}`],
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, points]) => [
        name,
        propertyRanges(points),
      ]),
    ),
  };
}

function generateUnicode() {
  const languages = Object.fromEntries(
    Object.entries(dataSets).map(([name, data]) => [name, languageData(data)]),
  );
  const json = JSON.stringify({ languages }, null, 2).replace(
    /\[\n +([0-9]+),\n +([0-9]+)\n +\]/g,
    "[$1, $2]",
  );
  return `${json}\n`;
}

function main(args) {
  if (args.length > 1 || (args.length && args[0] !== "--check")) {
    throw new Error("Usage: node scripts/generate-unicode.js [--check]");
  }
  const generated = generateUnicode();
  if (args[0] === "--check") {
    if (readFileSync(output, "utf8") !== generated)
      throw new Error(
        "unicode/properties.json is stale. Run npm run generate.",
      );
  } else writeFileSync(output, generated);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
