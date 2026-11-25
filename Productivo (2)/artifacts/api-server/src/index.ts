import { loadLocalEnv } from "./load-env";
import { logger } from "./lib/logger";

/**
 * Environment files must be read before any module that validates its
 * configuration at import time (the database pool, for example). For that
 * reason the app is imported dynamically below rather than at the top.
 */
loadLocalEnv();

const { default: app } = await import("./app");

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
