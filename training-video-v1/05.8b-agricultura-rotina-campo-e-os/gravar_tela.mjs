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
const SAFRA_ID = "440ded37-b468-4618-849b-250b2394d532";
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
  recPage.on("framenavigated", (frame) => {
    if (frame === recPage.mainFrame()) console.log("[NAV]", frame.url());
  });
  const t0 = Date.now();

  // Cena 01: Painel da Safra
  await recPage.goto(`${BASE_URL}/agricola/safras/${SAFRA_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(msFor("cena-01-saudacao", 13));

  // Cena 02: Tarefas da Safra
  await recPage.goto(`${BASE_URL}/agricola/safras/${SAFRA_ID}/tarefas`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(msFor("cena-02-tarefas-safra", 14));

  // Cena 03: Abrir diálogo Nova Tarefa na Safra e mostrar campos
  const novaTarefaSafraBtn = recPage.getByRole("button", { name: /Nova Tarefa/i }).first();
  if (await novaTarefaSafraBtn.isVisible().catch(() => false)) {
    await novaTarefaSafraBtn.click();
    await recPage.waitForTimeout(Math.max(2500, msFor("cena-03-nova-tarefa-os", 10) - 1800));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(1800);
  } else {
    await recPage.waitForTimeout(msFor("cena-03-nova-tarefa-os", 10));
  }

  // Cena 04: Módulo Campo -> Dispositivos
  await recPage.goto(`${BASE_URL}/dashboard/operacional/campo/dispositivos`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(2500);
  const novoDispBtn = recPage.getByRole("button", { name: /Novo dispositivo/i }).first();
  if (await novoDispBtn.isVisible().catch(() => false)) {
    await novoDispBtn.click();
    await recPage.waitForTimeout(Math.max(3000, msFor("cena-04-campo-dispositivos", 15) - 4000));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(1500);
  } else {
    await recPage.waitForTimeout(msFor("cena-04-campo-dispositivos", 15) - 2500);
  }

  // Cena 05: Módulo Campo -> Tarefas
  await recPage.goto(`${BASE_URL}/dashboard/operacional/campo/tarefas`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(msFor("cena-05-campo-tarefas", 12));

  // Cena 06: Abrir drawer Nova Tarefa de Campo e atribuir Operador
  const novaTarefaCampoBtn = recPage.getByRole("button", { name: /Nova Tarefa/i }).first();
  if (await novaTarefaCampoBtn.isVisible().catch(() => false)) {
    await novaTarefaCampoBtn.click();
    await recPage.waitForTimeout(Math.max(3000, msFor("cena-06-programar-operador", 14) - 1800));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(1800);
  } else {
    await recPage.waitForTimeout(msFor("cena-06-programar-operador", 14));
  }

  // Cena 07: Retorno para Operações da Safra (Concluir OS + FIFO)
  await recPage.goto(`${BASE_URL}/agricola/safras/${SAFRA_ID}/operacoes`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(msFor("cena-07-retorno-safra", 13));

  // Cena 08: Volta ao Painel da Safra para encerramento
  await recPage.goto(`${BASE_URL}/agricola/safras/${SAFRA_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(msFor("cena-08-encerramento", 11));

  const videoPath = await recPage.video().path();
  await recContext.close();
  await browser.close();

  const finalWebm = path.join(RAW_DIR, "captura-tela.webm");
  fs.renameSync(videoPath, finalWebm);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`[OK] Captura concluída em ${elapsed}s -> ${finalWebm}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
