/** Comparing and ranking names. */
import { createHash } from "node:crypto";

/** Lower case, no accents, single spaces between words. */
export function fold(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Ranks a title against a query; null when a query word is in none of its names. */
export function searchScore(query: string, names: string[], position = 0): number | null {
  const wanted = fold(query);
  if (!wanted) return null;
  const folded = names.map(fold);
  const words = folded.flatMap((name) => name.split(" "));
  if (!wanted.split(" ").every((token) => words.some((word) => word.startsWith(token)))) return null;
  const best = Math.max(
    ...folded.map((name) =>
      name === wanted ? 1000 : name.startsWith(`${wanted} `) ? 700 : name.startsWith(wanted) ? 600 : 400,
    ),
  );
  return best - Math.min(position, 50) * 4;
}

export const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

/** A name for addresses: ASCII letters, digits and dashes. */
export function slugOf(title: string, year?: string): string {
  const folded = fold(title);
  const plain = folded.replace(/[^a-z0-9 ]/g, "").trim();
  // Letters were lost, so two different names could end up the same.
  const lost = plain !== folded || plain.length > 120;
  const parts = [plain.slice(0, 120).trim().replace(/ +/g, "-"), year, lost ? sha256(folded).slice(0, 8) : undefined];
  return parts.filter(Boolean).join("-") || "untitled";
}

const LANGUAGES: Record<string, string> = {
  czech: "Czech", cz: "Czech", cs: "Czech", ces: "Czech", cze: "Czech", "cz titulky": "Czech",
  slovak: "Slovak", sk: "Slovak", slk: "Slovak", slo: "Slovak", "sk titulky": "Slovak",
  czsk: "Czech/Slovak", "cz/sk": "Czech/Slovak", "cz/sk titulky": "Czech/Slovak",
  english: "English", en: "English", eng: "English",
};

export function subtitleLabel(raw: string): string {
  const name = raw.trim().toLowerCase().replaceAll("_", " ");
  if (!name) return "Subtitles";
  return LANGUAGES[name] ?? name[0]!.toUpperCase() + name.slice(1);
}
