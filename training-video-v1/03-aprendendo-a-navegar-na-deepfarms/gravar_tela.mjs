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
    recordVideo: { dir: RAW_DIR, size: { width: 1920, height: 1080 } },
  });

  const page = await context.newPage();

  // Faz login antes de iniciar o ritmo das cenas (ou podemos gravar a partir do Dashboard limpo)
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.locator('input[type="email"], input[name="email"], input[placeholder*="mail" i]').first().fill(LOGIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(LOGIN_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 20000 });
  await page.waitForLoadState("networkidle");

  // Fecha o vídeo pré-login e abre um novo contexto já autenticado (storageState) para a gravação começar direto no Dashboard limpo!
  const authState = await context.storageState();
  await context.close();

  const recContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    storageState: authState,
    recordVideo: { dir: RAW_DIR, size: { width: 1920, height: 1080 } },
  });

  // Máscara automática de privacidade em toda a árvore DOM (documentos, e-mails, telefones, coordenadas e CEPs)
  await recContext.addInitScript(() => {
    const scrubText = (txt) => {
      if (!txt) return txt;
      return txt
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "produtor@fazenda.com.br")
        .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "***.***.***-**")
        .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "**.***.***/****-**")
        .replace(/\(\d{2}\)\s?\d{4,5}-\d{4}/g, "(**) *****-****")
        .replace(/\b\d{5}-\d{3}\b/g, "*****-***")
        .replace(/-?\d{1,2}\.\d{4,}/g, "**.****");
    };

    const walkAndMask = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const masked = scrubText(node.nodeValue);
        if (masked !== node.nodeValue) {
          node.nodeValue = masked;
        }
      }
    };

    window.addEventListener("DOMContentLoaded", () => {
      walkAndMask(document.body);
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

  await recPage.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" });

  // Cena 1: Saudação + visão geral
  await recPage.waitForTimeout(msFor("cena-01-saudacao"));

  // Cena 2: Dashboard / Visão do Dia
  const d2 = msFor("cena-02-dashboard-acessos");
  await recPage.evaluate(() => window.scrollTo({ top: 220, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d2 * 0.55));
  await recPage.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d2 * 0.45));

  // Cena 3: Sidebar (pesquisa no menu + recolher/expandir)
  const d3 = msFor("cena-03-sidebar");
  const searchInput = recPage.locator('input[placeholder*="Pesquisar menu"]').first();
  if (await searchInput.isVisible()) {
    await searchInput.click();
    await searchInput.fill("safra");
    await recPage.waitForTimeout(2200);
    await searchInput.fill("");
    await recPage.waitForTimeout(1000);
  }
  const toggleSidebar = recPage.locator('button[data-sidebar="trigger"], button[aria-label*="menu" i]').first();
  if (await toggleSidebar.isVisible()) {
    await toggleSidebar.click();
    await recPage.waitForTimeout(2200);
    await toggleSidebar.click();
  }
  await recPage.waitForTimeout(Math.max(1000, d3 - 5400));

  // Cena 4: Topbar — troca de assinante e seletor de fazenda / visão consolidada
  const d4 = msFor("cena-04-topbar-assinante");
  const tenantBtn = recPage.locator("header button").first();
  if (await tenantBtn.isVisible()) {
    await tenantBtn.click();
    await recPage.waitForTimeout(2500);
    await recPage.keyboard.press("Escape");
  }
  await recPage.waitForTimeout(Math.max(1000, d4 - 2500));

  // Cena 5: Topbar — + Adicionar, dados do clima e notificações
  const d5 = msFor("cena-05-topbar-clima-acoes");
  const addBtn = recPage.locator('header button:has-text("Adicionar")').first();
  if (await addBtn.isVisible()) {
    await addBtn.click();
    await recPage.waitForTimeout(2400);
    await recPage.keyboard.press("Escape");
  }
  await recPage.waitForTimeout(Math.max(1000, d5 - 2400));

  // Cena 6: Modo Dark e Light
  const d6 = msFor("cena-06-tema-dark-light");
  const themeBtn = recPage.locator('header button[aria-label*="tema" i], header button[title*="tema" i]').first();
  if (await themeBtn.isVisible()) {
    await themeBtn.click();
    await recPage.waitForTimeout(Math.round(d6 * 0.55));
    await themeBtn.click();
    await recPage.waitForTimeout(Math.round(d6 * 0.45));
  } else {
    await recPage.waitForTimeout(d6);
  }

  // Cena 7: Menu de Perfil e alternância para Mega Menu
  const d7 = msFor("cena-07-perfil-megamenu");
  const profileBtn = recPage.locator("header button").last();
  if (await profileBtn.isVisible()) {
    await profileBtn.click();
    await recPage.waitForTimeout(2400);
    const megaOpt = recPage.locator('text="Usar Mega Menu"').first();
    if (await megaOpt.isVisible()) {
      await megaOpt.click();
      await recPage.waitForTimeout(2600);
      const openMega = recPage.locator('button[aria-label="Abrir Mega Menu"]').first();
      if (await openMega.isVisible()) {
        await openMega.click();
        await recPage.waitForTimeout(3000);
        await recPage.keyboard.press("Escape");
      }
      // Volta para Barra Lateral no final para deixar padrão
      await profileBtn.click();
      await recPage.waitForTimeout(1000);
      const sideOpt = recPage.locator('text=/Usar Barra Lateral/i').first();
      if (await sideOpt.isVisible()) await sideOpt.click();
    }
  }
  await recPage.waitForTimeout(Math.max(1000, d7 - 9000));

  // Cena 8: Encerramento
  await recPage.waitForTimeout(msFor("cena-08-encerramento"));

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
