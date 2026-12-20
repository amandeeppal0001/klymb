const DEFAULT_MODEL = "gemini-3.8-flash";
const LITE_MODEL = "gemini-3.5-flash-lite";

export function geminiModels() {
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  return [primary, primary === LITE_MODEL ? DEFAULT_MODEL : LITE_MODEL];
}
