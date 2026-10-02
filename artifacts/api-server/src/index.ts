import app from "./app";
import { logger } from "./lib/logger";
import { cleanupDailyTransportData } from "./lib/night-transport";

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

  const cleanup = () => {
    void cleanupDailyTransportData()
      .then((cleared) => {
        if (cleared) logger.info("Daily night transport data cleanup completed");
      })
      .catch((error: unknown) => {
        logger.error({ error }, "Night transport cleanup failed");
      });
  };
  cleanup();
  const cleanupTimer = setInterval(cleanup, 30_000);
  cleanupTimer.unref();
});
