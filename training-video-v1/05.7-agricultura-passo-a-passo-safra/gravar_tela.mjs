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

  // Cena 1: Saudação
  const d1 = msFor("cena-01-saudacao");
  const safrasLink = recPage.locator('a[href="/agricola/safras"]').first();
  if (!(await safrasLink.isVisible())) {
    const agroBtn = recPage.locator("button, a").filter({ hasText: /^Agricultura$/i }).first();
    if (await agroBtn.isVisible()) {
      await agroBtn.click();
    }
  }
  await recPage.waitForTimeout(d1);

  // Cena 2: Abrir + Nova Safra, Ano Agrícola, Cultura = Café Arábica, Cultivar
  const d2 = msFor("cena-02-ano-e-cultura");
  const novaSafraBtn = recPage.locator("button").filter({ hasText: /Nova Safra/i }).first();
  await novaSafraBtn.click();
  const dialog = recPage.locator('div[role="dialog"]').first();
  await dialog.waitFor({ state: "visible", timeout: 8000 });
  await recPage.waitForTimeout(800);

  const anoInput = dialog.locator('input[placeholder*="2025"], input').first();
  await anoInput.fill("2027/28");
  await recPage.waitForTimeout(800);

  const culturaTrigger = dialog.locator("button").filter({ hasText: /Selecione a cultura/i }).first();
  await culturaTrigger.click();
  await recPage.waitForTimeout(600);
  const cafeOption = recPage.locator('[role="option"]').filter({ hasText: /Caf[eé]/i }).first();
  if (await cafeOption.isVisible()) {
    await cafeOption.click();
  } else {
    await recPage.locator('[role="option"]').first().click();
  }
  await recPage.waitForTimeout(600);

  const cultivarInput = dialog.locator('input[placeholder*="Bourbon" i]').first();
  if (await cultivarInput.isVisible()) {
    const val = await cultivarInput.inputValue();
    if (!val) {
      await cultivarInput.fill("Bourbon Amarelo");
    }
  }
  await recPage.waitForTimeout(Math.max(1000, d2 - 2800));

  // Cena 3: Talhões (F1-A1 e F1-A2) e explicação de área georreferenciada
  const d3 = msFor("cena-03-talhoes-e-area");
  const addTalhaoBtn = dialog.locator("button").filter({ hasText: /^\s*Talhão\s*$/i }).first();
  await addTalhaoBtn.click();
  await recPage.waitForTimeout(500);

  const talhaoTrigger1 = dialog.locator("button").filter({ hasText: /^Selecione$/i }).first();
  if (await talhaoTrigger1.isVisible()) {
    await talhaoTrigger1.click();
    await recPage.waitForTimeout(500);
    await recPage.locator('[role="option"]').first().click();
    await recPage.waitForTimeout(700);
  }

  if (await addTalhaoBtn.isEnabled()) {
    await addTalhaoBtn.click();
    await recPage.waitForTimeout(500);
    const talhaoTrigger2 = dialog.locator("button").filter({ hasText: /^Selecione$/i }).first();
    if (await talhaoTrigger2.isVisible()) {
      await talhaoTrigger2.click();
      await recPage.waitForTimeout(500);
      const opt2 = recPage.locator('[role="option"]').first();
      if (await opt2.isVisible()) {
        await opt2.click();
      }
      await recPage.waitForTimeout(600);
    }
  }
  await recPage.waitForTimeout(Math.max(1000, d3 - 3300));

  // Cena 4: Meta de produtividade, Consorciado e Datas
  const d4 = msFor("cena-04-meta-consorcio-datas");
  const formBody = dialog.locator("form").first();
  if (await formBody.isVisible()) {
    await formBody.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }));
  }
  await recPage.waitForTimeout(600);

  const metaInput = dialog.locator('input[placeholder="0.00"]').first();
  if (await metaInput.isVisible()) {
    await metaInput.fill("45");
  }
  await recPage.waitForTimeout(600);

  const dateInput = dialog.locator('input[type="date"]').first();
  if (await dateInput.isVisible()) {
    await dateInput.fill("2026-09-01");
  }
  await recPage.waitForTimeout(Math.max(1000, d4 - 1800));

  // Cena 5: Passo 2 (Estimativa -> Referência média de Café)
  const d5 = msFor("cena-05-passo2-estimativa");
  const nextStep1Btn = dialog.locator("button").filter({ hasText: /Avançar:\s*Estimativa/i }).first();
  await nextStep1Btn.click();
  await recPage.waitForTimeout(1200);
  const refBtn = dialog.locator("button").filter({ hasText: /Usar referência média/i }).first();
  if (await refBtn.isVisible()) {
    await refBtn.click();
  }
  await recPage.waitForTimeout(Math.max(1000, d5 - 1200));

  // Cena 6: Passo 3 (Revisar e confirmar -> Criar e abrir safra)
  const d6 = msFor("cena-06-passo3-confirmar");
  const nextStep2Btn = dialog.locator("button").filter({ hasText: /Revisar e confirmar/i }).first();
  await nextStep2Btn.click();
  await recPage.waitForTimeout(Math.max(1500, Math.floor(d6 * 0.6)));

  const criarBtn = dialog.locator("button").filter({ hasText: /Criar e abrir safra/i }).first();
  await criarBtn.click();
  try {
    await recPage.waitForURL((url) => /\/agricola\/safras\/.+/.test(url.pathname), {
      waitUntil: "domcontentloaded",
      timeout: 25000,
    });
  } catch {
    const cancelBtn = dialog.locator("button").filter({ hasText: /Cancelar|Voltar/i }).first();
    if (await cancelBtn.isVisible()) {
      await recPage.keyboard.press("Escape");
      await recPage.waitForTimeout(500);
    }
    const firstCard = recPage.locator("main div.cursor-pointer").first();
    if (await firstCard.isVisible()) {
      await firstCard.click();
      await recPage.waitForURL((url) => /\/agricola\/safras\/.+/.test(url.pathname), {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
    }
  }
  await recPage.waitForTimeout(Math.max(800, d6 - Math.floor(d6 * 0.6) - 500));

  // Cena 7: Linha do Tempo da Safra (agora no topo, antes da Sequência Operacional)
  const d7 = msFor("cena-07-linha-do-tempo");
  await recPage.evaluate(() => window.scrollTo({ top: 180, behavior: "smooth" }));
  await recPage.waitForTimeout(d7);

  // Cena 8: Sequência Operacional logo abaixo + Encerramento
  const d8 = msFor("cena-08-encerramento");
  await recPage.evaluate(() => window.scrollTo({ top: 430, behavior: "smooth" }));
  await recPage.waitForTimeout(d8);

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
