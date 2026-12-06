export const THEMES = [
  { key: "command", fa: "فرماندهی", swatch: ["#c9a25c", "#1c3a52", "#0e141c"] },
  { key: "midnight", fa: "نیمه‌شب", swatch: ["#a78bfa", "#2563eb", "#0d0b18"] },
  { key: "desert", fa: "صحرا", swatch: ["#d4a373", "#7f5539", "#14110c"] },
  { key: "steel", fa: "فولاد", swatch: ["#67e8f9", "#334155", "#0b1014"] },
] as const;

export type ThemeKey = (typeof THEMES)[number]["key"];

export function applyTheme(key: string): void {
  const valid = THEMES.some((t) => t.key === key) ? key : "command";
  document.documentElement.dataset.theme = valid;
  try { localStorage.setItem("dominion.theme", valid); } catch { /* ignore */ }
}

export function initialTheme(): string {
  try { return localStorage.getItem("dominion.theme") ?? "command"; } catch { return "command"; }
}
