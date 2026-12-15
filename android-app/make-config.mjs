// Writes capacitor.config.json so the Android app opens the hosted web app.
import { writeFileSync } from "node:fs";
const url = process.env.APP_URL;
if (!url || !/^https:\/\//.test(url)) {
  console.error("APP_URL must be set and start with https://");
  process.exit(1);
}
const config = {
  appId: "com.maxora.pos",
  appName: "Maxora POS",
  webDir: "www",
  server: { url, allowNavigation: [new URL(url).host] },
  android: { backgroundColor: "#0f0f11" },
};
writeFileSync("capacitor.config.json", JSON.stringify(config, null, 2));
console.log("Wrote capacitor.config.json for", url);
