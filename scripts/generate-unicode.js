import { readFileSync, writeFileSync } from "node:fs";
import { mergeRanges } from "../unicode/ranges.js";

const output = new URL("../unicode/properties.json", import.meta.url);
const requests = new Map();

async function readUcd(source) {
  const response = await fetch(source, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${source} returned ${response.status}`);
  const text = await response.text();
  const name = source.split("/").at(-1).slice(0, -4);
  if (name === "UnicodeData") {
    if (!text.startsWith("0000;") || !/\n10FFFD;[^\n]+$/.test(text.trimEnd()))
      throw new Error(`Invalid or incomplete UCD data from ${source}`);
    return text;
  }
  const [version] = source.match(/\d+\.\d+\.\d+/);
  const header =
    name === "emoji-data" ? "# emoji-data.txt" : `# ${name}-${version}.txt`;
  if (
    !text.startsWith(header) ||
    !/#\s*EOF$/.test(text.trimEnd()) ||
    (name === "emoji-data" &&
      !text.includes(`# Version: ${version.slice(0, -2)}\n`))
  )
    throw new Error(`Invalid or incomplete UCD data from ${source}`);
  return text;
}

function canonicalMappings(text) {
  const rows = [];
  for (const line of text.trimEnd().split("\n")) {
    const [point, , , order, , mapping] = line.split(";");
    const parts = mapping && !mapping.startsWith("<") ? mapping.split(" ") : [];
    if (parts.length > 2)
      throw new Error(`Unexpected canonical mapping for U+${point}`);
    if (Number(order) || parts.length)
      rows.push([
        Number.parseInt(point, 16),
        Number(order),
        ...parts.map((part) => Number.parseInt(part, 16)),
      ]);
  }
  return rows;
}

function propertyRanges(text, property) {
  const pattern = /^([0-9A-F]+)(?:\.\.([0-9A-F]+))?[ \t]*;[ \t]*([^#\r\n]+)/gm;
  const ranges = [];
  for (const [, lo, hi = lo, name] of text.matchAll(pattern)) {
    if (property.test(name.trim()))
      ranges.push([Number.parseInt(lo, 16), Number.parseInt(hi, 16)]);
  }
  if (!ranges.length) throw new Error(`Missing UCD property ${property}`);
  return mergeRanges(ranges);
}

async function language(version, files, properties) {
  const sources = files.map(
    (file) => `https://www.unicode.org/Public/${version}/ucd/${file}`,
  );
  const texts = await Promise.all(
    sources.map((source) => {
      if (!requests.has(source)) requests.set(source, readUcd(source));
      return requests.get(source);
    }),
  );
  const { canonicalMappings, ...ranges } = properties(...texts);
  return { version, sources, properties: ranges, canonicalMappings };
}

const check = process.argv[2] === "--check";
if (process.argv.length !== (check ? 3 : 2))
  throw new Error("Usage: node scripts/generate-unicode.js [--check]");

const [js_regex, pcre2, rs_regex, swift_regex] = await Promise.all([
  language("18.0.0", ["DerivedCoreProperties.txt"], (core) => ({
    ID_Continue: propertyRanges(core, /^ID_Continue$/),
    ID_Start: propertyRanges(core, /^ID_Start$/),
  })),
  language(
    "17.0.0",
    ["extracted/DerivedGeneralCategory.txt"],
    (categories) => ({
      Decimal_Number: propertyRanges(categories, /^Nd$/),
      Letter: propertyRanges(categories, /^L[a-z]$/),
    }),
  ),
  language(
    "18.0.0",
    [
      "DerivedCoreProperties.txt",
      "PropList.txt",
      "extracted/DerivedGeneralCategory.txt",
    ],
    (core, propList, categories) => ({
      Alphabetic: propertyRanges(core, /^Alphabetic$/),
      Number: propertyRanges(categories, /^N[a-z]$/),
      White_Space: propertyRanges(propList, /^White_Space$/),
    }),
  ),
  language(
    "17.0.0",
    [
      "DerivedCoreProperties.txt",
      "auxiliary/GraphemeBreakProperty.txt",
      "emoji/emoji-data.txt",
      "UnicodeData.txt",
      "extracted/DerivedNumericType.txt",
    ],
    (core, breaks, emoji, unicodeData, numeric) => ({
      canonicalMappings: canonicalMappings(unicodeData),
      Alphabetic: propertyRanges(core, /^Alphabetic$/),
      Extended_Pictographic: propertyRanges(emoji, /^Extended_Pictographic$/),
      GCB_Control: propertyRanges(breaks, /^Control$/),
      GCB_Extend: propertyRanges(breaks, /^Extend$/),
      GCB_L: propertyRanges(breaks, /^L$/),
      GCB_LV: propertyRanges(breaks, /^LV$/),
      GCB_LVT: propertyRanges(breaks, /^LVT$/),
      GCB_Prepend: propertyRanges(breaks, /^Prepend$/),
      GCB_Regional_Indicator: propertyRanges(breaks, /^Regional_Indicator$/),
      GCB_SpacingMark: propertyRanges(breaks, /^SpacingMark$/),
      GCB_T: propertyRanges(breaks, /^T$/),
      GCB_V: propertyRanges(breaks, /^V$/),
      InCB_Consonant: propertyRanges(core, /^InCB;\s*Consonant$/),
      InCB_Extend: propertyRanges(core, /^InCB;\s*Extend$/),
      InCB_Linker: propertyRanges(core, /^InCB;\s*Linker$/),
      Numeric_Type: propertyRanges(numeric, /^(Decimal|Digit|Numeric)$/),
    }),
  ),
]);
const data = { languages: { js_regex, pcre2, rs_regex, swift_regex } };
const json = JSON.stringify(data, null, 2).replace(
  /\[\n +([0-9]+(?:,\n +[0-9]+)*)\n +\]/g,
  (_, row) => `[${row.replaceAll(/,\n +/g, ", ")}]`,
);
const generated = `${json}\n`;
if (check) {
  if (readFileSync(output, "utf8") !== generated)
    throw new Error(
      "unicode/properties.json is stale. Run npm run generate:unicode.",
    );
} else writeFileSync(output, generated);
