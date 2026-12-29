import { readFileSync, writeFileSync } from "node:fs";
import { mergeRanges } from "../unicode/ranges.js";

const output = new URL("../unicode/properties.json", import.meta.url);
const categoryFile = "extracted/DerivedGeneralCategory";
const requests = new Map();

async function readUcd(source, version) {
  const response = await fetch(source, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${source} returned ${response.status}`);
  const text = await response.text();
  const name = source.split("/").at(-1).slice(0, -4);
  const header = `# ${name}-${version}.txt`;
  if (!text.startsWith(header) || !/#\s*EOF$/.test(text.trimEnd()))
    throw new Error(`Invalid or incomplete UCD data from ${source}`);
  return text;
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
    (file) => `https://www.unicode.org/Public/${version}/ucd/${file}.txt`,
  );
  const texts = await Promise.all(
    sources.map((source) => {
      if (!requests.has(source)) requests.set(source, readUcd(source, version));
      return requests.get(source);
    }),
  );
  return { version, sources, properties: properties(...texts) };
}

const check = process.argv[2] === "--check";
if (process.argv.length !== (check ? 3 : 2))
  throw new Error("Usage: node scripts/generate-unicode.js [--check]");

const [js_regex, pcre2, rs_regex] = await Promise.all([
  language("18.0.0", ["DerivedCoreProperties"], (core) => ({
    ID_Continue: propertyRanges(core, /^ID_Continue$/),
    ID_Start: propertyRanges(core, /^ID_Start$/),
  })),
  language("17.0.0", [categoryFile], (categories) => ({
    Decimal_Number: propertyRanges(categories, /^Nd$/),
    Letter: propertyRanges(categories, /^L[a-z]$/),
  })),
  language(
    "18.0.0",
    ["DerivedCoreProperties", "PropList", categoryFile],
    (core, propList, categories) => ({
      Alphabetic: propertyRanges(core, /^Alphabetic$/),
      Number: propertyRanges(categories, /^N[a-z]$/),
      White_Space: propertyRanges(propList, /^White_Space$/),
    }),
  ),
]);
const data = { languages: { js_regex, pcre2, rs_regex } };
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
