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

/** Splits on the commas that are outside double quotes. */
function splitListText(text: string): string[] {
  const items: string[] = [];
  let item = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === "\\") {
      item += ch + (text[++i] ?? "");
    } else if (ch === "," && !quoted) {
      items.push(item);
      item = "";
    } else {
      if (ch === '"') quoted = !quoted;
      item += ch;
    }
  }
  items.push(item);
  return items.map((s) => s.trim()).filter(Boolean);
}

/** List editor text -> what its settings field shows. */
export function listFieldText(items: string[]): string {
  return items.join(", ");
}

/**
 * Turns what the user typed in a settings field into editor text. A comma
 * outside quotes makes a list. The field of a list setting always gives a
 * list, so one item is not saved as a plain string.
 */
export function parseFieldText(raw: string, isList = false): string | string[] {
  const text = raw.trim();
  if (isList) {
    if (text.startsWith("[")) {
      try {
        const parsed = JSON.parse(text) as JsonVal;
        if (Array.isArray(parsed)) return encodeValue(parsed);
      } catch {
        // Not JSON, or not finished: read it as comma-separated items.
      }
    }
    return splitListText(text);
  }
  if (/^[{[]/.test(text) || !text.includes(",")) return text;
  const items = splitListText(text);
  return items.length > 1 ? items : text;
}
