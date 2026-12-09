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

  // Força tema claro + mascaramento automático de dados sensíveis
  await recContext.addInitScript(() => {
    try {
      localStorage.setItem("theme", "light");
    } catch {}
    document.documentElement.classList.remove("dark");
    document.documentElement.style.backgroundColor = "#f8faf9";

    const scrubText = (txt) => {
      if (!txt) return txt;
      return txt
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "contato@parceiro.com.br")
        .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "***.***.***-**")
        .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "**.***.***/****-**")
        .replace(/\(\d{2}\)\s?\d{4,5}-\d{4}/g, "(**) *****-****")
        .replace(/\b\d{5}-\d{3}\b/g, "*****-***");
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
    });
  });

  const recPage = await recContext.newPage();
  const t0 = Date.now();

  await recPage.goto(`${BASE_URL}/cadastros/pessoas`, { waitUntil: "domcontentloaded" });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(400);

  // Cena 1: Saudação
  await recPage.waitForTimeout(msFor("cena-01-saudacao"));

  // Cena 2: Lista unificada
  await recPage.waitForTimeout(msFor("cena-02-lista-unificada"));

  // Cena 3: Abrir Nova Pessoa (mostrar dados, LGPD e documentos)
  const d3 = msFor("cena-03-nova-pessoa-dados");
  const novaPessoaBtn = recPage.locator('button:has-text("Nova Pessoa")').first();
  if (await novaPessoaBtn.isVisible()) {
    await novaPessoaBtn.click();
  }
  await recPage.waitForTimeout(d3);

  // Cena 4: Rolar para Vínculos múltiplos dentro do modal
  const d4 = msFor("cena-04-vinculos-multiplos");
  await recPage.evaluate(() => {
    const el = Array.from(document.querySelectorAll("label")).find((l) =>
      l.textContent?.includes("Vínculos")
    );
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  await recPage.waitForTimeout(d4);

  // Cena 5: Fechar modal e mostrar impacto na lista
  await recPage.keyboard.press("Escape");
  await recPage.waitForTimeout(msFor("cena-05-impacto-operacional"));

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
