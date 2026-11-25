/**
 * Minimal, dependency-free .env loader for local development.
 *
 * Hosted environments (Replit, Vercel, Docker) inject real environment
 * variables, so this never overrides anything already set. It only fills gaps
 * from an .env.local or .env file, which is what tools like `neon deploy` write.
 *
 * Lookup order: process.cwd(), then its parent, then the repository root.
 * Values already present in process.env always win.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const parseLine = (line: string) => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
  const eq = withoutExport.indexOf("=");
  if (eq <= 0) return null;

  const key = withoutExport.slice(0, eq).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;

  let value = withoutExport.slice(eq + 1).trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1);
  }
  return [key, value];
};

export function findEnvFiles(): string[] {
  const roots = [
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd(), "../.."),
  ];
  const files: string[] = [];
  for (const root of roots) {
    for (const name of [".env.local", ".env"]) {
      const file = path.join(root, name);
      if (existsSync(file) && !files.includes(file)) files.push(file);
    }
  }
  return files;
}

/** Reads env files and returns the values, without touching process.env. */
export function readLocalEnv(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const file of findEnvFiles()) {
    let contents: string;
    try {
      contents = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of contents.split(/\r?\n/)) {
      const entry = parseLine(line);
      if (!entry) continue;
      const [key, value] = entry;
      // Earlier files win (.env.local over .env).
      if (values[key] === undefined) values[key] = value;
    }
  }
  return values;
}

export function loadLocalEnv(): void {
  for (const [key, value] of Object.entries(readLocalEnv())) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
