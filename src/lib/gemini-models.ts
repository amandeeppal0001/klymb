const DEFAULT_MODEL = "gemini-3.8-flash";
const LITE_MODEL = "gemini-3.5-flash-lite";
const STABLE_MODEL = "gemini-2.5-flash";

export function geminiModels() {
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const fallbacks = [primary, STABLE_MODEL, LITE_MODEL, DEFAULT_MODEL];
  return Array.from(new Set(fallbacks));
}
