import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.resolve(__dirname, "../../apps/web/package.json")
);
const { chromium } = require("@playwright/test");

const BASE_URL = process.env.VIDEO_BASE_URL || "http://127.0.0.1:3100";
const TIMINGS_PATH = path.join(__dirname, "timings.json");
const RAW_DIR = path.join(__dirname, "raw");

const timings = JSON.parse(fs.readFileSync(TIMINGS_PATH, "utf-8"));
const sceneMap = Object.fromEntries(timings.scenes.map((s) => [s.id, s]));

function msFor(id, fallbackSec = 10) {
  const scene = sceneMap[id];
  if (!scene) return fallbackSec * 1000;
  return Math.round((scene.duration + scene.pause_after) * 1000);
}

async function smoothScrollTo(page, selector, offsetY = -88) {
  await page.evaluate(
    ({ sel, offset }) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    },
    { sel: selector, offset: offsetY }
  );
}

async function smoothScrollToText(page, textSnippet, offsetY = -110) {
  await page.evaluate(
    ({ snippet, offset }) => {
      const candidates = Array.from(document.querySelectorAll("h2, h3, p, div"));
      const target = candidates.find((el) =>
        el.textContent?.includes(snippet)
      );
      if (!target) return;
      const top = target.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    },
    { snippet: textSnippet, offset: offsetY }
  );
}

async function main() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  for (const old of fs.readdirSync(RAW_DIR)) {
    if (old.endsWith(".webm")) fs.unlinkSync(path.join(RAW_DIR, old));
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: { dir: RAW_DIR, size: { width: 1920, height: 1080 } },
  });

  const page = await context.newPage();
  const t0 = Date.now();

  await page.goto(BASE_URL, { waitUntil: "networkidle" });

  // Cena 1: Saudação e apresentação do tema (Hero da Landing Page)
  await page.waitForTimeout(msFor("cena-01-saudacao"));

  // Cena 2: Dores do produtor (#plataforma)
  const d2 = msFor("cena-02-dores");
  await smoothScrollTo(page, "#plataforma", -72);
  await page.waitForTimeout(Math.round(d2 * 0.5));
  await smoothScrollTo(page, "#plataforma", 140);
  await page.waitForTimeout(Math.round(d2 * 0.5));

  // Cena 3: Fluxo operacional e Suíte de Módulos
  const d3 = msFor("cena-03-fluxo-modulos");
  await smoothScrollTo(page, "#fluxo", -72);
  await page.waitForTimeout(Math.round(d3 * 0.45));
  await smoothScrollTo(page, "#modulos", -72);
  await page.waitForTimeout(Math.round(d3 * 0.55));

  // Cena 4: Bloco Pondaxis embarcada
  const d4 = msFor("cena-04-pondaxis");
  await smoothScrollToText(
    page,
    "Plataforma de Balança Pondaxis já integrada",
    -160
  );
  await page.waitForTimeout(d4);

  // Cena 5: Conformidade & Engenharia
  const d5 = msFor("cena-05-conformidade");
  await smoothScrollTo(page, "#conformidade", -72);
  await page.waitForTimeout(d5);

  // Cena 6: Acesso Integral + Hectares Equivalentes (#planos)
  const d6 = msFor("cena-06-heq-planos");
  await smoothScrollTo(page, "#planos", -72);
  await page.waitForTimeout(Math.round(d6 * 0.6));
  await smoothScrollTo(page, "#planos", 120);
  await page.waitForTimeout(Math.round(d6 * 0.4));

  // Cena 7: Benefício gratuito DeepFarms Agro (menu Agro Ferramentas -> /agro)
  const d7 = msFor("cena-07-agro");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.waitForTimeout(1000);
  const agroLink = page.locator('header a[href="/agro"]').first();
  if (await agroLink.isVisible()) {
    await agroLink.click();
  } else {
    await page.goto(`${BASE_URL}/agro`, { waitUntil: "networkidle" });
  }
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(Math.max(1000, Math.round(d7 * 0.35)));
  await smoothScrollTo(page, "#recursos", -72);
  await page.waitForTimeout(Math.round(d7 * 0.3));
  await smoothScrollTo(page, "#telas", -72);
  await page.waitForTimeout(Math.max(1000, Math.round(d7 * 0.35) - 1000));

  // Cena 8: Encerramento da fala ("Até lá!") antes dos 4s finais
  await smoothScrollTo(page, "#acesso", -72);
  await page.waitForTimeout(msFor("cena-08-encerramento"));

  const videoPath = await page.video().path();
  await context.close();
  await browser.close();

  const targetWebm = path.join(RAW_DIR, "captura-tela.webm");
  fs.renameSync(videoPath, targetWebm);
  console.log(
    `[OK] Captura concluída em ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${targetWebm}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
