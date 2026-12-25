/** The web link a clip consists of, if that is all it is. */
export function linkIn(content: string): string | null {
  const text = content.trim();
  if (!/^https?:\/\/\S+$/i.test(text) || !URL.canParse(text)) return null;
  return text;
}

const NUMBER = String.raw`\s*[\d.]+(?:%|deg)?\s*`;
const COLOR = new RegExp(
  String.raw`^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:rgb|hsl)a?\(${NUMBER}(?:[,\s]${NUMBER}){2}(?:[,/]${NUMBER})?\))$`,
  "i",
);

/** The CSS color a clip consists of, if that is all it is. */
export function colorIn(content: string): string | null {
  const text = content.trim();
  return COLOR.test(text) ? text : null;
}
