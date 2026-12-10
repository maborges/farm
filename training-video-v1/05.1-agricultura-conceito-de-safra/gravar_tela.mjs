import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.resolve(__dirname, "../../apps/web/package.json")
);
const { chromium } = require("@playwright/test");

const BASE_URL = process.env.VIDEO_BASE_URL || "http://127.0.0.1:3000";
const LOGIN_EMAIL = process.env.VIDEO_LOGIN_EMAIL || "";
const LOGIN_PASSWORD = process.env.VIDEO_LOGIN_PASSWORD || "";
const TIMINGS_PATH = path.join(__dirname, "timings.json");
const RAW_DIR = path.join(__dirname, "raw");

const timings = JSON.parse(fs.readFileSync(TIMINGS_PATH, "utf-8"));
const sceneMap = Object.fromEntries(timings.scenes.map((s) => [s.id, s]));

function msFor(id, fallbackSec = 10) {
  const scene = sceneMap[id];
  if (!scene) return fallbackSec * 1000;
  return Math.round((scene.duration + scene.pause_after) * 1000);
}

async function main() {
  if (!LOGIN_EMAIL || !LOGIN_PASSWORD) {
    throw new Error(
      "Defina VIDEO_LOGIN_EMAIL e VIDEO_LOGIN_PASSWORD para gravar a área autenticada."
    );
  }

  fs.mkdirSync(RAW_DIR, { recursive: true });
  for (const old of fs.readdirSync(RAW_DIR)) {
    if (old.endsWith(".webm")) fs.unlinkSync(path.join(RAW_DIR, old));
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"], input[name="email"], input[placeholder*="mail" i]').first().fill(LOGIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(LOGIN_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 25000 });
  await page.waitForTimeout(2000);

  const authState = await context.storageState();
  await context.close();

  const recContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    storageState: authState,
    recordVideo: { dir: RAW_DIR, size: { width: 1920, height: 1080 } },
  });

  await recContext.addInitScript(() => {
    try {
      localStorage.setItem("theme", "light");
    } catch {}
    document.documentElement.classList.remove("dark");
    document.documentElement.style.backgroundColor = "#f8faf9";
  });

  const recPage = await recContext.newPage();
  const t0 = Date.now();

  await recPage.goto(`${BASE_URL}/agricola`, { waitUntil: "domcontentloaded" });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(400);

  const navigateSmooth = async (href) => {
    const link = recPage.locator(`a[href="${href}"]`).first();
    if (await link.isVisible()) {
      await link.click();
    } else {
      await recPage.goto(`${BASE_URL}${href}`, { waitUntil: "domcontentloaded" });
    }
    await recPage.waitForURL(`**${href}`, { timeout: 15000 }).catch(() => {});
    await recPage.waitForTimeout(800);
  };

  // Cena 1: Saudação (abrir menu Agricultura na Sidebar para mostrar os 5 blocos)
  const d1 = msFor("cena-01-saudacao");
  const agroBtn = recPage.locator('button, a').filter({ hasText: /^Agricultura$/i }).first();
  if (await agroBtn.isVisible()) {
    await agroBtn.click();
  }
  await recPage.waitForTimeout(d1);

  // Cena 2: Base dos cadastros anteriores (mostrar Painel Agrícola)
  await recPage.waitForTimeout(msFor("cena-02-base-cadastros"));

  // Cena 3: Conceito de Safra (rolar Painel Agrícola)
  const d3 = msFor("cena-03-conceito-safra");
  await recPage.evaluate(() => window.scrollTo({ top: 200, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d3 * 0.55));
  await recPage.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d3 * 0.45));

  // Cena 4: Safras e Painel da Safra + abrir Nova Safra
  const d4 = msFor("cena-04-safras-e-nova-safra");
  await navigateSmooth("/agricola/safras");
  const novaSafraBtn = recPage.locator('button:has-text("Nova Safra")').first();
  if (await novaSafraBtn.isVisible()) {
    await novaSafraBtn.click();
    await recPage.waitForTimeout(Math.max(1500, d4 - 1400));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(600);
  } else {
    await recPage.waitForTimeout(Math.max(1000, d4 - 800));
  }

  // Cena 5: Entrar na primeira safra ativa (Jornada em 5 etapas: Planejar -> Fechar)
  const d5 = msFor("cena-05-jornada-5-etapas");
  const safraLink = recPage.locator('a[href^="/agricola/safras/"]').first();
  if (await safraLink.isVisible()) {
    await safraLink.click();
    await recPage.waitForTimeout(1200);
    await recPage.waitForTimeout(Math.max(1000, d5 - 1200));
  } else {
    await recPage.waitForTimeout(d5);
  }

  // Cena 6: Caminho mínimo vs Recursos opcionais (rolar mostrando seções do Painel da Safra)
  const d6 = msFor("cena-06-obrigatorio-vs-opcional");
  await recPage.evaluate(() => window.scrollTo({ top: 260, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d6 * 0.55));
  await recPage.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d6 * 0.45));

  // Cena 7: Encerramento ("Nos vemos no próximo vídeo. Até lá!")
  await recPage.waitForTimeout(msFor("cena-07-encerramento"));

  const videoPath = await recPage.video().path();
  await recContext.close();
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
