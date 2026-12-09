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

  // Força tema claro sem flash escuro + máscara automática de privacidade em toda a árvore DOM
  await recContext.addInitScript(() => {
    try {
      localStorage.setItem("theme", "light");
    } catch {}
    document.documentElement.classList.remove("dark");
    document.documentElement.style.backgroundColor = "#f8faf9";

    const scrubText = (txt) => {
      if (!txt) return txt;
      return txt
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "produtor@fazenda.com.br")
        .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "***.***.***-**")
        .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "**.***.***/****-**")
        .replace(/\(\d{2}\)\s?\d{4,5}-\d{4}/g, "(**) *****-****")
        .replace(/\b\d{5}-\d{3}\b/g, "*****-***")
        .replace(/-?\d{1,3}\.\d{4,}/g, "**.****")
        .replace(/\b[A-Z]{2}\d{7,}\b/g, "UF*********")
        .replace(/\b12111\b/g, "*****");
    };

    const walkAndMask = (root) => {
      if (!root) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const masked = scrubText(node.nodeValue);
        if (masked !== node.nodeValue) node.nodeValue = masked;
      }
    };

    window.addEventListener("DOMContentLoaded", () => {
      walkAndMask(document.body);
      setInterval(() => walkAndMask(document.body), 250);
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === "characterData" && m.target.nodeValue) {
            const masked = scrubText(m.target.nodeValue);
            if (masked !== m.target.nodeValue) m.target.nodeValue = masked;
          }
          for (const added of m.addedNodes) {
            if (added.nodeType === Node.TEXT_NODE && added.nodeValue) {
              const masked = scrubText(added.nodeValue);
              if (masked !== added.nodeValue) added.nodeValue = masked;
            } else if (added.nodeType === Node.ELEMENT_NODE) {
              walkAndMask(added);
            }
          }
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
  });

  const recPage = await recContext.newPage();
  const t0 = Date.now();

  await recPage.goto(`${BASE_URL}/cadastros/propriedades`, { waitUntil: "domcontentloaded" });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(400);

  // Cena 1: Saudação + visão geral de Unidades Produtivas
  await recPage.waitForTimeout(msFor("cena-01-saudacao"));

  // Cena 2: Importância como base e safra com mais de uma unidade produtiva
  const d2 = msFor("cena-02-importancia-safra");
  await recPage.evaluate(() => window.scrollTo({ top: 140, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d2 * 0.55));
  await recPage.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d2 * 0.45));

  // Cena 3: Abrir modal Nova Unidade Produtiva -> mostrar Tipos de Unidade e Fiscal
  const d3 = msFor("cena-03-tipos-e-fiscal");
  const novaUnidBtn = recPage.locator('button:has-text("Nova Unidade Produtiva")').first();
  if (await novaUnidBtn.isVisible()) {
    await novaUnidBtn.click();
    await recPage.waitForTimeout(1000);
    const tipoSelect = recPage.locator("#tipo").first();
    if (await tipoSelect.isVisible()) {
      await tipoSelect.click();
      await recPage.waitForTimeout(2600);
      const optFazenda = recPage.locator('[role="option"]').filter({ hasText: "Fazenda" }).first();
      if (await optFazenda.isVisible()) {
        await optFazenda.click();
      } else {
        await recPage.locator('h2:has-text("Nova Unidade Produtiva")').first().click();
      }
    }
    await recPage.waitForTimeout(Math.max(1000, d3 - 3600));
  } else {
    await recPage.waitForTimeout(d3);
  }

  // Cena 4: Rolar dentro do modal para Indicadores Operacionais (Área informada vs Área geométrica)
  const d4 = msFor("cena-04-areas-diferenca");
  await recPage.evaluate(() => {
    const el = document.querySelector("#area_total");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  await recPage.waitForTimeout(d4);

  // Cena 5: Rolar dentro do modal para Localização Operacional (Latitude/Longitude + Logo + Ativo)
  const d5 = msFor("cena-05-localizacao-operacional");
  await recPage.evaluate(() => {
    const el = document.querySelector("#lat");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  await recPage.waitForTimeout(d5);

  // Cena 6: Fechar modal e clicar em Estrutura de Áreas na lista (botão da árvore)
  const d6 = msFor("cena-06-estrutura-areas");
  await recPage.keyboard.press("Escape");
  await recPage.waitForTimeout(600);
  const estruturaLink = recPage.locator('table a[href^="/cadastros/propriedades/"]:not([href*="visao-territorial"])').first();
  if (await estruturaLink.isVisible()) {
    await estruturaLink.click();
    await recPage.waitForTimeout(1800);
  }
  await recPage.waitForTimeout(Math.max(1000, d6 - 2400));

  // Cena 7: Aba Resumo Operacional + botão Mapa operacional
  const d7 = msFor("cena-07-resumo-e-mapa");
  const resumoTab = recPage.locator('[role="tab"]:has-text("Resumo Operacional")').first();
  if (await resumoTab.isVisible()) {
    await resumoTab.click();
    await recPage.waitForTimeout(Math.round(d7 * 0.55));
  }
  const mapaBtn = recPage.locator('button:has-text("Mapa operacional")').first();
  if (await mapaBtn.isVisible()) {
    await mapaBtn.click();
    await recPage.waitForTimeout(Math.round(d7 * 0.45));
    await recPage.keyboard.press("Escape");
    await recPage.waitForTimeout(500);
  } else {
    await recPage.waitForTimeout(Math.round(d7 * 0.45));
  }

  // Cena 8: Visão Territorial (voltar para lista -> clicar no olho Visão Territorial -> percorrer as 4 abas)
  const d8 = msFor("cena-08-visao-territorial");
  await recPage.goto(`${BASE_URL}/cadastros/propriedades`, { waitUntil: "domcontentloaded" });
  await recPage.waitForSelector('a[href*="visao-territorial"]', { timeout: 15000 });
  const visaoHref = await recPage.locator('a[href*="visao-territorial"]').first().getAttribute("href");
  if (visaoHref) {
    await recPage.goto(`${BASE_URL}${visaoHref}`, { waitUntil: "domcontentloaded" });
    await recPage.waitForSelector('[role="tab"]', { timeout: 15000 });
    await recPage.waitForTimeout(800);
    const tabStep = Math.max(2000, Math.round((d8 - 1200) / 4));
    await recPage.waitForTimeout(tabStep);
    for (const tabLabel of ["Áreas Operacionais", "Explorações", "Imóveis & Vínculos"]) {
      const tab = recPage.locator(`[role="tab"]:has-text("${tabLabel}")`).first();
      if (await tab.isVisible()) {
        await tab.click();
      }
      await recPage.waitForTimeout(tabStep);
    }
  } else {
    await recPage.waitForTimeout(d8);
  }

  // Cena 9: Encerramento ("Nos vemos no próximo vídeo. Até lá!")
  await recPage.waitForTimeout(msFor("cena-09-encerramento"));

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
