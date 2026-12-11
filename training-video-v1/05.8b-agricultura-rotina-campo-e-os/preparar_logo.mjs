import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.resolve(__dirname, "../../apps/web/package.json")
);
const { chromium } = require("@playwright/test");

const SVG_PATH = path.resolve(
  __dirname,
  "../../apps/web/public/logos/deepfarms-logo.svg"
);
const OUT_DIR = path.join(__dirname, "assets");
const OUT_PNG = path.join(OUT_DIR, "header-entrada-saida.png");

const VIDEO_TITLE = "05.8b - Na Prática: Rotina Diária, OS e Módulo Campo";

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const svg = fs.readFileSync(SVG_PATH, "utf-8");

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1120, height: 240 },
    deviceScaleFactor: 2,
  });

  await page.setContent(
    `<!DOCTYPE html>
    <html>
      <body style="margin:0;padding:12px;background:transparent;font-family:Ubuntu,Inter,Arial,sans-serif;">
        <div id="badge" style="
          display:inline-flex;
          flex-direction:column;
          gap:12px;
          padding:20px 28px;
          border-radius:6px;
          background:rgba(255,255,255,0.94);
          box-shadow:0 12px 32px rgba(0,0,0,0.28);
          border:1px solid rgba(0,107,61,0.18);
        ">
          <div id="logo-wrap" style="width:280px;display:flex;align-items:center;">${svg}</div>
          <div style="
            font-size:23px;
            font-weight:700;
            color:#062116;
            letter-spacing:-0.02em;
            line-height:1.15;
            border-top:2px solid rgba(0,107,61,0.22);
            padding-top:10px;
          ">${VIDEO_TITLE}</div>
        </div>
      </body>
    </html>`
  );

  await page.evaluate(() => {
    const el = document.querySelector("#logo-wrap svg");
    if (el) {
      el.style.width = "100%";
      el.style.height = "auto";
    }
  });

  await page.locator("#badge").screenshot({ path: OUT_PNG, omitBackground: true });
  await browser.close();
  console.log(`[OK] Cabeçalho (logo + título) gerado em ${OUT_PNG}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
