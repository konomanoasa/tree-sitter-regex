import { readFileSync, writeFileSync } from "node:fs";
import swiftAlphabetic from "@unicode/unicode-17.0.0/Binary_Property/Alphabetic/code-points.mjs";
import swiftExtendedPictographic from "@unicode/unicode-17.0.0/Binary_Property/Extended_Pictographic/code-points.mjs";
import decimalDigits from "@unicode/unicode-17.0.0/General_Category/Decimal_Number/code-points.mjs";
import letters from "@unicode/unicode-17.0.0/General_Category/Letter/code-points.mjs";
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

// Unicode 17.0.0, extracted/DerivedNumericType.txt entries outside General_Category=Number.
const numericLetters = [
  0x3405, 0x3483, 0x382a, 0x3b4d, 0x4e00, 0x4e03, 0x4e07, 0x4e09, 0x4e24,
  0x4e5d, 0x4e8c, 0x4e94, 0x4e96, 0x4eac, 0x4ebf, 0x4ec0, 0x4edf, 0x4ee8,
  0x4f0d, 0x4f70, 0x4fe9, 0x5006, 0x5104, 0x5146, 0x5169, 0x516b, 0x516d,
  0x5341, 0x5343, 0x5344, 0x5345, 0x534c, 0x53c1, 0x53c2, 0x53c3, 0x53c4,
  0x56db, 0x58f1, 0x58f9, 0x5e7a, 0x5efe, 0x5eff, 0x5f0c, 0x5f0d, 0x5f0e,
  0x5f10, 0x62d0, 0x62fe, 0x634c, 0x67d2, 0x6d1e, 0x6f06, 0x7396, 0x767e,
  0x7695, 0x79ed, 0x8086, 0x842c, 0x8cae, 0x8cb3, 0x8d30, 0x920e, 0x94a9,
  0x9621, 0x9646, 0x964c, 0x9678, 0x96f6, 0xf96b, 0xf973, 0xf978, 0xf9b2,
  0xf9d1, 0xf9d3, 0xf9fd, 0x12038, 0x12039, 0x12079, 0x12226, 0x1222b, 0x1230b,
  0x1230d, 0x12399, 0x20001, 0x20064, 0x200e2, 0x20121, 0x2092a, 0x20983,
  0x2098c, 0x2099c, 0x20aea, 0x20afd, 0x20b19, 0x22390, 0x22998, 0x23b1b,
  0x2626d, 0x2f890,
];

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
      Numeric_Type: [...swiftNumber, ...numericLetters],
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
