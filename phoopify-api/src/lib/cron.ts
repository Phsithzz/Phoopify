import { CronJob } from "cron";
import http from "node:http";
import https from "node:https";

// every 14 minutes send a GET request to this API's own health endpoint.
// FRONTEND_URL is the web app on Vercel now, so ping the API's public URL instead:
// KEEP_ALIVE_URL if set, otherwise RENDER_EXTERNAL_URL, which Render sets on every web service.
const job = new CronJob("*/14 * * * *", function () {
  const base = process.env.KEEP_ALIVE_URL ?? process.env.RENDER_EXTERNAL_URL;
  if (!base) return;
  const url = new URL("/health", base).href;
  const client = url.startsWith("https:") ? https : http;

  client
    .get(url, (res) => {
      if (res.statusCode === 200) console.log("GET request sent successfully");
      else console.log("GET request failed", res.statusCode);
    })
    .on("error", (e) => console.error("Error while sending request", e));
});

export default job;