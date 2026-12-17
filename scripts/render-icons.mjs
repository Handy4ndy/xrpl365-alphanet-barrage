/** Render apple-touch-icon and favicon PNGs from the XRPL 365 mark. */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "../public");
const mark = fs.readFileSync(path.join(publicDir, "xrpl365/mark.svg"), "utf8");

async function render(size, outName) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:#07080f">${mark.replace(
      "<svg",
      `<svg width="${size}" height="${size}"`,
    )}</body></html>`,
    { waitUntil: "load" },
  );
  await page.screenshot({ path: path.join(publicDir, outName), type: "png" });
  await browser.close();
  console.log("wrote", outName);
}

await render(180, "apple-touch-icon.png");
await render(32, "favicon-32.png");
await render(192, "icon-192.png");
await render(512, "icon-512.png");
