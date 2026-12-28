// Converts between JSON setting values and the DM-style text the editor shows
// (TRUE, 10, /datum/foo). The mapping is lossless, so a setting the user never
// touched is written back exactly as it was read.

export type JsonVal = string | number | boolean | null | JsonVal[] | { [k: string]: JsonVal };

const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function isScalar(v: JsonVal): v is string | number | boolean | null {
  return v === null || typeof v !== "object";
}

/** True when bare text would be read back as something other than this string. */
function needsQuotes(s: string): boolean {
  return (
    s === "" ||
    s === "TRUE" ||
    s === "FALSE" ||
    s === "null" ||
    NUMBER_RE.test(s) ||
    s !== s.trim() ||
    s.includes(",") ||
    /^["{[]/.test(s)
  );
}

function encodeScalar(v: string | number | boolean | null): string {
  if (v === true) return "TRUE";
  if (v === false) return "FALSE";
  if (v === null) return "null";
  if (typeof v === "number") return String(v);
  return needsQuotes(v) ? JSON.stringify(v) : v;
}

function decodeScalar(text: string): JsonVal {
  if (text === "TRUE") return true;
  if (text === "FALSE") return false;
  if (text === "null") return null;
  if (NUMBER_RE.test(text)) return Number(text);
  if (/^["{[]/.test(text)) {
    try {
      return JSON.parse(text) as JsonVal;
    } catch {
      // Half-typed JSON is kept as the text it is.
    }
  }
  return text;
}

/** JSON value -> editor text. Lists of plain values become string lists. */
export function encodeValue(v: JsonVal): string | string[] {
  if (Array.isArray(v)) {
    return v.every(isScalar) ? v.map(encodeScalar) : JSON.stringify(v);
  }
  if (v !== null && typeof v === "object") return JSON.stringify(v);
  return encodeScalar(v);
}

/** Editor text -> JSON value. Inverse of encodeValue. */
export function decodeValue(v: string | string[]): JsonVal {
  return Array.isArray(v) ? v.map(decodeScalar) : decodeScalar(v);
}

/**
 * Turns what the user typed in a settings field into editor text. A comma
 * makes a list, unless the text is quoted or is JSON.
 */
export function parseFieldText(raw: string): string | string[] {
  const text = raw.trim();
  if (/^["{[]/.test(text) || !text.includes(",")) return text;
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
