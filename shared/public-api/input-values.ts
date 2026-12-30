export function decimalInput(raw: string): number | string {
  const text = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return text;
  const value = Number(text);
  return Number.isFinite(value) ? value : text;
}

export function booleanInput(raw: string): boolean | string {
  const text = raw.trim();
  switch (text.toLowerCase()) {
    case "true": return true;
    case "false": return false;
    default: return text;
  }
}
