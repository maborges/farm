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

  await recPage.goto(`${BASE_URL}/cadastros/produtos`, { waitUntil: "domcontentloaded" });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(400);

  // Cena 1: Saudação
  await recPage.waitForTimeout(msFor("cena-01-saudacao"));

  // Cena 2: Catálogo de Produtos (lista)
  await recPage.waitForTimeout(msFor("cena-02-produtos-lista"));

  // Cena 3: Abrir Novo Produto e mostrar campos
  const d3 = msFor("cena-03-produtos-form");
  const novoProdBtn = recPage.locator('button:has-text("Novo Produto")').first();
  if (await novoProdBtn.isVisible()) {
    await novoProdBtn.click();
    await recPage.waitForTimeout(Math.max(1500, d3 - 800));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(800);
  } else {
    await recPage.waitForTimeout(d3);
  }

  // Cena 4: Equipamentos & Frota (navega para /cadastros/equipamentos e abre Novo Equipamento)
  const d4 = msFor("cena-04-equipamentos");
  await recPage.goto(`${BASE_URL}/cadastros/equipamentos`, { waitUntil: "domcontentloaded" });
  await recPage.waitForTimeout(1800);
  const novoEquipBtn = recPage.locator('button:has-text("Novo Equipamento")').first();
  if (await novoEquipBtn.isVisible()) {
    await novoEquipBtn.click();
    await recPage.waitForTimeout(Math.max(1500, d4 - 2600));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(800);
  } else {
    await recPage.waitForTimeout(Math.max(1000, d4 - 1800));
  }

  // Cena 5: Tipos de Serviço (navega para /cadastros/tipos-servico e abre Novo Tipo de Serviço)
  const d5 = msFor("cena-05-tipos-servico");
  await recPage.goto(`${BASE_URL}/cadastros/tipos-servico`, { waitUntil: "domcontentloaded" });
  await recPage.waitForTimeout(1800);
  const novoServBtn = recPage.locator('button:has-text("Novo Tipo de Serviço")').first();
  if (await novoServBtn.isVisible()) {
    await novoServBtn.click();
    await recPage.waitForTimeout(Math.max(1500, d5 - 2600));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(800);
  } else {
    await recPage.waitForTimeout(Math.max(1000, d5 - 1800));
  }

  // Cena 6: Encerramento ("Nos vemos no próximo vídeo. Até lá!")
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
