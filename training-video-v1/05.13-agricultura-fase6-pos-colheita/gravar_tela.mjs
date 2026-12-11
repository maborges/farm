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

  const cafeCard = recPage.locator("main div.cursor-pointer").filter({ hasText: /Caf[eé]/i }).first();
  if (await cafeCard.isVisible()) {
    await cafeCard.click();
  } else {
    await recPage.locator("main div.cursor-pointer").first().click();
  }
  await recPage.waitForURL((url) => /\/agricola\/safras\/.+/.test(url.pathname), {
    waitUntil: "domcontentloaded",
    timeout: 20000,
  });
  await recPage.waitForTimeout(700);

  const voltarPainelSPA = async (tabName = "Colher") => {
    const voltarLink = recPage.locator("a").filter({ hasText: /Voltar ao Painel|Voltar para a safra/i }).first();
    if (await voltarLink.isVisible()) {
      await voltarLink.click();
      await recPage.waitForTimeout(900);
    } else {
      await recPage.goBack({ waitUntil: "domcontentloaded" });
      await recPage.waitForTimeout(900);
    }
    const tabBtn = recPage.locator("button").filter({ hasText: new RegExp(tabName, "i") }).first();
    if (await tabBtn.isVisible()) {
      await tabBtn.click();
      await recPage.waitForTimeout(400);
    }
  };

  // Cena 1: Saudação (aba 4 Colher em Pós-Colheita)
  const d1 = msFor("cena-01-saudacao");
  await recPage.evaluate(() => window.scrollTo({ top: 430, behavior: "smooth" }));
  await recPage.waitForTimeout(600);
  const tabColher = recPage.locator("button").filter({ hasText: /Colher/i }).first();
  if (await tabColher.isEnabled().catch(() => false)) {
    await tabColher.click();
  }
  await recPage.waitForTimeout(Math.max(1000, d1 - 600));

  // Cena 2: OS e Tarefas no Módulo Campo
  const d2os = msFor("cena-02-os-campo-pos");
  await recPage.goto(`${BASE_URL}/dashboard/operacional/campo/tarefas`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(Math.max(1200, d2os - 600));
  await recPage.goto(`${BASE_URL}/agricola/safras/440ded37-b468-4618-849b-250b2394d532`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(600);
  if (await tabColher.isEnabled().catch(() => false)) {
    await tabColher.click();
    await recPage.waitForTimeout(400);
  }

  // Cena 3: Clicar em "Ver beneficiamento" (SPA)
  const d3ben = msFor("cena-03-beneficiamento");
  await recPage.evaluate(() => window.scrollTo({ top: 700, behavior: "smooth" }));
  await recPage.waitForTimeout(300);
  const btnBenef = recPage.locator("a").filter({ hasText: /Ver beneficiamento/i }).first();
  if (await btnBenef.isVisible().catch(() => false)) {
    await btnBenef.click();
  } else {
    await recPage.goto(`${BASE_URL}/agricola/safras/440ded37-b468-4618-849b-250b2394d532/beneficiamento`, {
      waitUntil: "domcontentloaded",
    });
  }
  await recPage.waitForTimeout(Math.max(1200, d3ben - 900));
  await voltarPainelSPA("Colher");

  // Cena 4: Clicar em "Lançar receita" (SPA)
  const d4rec = msFor("cena-04-vendas-receita");
  await recPage.evaluate(() => window.scrollTo({ top: 820, behavior: "smooth" }));
  await recPage.waitForTimeout(300);
  const btnRec = recPage.locator("a").filter({ hasText: /Lançar receita/i }).first();
  if (await btnRec.isVisible().catch(() => false)) {
    await btnRec.click();
  } else {
    await recPage.goto(`${BASE_URL}/agricola/safras/440ded37-b468-4618-849b-250b2394d532/financeiro`, {
      waitUntil: "domcontentloaded",
    });
  }
  await recPage.waitForTimeout(Math.max(1200, d4rec - 900));
  await voltarPainelSPA("Colher");

  // Cena 5: Precisa de atenção + Encerramento
  const d5 = msFor("cena-05-precisa-atencao");
  const precisaAtencao = recPage.locator("main").getByText("Precisa de atenção").first();
  if (await precisaAtencao.isVisible().catch(() => false)) {
    await precisaAtencao.scrollIntoViewIfNeeded();
  }
  await recPage.waitForTimeout(d5);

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
