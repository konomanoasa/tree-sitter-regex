import { readFileSync, writeFileSync } from "node:fs";
import swiftAlphabetic from "@unicode/unicode-17.0.0/Binary_Property/Alphabetic/code-points.mjs";
import swiftExtendedPictographic from "@unicode/unicode-17.0.0/Binary_Property/Extended_Pictographic/code-points.mjs";
import decimalDigits from "@unicode/unicode-17.0.0/General_Category/Decimal_Number/code-points.mjs";
import letters from "@unicode/unicode-17.0.0/General_Category/Letter/code-points.mjs";
import swiftMark from "@unicode/unicode-17.0.0/General_Category/Mark/code-points.mjs";
import swiftNumber from "@unicode/unicode-17.0.0/General_Category/Number/code-points.mjs";
import swiftGCBControl from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/Control/code-points.mjs";
import swiftGCBExtend from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/Extend/code-points.mjs";
import swiftGCBL from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/L/code-points.mjs";
import swiftGCBLV from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/LV/code-points.mjs";
import swiftGCBLVT from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/LVT/code-points.mjs";
import swiftGCBPrepend from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/Prepend/code-points.mjs";
import swiftGCBRegionalIndicator from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/Regional_Indicator/code-points.mjs";
import swiftGCBSpacingMark from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/SpacingMark/code-points.mjs";
import swiftGCBT from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/T/code-points.mjs";
import swiftGCBV from "@unicode/unicode-17.0.0/Grapheme_Cluster_Break/V/code-points.mjs";
import swiftInCBConsonant from "@unicode/unicode-17.0.0/Indic_Conjunct_Break/Consonant/code-points.mjs";
import swiftInCBExtend from "@unicode/unicode-17.0.0/Indic_Conjunct_Break/Extend/code-points.mjs";
import swiftInCBLinker from "@unicode/unicode-17.0.0/Indic_Conjunct_Break/Linker/code-points.mjs";
import alphabetic from "@unicode/unicode-18.0.0/Binary_Property/Alphabetic/code-points.mjs";
import idContinue from "@unicode/unicode-18.0.0/Binary_Property/ID_Continue/code-points.mjs";
import idStart from "@unicode/unicode-18.0.0/Binary_Property/ID_Start/code-points.mjs";
import whiteSpace from "@unicode/unicode-18.0.0/Binary_Property/White_Space/code-points.mjs";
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
      Number: numbers,
      White_Space: whiteSpace,
    },
  },
  swift_regex: {
    version: "17.0.0",
    file: "UCD.zip",
    properties: {
      Alphabetic: swiftAlphabetic,
      Extended_Pictographic: swiftExtendedPictographic,
      GCB_Control: swiftGCBControl,
      GCB_Extend: swiftGCBExtend,
      GCB_L: swiftGCBL,
      GCB_LV: swiftGCBLV,
      GCB_LVT: swiftGCBLVT,
      GCB_Prepend: swiftGCBPrepend,
      GCB_Regional_Indicator: swiftGCBRegionalIndicator,
      GCB_SpacingMark: swiftGCBSpacingMark,
      GCB_T: swiftGCBT,
      GCB_V: swiftGCBV,
      InCB_Consonant: swiftInCBConsonant,
      InCB_Extend: swiftInCBExtend,
      InCB_Linker: swiftInCBLinker,
      Mark: swiftMark,
      Number: swiftNumber,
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
