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
  await page.waitForURL((url) => !url.pathname.includes("/login"), {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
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

  await recPage.goto(`${BASE_URL}/agricola/safras`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(600);

  const devCard = recPage.locator("main div.cursor-pointer").filter({ hasText: /Desenvolvimento|Colheita/i }).first();
  const cafeCard = recPage.locator("main div.cursor-pointer").filter({ hasText: /Caf[eé]/i }).first();
  if (await devCard.isVisible().catch(() => false)) {
    await devCard.click();
  } else if (await cafeCard.isVisible().catch(() => false)) {
    await cafeCard.click();
  } else {
    await recPage.locator("main div.cursor-pointer").first().click();
  }
  await recPage.waitForURL((url) => /\/agricola\/safras\/.+/.test(url.pathname), {
    waitUntil: "domcontentloaded",
    timeout: 20000,
  });
  await recPage.waitForTimeout(700);
  const safraUrl = recPage.url().split("?")[0];
  const safraId = safraUrl.split("/").pop();

  const voltarPainelSPA = async () => {
    const voltarLink = recPage.locator("a").filter({ hasText: /Voltar ao Painel|Voltar para a safra/i }).first();
    if (await voltarLink.isVisible()) {
      await voltarLink.click();
      await recPage.waitForTimeout(900);
    } else {
      await recPage.goBack({ waitUntil: "domcontentloaded" });
      await recPage.waitForTimeout(900);
    }
    const tabManejar = recPage.locator("button").filter({ hasText: /Manejar/i }).first();
    if (await tabManejar.isEnabled().catch(() => false)) {
      await tabManejar.click();
      await recPage.waitForTimeout(400);
    }
  };

  // Cena 1: Saudação
  const d1 = msFor("cena-01-saudacao");
  await recPage.evaluate(() => window.scrollTo({ top: 430, behavior: "smooth" }));
  await recPage.waitForTimeout(d1);

  // Cena 2: Aba "3 Manejar"
  const d2 = msFor("cena-02-visao-etapa3");
  const tabManejar = recPage.locator("button").filter({ hasText: /Manejar/i }).first();
  if (await tabManejar.isEnabled().catch(() => false)) {
    await tabManejar.click();
  }
  await recPage.waitForTimeout(600);
  await recPage.evaluate(() => window.scrollTo({ top: 650, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(1000, d2 - 600));

  // Cena 3: Clicar em "Registrar manejo" (SPA)
  const d3 = msFor("cena-03-manejo-operacoes");
  const btnManejo = recPage.locator("a").filter({ hasText: /Registrar manejo/i }).first();
  if (await btnManejo.isVisible().catch(() => false)) {
    await btnManejo.click();
  } else {
    await recPage.goto(`${BASE_URL}/agricola/safras/${safraId}/operacoes`, {
      waitUntil: "domcontentloaded",
    });
  }
  await recPage.waitForTimeout(Math.max(1200, d3 - 900));
  await voltarPainelSPA();

  // Cena 4: Clicar em "Lançar no financeiro" (SPA)
  const d4 = msFor("cena-04-despesas-safra");
  await recPage.evaluate(() => window.scrollTo({ top: 700, behavior: "smooth" }));
  await recPage.waitForTimeout(400);
  const btnFin = recPage.locator("a").filter({ hasText: /Lançar no financeiro/i }).first();
  if (await btnFin.isVisible()) {
    await btnFin.click();
  } else {
    await recPage.goto(`${BASE_URL}/dashboard/financeiro/despesas?safra_id=${safraId}`, {
      waitUntil: "domcontentloaded",
    });
  }
  await recPage.waitForTimeout(Math.max(1200, d4 - 1300));
  await voltarPainelSPA();

  // Cena 5: Clicar em "Ver tarefas" (SPA) e mostrar conexão com Módulo Campo
  const d5 = msFor("cena-05-tarefas-pragas");
  await recPage.evaluate(() => window.scrollTo({ top: 800, behavior: "smooth" }));
  await recPage.waitForTimeout(400);
  const btnTarefas = recPage.locator("a").filter({ hasText: /Ver tarefas/i }).first();
  if (await btnTarefas.isVisible().catch(() => false)) {
    await btnTarefas.click();
  } else {
    await recPage.goto(`${BASE_URL}/agricola/safras/${safraId}/tarefas`, {
      waitUntil: "domcontentloaded",
    });
  }
  await recPage.waitForTimeout(Math.round(d5 * 0.45));
  await recPage.goto(`${BASE_URL}/dashboard/operacional/campo/tarefas`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(Math.max(1200, d5 - Math.round(d5 * 0.45) - 400));

  // Cena 6: Encerramento
  await recPage.waitForTimeout(msFor("cena-06-encerramento"));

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
