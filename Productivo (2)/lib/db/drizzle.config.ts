import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "drizzle-kit";

/**
 * Loads DATABASE_URL (and any other values) from .env.local / .env before the
 * config is validated. This project has no dotenv dependency, and `neon deploy`
 * writes credentials to those files, so a small reader is included here rather
 * than adding a package. Real environment variables always win.
 */
const loadEnvFiles = () => {
  // drizzle-kit evaluates this config with lib/db as the working directory.
  const roots = [
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd(), "../.."),
  ];

  for (const root of roots) {
    for (const name of [".env.local", ".env"]) {
      const file = path.join(root, name);
      if (!existsSync(file)) continue;

      let contents: string;
      try {
        contents = readFileSync(file, "utf8");
      } catch {
        continue;
      }

      for (const line of contents.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
        const eq = withoutExport.indexOf("=");
        if (eq <= 0) continue;

        const key = withoutExport.slice(0, eq).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

        let value = withoutExport.slice(eq + 1).trim();
        if (
          value.length >= 2 &&
          ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
        ) {
          value = value.slice(1, -1);
        }

        if (process.env[key] === undefined) process.env[key] = value;
      }
    }
  }
};

loadEnvFiles();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

/**
 * The schema path is relative so it also works when the repository lives in a
 * folder whose name contains a space.
 */
export default defineConfig({
  schema: "./src/schema/index.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
