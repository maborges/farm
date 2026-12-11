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
  recPage.on("framenavigated", (frame) => {
    if (frame === recPage.mainFrame()) console.log("[NAV]", frame.url());
  });
  const t0 = Date.now();

  await recPage.goto(`${BASE_URL}/agricola/safras`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForSelector("header", { timeout: 20000 });
  await recPage.waitForTimeout(600);

  const cafeCard = recPage
    .locator("main div.cursor-pointer")
    .filter({ hasText: /Preparo Solo|Plantio/i })
    .first();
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

  const voltarPainelSPA = async () => {
    const voltarLink = recPage
      .locator("a")
      .filter({ hasText: /Voltar ao Painel|Voltar para a safra/i })
      .first();
    if (await voltarLink.isVisible()) {
      await voltarLink.click();
      await recPage.waitForURL((url) => /^\/agricola\/safras\/[^/]+$/.test(url.pathname), {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
    }
    const tabPlantar = recPage.locator('main [role="tab"]').filter({ hasText: /Plantar/i }).first();
    await tabPlantar.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
    if (await tabPlantar.isVisible()) {
      await tabPlantar.click();
      await recPage.waitForTimeout(500);
    }
  };

  const clicarPassoSPA = async (regex, urlPart) => {
    const btn = recPage.locator("main a").filter({ hasText: regex }).first();
    await btn.scrollIntoViewIfNeeded();
    await recPage.waitForTimeout(300);
    if (await btn.isVisible()) {
      await btn.click();
      await recPage.waitForURL((url) => url.pathname.includes(urlPart), {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
    }
  };

  // Cena 1: Saudação (rolar até Sequência Operacional)
  const d1 = msFor("cena-01-saudacao");
  await recPage.evaluate(() => window.scrollTo({ top: 430, behavior: "smooth" }));
  await recPage.waitForTimeout(d1);

  // Cena 2: Aba "2 Plantar" (rolar pelos 3 passos)
  const d2 = msFor("cena-02-visao-etapa2");
  const tabPlantar = recPage.locator("main button").filter({ hasText: /Plantar/i }).first();
  if (await tabPlantar.isVisible()) {
    await tabPlantar.click();
  }
  await recPage.waitForTimeout(500);
  await recPage.evaluate(() => window.scrollTo({ top: 760, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d2 * 0.5));
  await recPage.evaluate(() => window.scrollTo({ top: 520, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(600, d2 - Math.round(d2 * 0.5) - 500));

  // Cena 3: Solicitações de Compra da safra
  const d3 = msFor("cena-03-compras-safra");
  await clicarPassoSPA(/Solicitar compra para a safra/i, "/compras");
  await recPage.waitForTimeout(Math.max(1200, d3 - 400));

  // Cena 4: Abrir dialog "Nova Solicitação" (sem salvar)
  const d4 = msFor("cena-04-compras-dialog");
  const btnNovaSol = recPage
    .locator("main button")
    .filter({ hasText: /Nova Solicitação/i })
    .first();
  if (await btnNovaSol.isVisible()) {
    await btnNovaSol.click();
  }
  await recPage.waitForTimeout(Math.max(1200, d4 - 1600));
  const btnCancelarSol = recPage
    .locator('[data-slot="dialog-content"] button')
    .filter({ hasText: /Cancelar|Fechar/i })
    .first();
  if (await btnCancelarSol.isVisible()) {
    await btnCancelarSol.click();
    await recPage.waitForTimeout(300);
  }
  await voltarPainelSPA();

  // Cena 4b: Gerar OS na Safra + acompanhar no Módulo Campo
  const d4b = msFor("cena-04b-os-campo");
  await recPage.goto(`${BASE_URL}/agricola/safras/440ded37-b468-4618-849b-250b2394d532/tarefas`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(Math.round(d4b * 0.45));
  await recPage.goto(`${BASE_URL}/dashboard/operacional/campo/tarefas`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(Math.max(1200, d4b - Math.round(d4b * 0.45) - 600));
  await recPage.goto(`${BASE_URL}/agricola/safras/440ded37-b468-4618-849b-250b2394d532`, {
    waitUntil: "domcontentloaded",
  });
  await recPage.waitForTimeout(600);

  // Cena 5: "Lançar operação" + abrir "Nova Operação desta Safra"
  const d5 = msFor("cena-05-operacao-plantio");
  await clicarPassoSPA(/Lançar operação/i, "/operacoes");
  await recPage.waitForTimeout(Math.round(d5 * 0.45));
  const btnNovaOp = recPage
    .locator("main button")
    .filter({ hasText: /Nova Operação/i })
    .first();
  if (await btnNovaOp.isVisible()) {
    await btnNovaOp.click();
  }
  await recPage.waitForTimeout(Math.max(1000, d5 - Math.round(d5 * 0.45) - 400));

  // Cena 6: Fechar modal de operação, rolar lista de operações e explicar resultado
  const d6 = msFor("cena-06-operacao-resultado");
  const btnCancelarOp = recPage
    .locator('[data-slot="dialog-content"] button')
    .filter({ hasText: /Cancelar|Fechar/i })
    .first();
  if (await btnCancelarOp.isVisible()) {
    await btnCancelarOp.click();
    await recPage.waitForTimeout(300);
  }
  await recPage.evaluate(() => window.scrollTo({ top: 520, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(1200, d6 - 1600));
  await voltarPainelSPA();

  // Cena 7: "Ver estoque da safra" (saldo atual + lotes consumidos)
  const d7 = msFor("cena-07-estoque-safra");
  await clicarPassoSPA(/Ver estoque da safra/i, "/estoque");
  await recPage.waitForTimeout(Math.round(d7 * 0.4));
  await recPage.evaluate(() => window.scrollTo({ top: 480, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(1200, d7 - Math.round(d7 * 0.4) - 2400));
  await voltarPainelSPA();
  console.log("[DEBUG] URL apos Cena 7:", recPage.url());

  // Cena 8: Precisa de atenção (Checklist de Preparo do Solo)
  const d8 = msFor("cena-08-precisa-atencao");
  const precisaAtencao = recPage.locator("main").getByText("Precisa de atenção").first();
  if (await precisaAtencao.isVisible()) {
    await precisaAtencao.scrollIntoViewIfNeeded();
  }
  await recPage.waitForTimeout(d8);

  // Cena 9: Encerramento no Painel da Safra (Saúde + Linha do Tempo)
  const d9 = msFor("cena-09-encerramento");
  await recPage.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await recPage.waitForTimeout(d9);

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
