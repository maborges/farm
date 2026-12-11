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
  await recPage.waitForTimeout(700);

  // Selecionar a safra de Café Arábica via clique SPA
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
  await recPage.waitForTimeout(800);

  const voltarPainelSPA = async () => {
    const voltarLink = recPage.locator("a").filter({ hasText: /Voltar ao Painel/i }).first();
    if (await voltarLink.isVisible()) {
      await voltarLink.click();
      await recPage.waitForURL((url) => /^\/agricola\/safras\/[^/]+$/.test(url.pathname), {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      await recPage.waitForTimeout(700);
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
  await recPage.waitForTimeout(Math.round(d1 * 0.55));
  await recPage.evaluate(() => window.scrollTo({ top: 680, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(500, d1 - Math.round(d1 * 0.55)));

  // Cena 2: Visão geral Etapa 1 (rolar pelas sequências operacionais)
  const d2 = msFor("cena-02-visao-etapa1");
  await recPage.evaluate(() => window.scrollTo({ top: 860, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.round(d2 * 0.5));
  await recPage.evaluate(() => window.scrollTo({ top: 460, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(500, d2 - Math.round(d2 * 0.5)));

  // Cena 3: Clicar em "Revisar cultivos e áreas" (SPA, sem tela preta!)
  const d3 = msFor("cena-03-revisar-cultivos");
  await clicarPassoSPA(/Revisar cultivos e áreas/i, "/production-units");
  await recPage.waitForTimeout(Math.max(1200, d3 - 1000));
  await voltarPainelSPA();

  // Cena 4: Clicar em "Ver análises de solo" (SPA)
  const d4 = msFor("cena-04-analise-solo");
  await clicarPassoSPA(/Ver análises de solo/i, "/analises-solo");
  await recPage.waitForTimeout(Math.max(1200, d4 - 1300));
  await voltarPainelSPA();

  // Cena 5: Clicar em "Abrir orçamento" (SPA) e apresentar a página com dados
  const d5 = msFor("cena-05-orcamento");
  await clicarPassoSPA(/Abrir orçamento/i, "/orcamento");
  await recPage.waitForTimeout(Math.round(d5 * 0.45));
  await recPage.evaluate(() => window.scrollTo({ top: 420, behavior: "smooth" }));
  await recPage.waitForTimeout(Math.max(800, d5 - Math.round(d5 * 0.45) - 600));

  // Cena 6: Abrir dialog "Adicionar item" no Orçamento (sem salvar)
  const d6 = msFor("cena-06-orcamento-dialog");
  const btnAddItem = recPage
    .locator("main button")
    .filter({ hasText: /Adicionar item|Adicionar primeiro item/i })
    .first();
  if (await btnAddItem.isVisible()) {
    await btnAddItem.scrollIntoViewIfNeeded();
    await btnAddItem.click();
  }
  await recPage.waitForTimeout(Math.round(d6 * 0.5));
  await recPage.evaluate(() => {
    const body = document.querySelector('[data-slot="dialog-body"]');
    if (body) body.scrollTo({ top: 220, behavior: "smooth" });
  });
  await recPage.waitForTimeout(Math.max(800, d6 - Math.round(d6 * 0.5) - 900));
  const btnCancelarOrc = recPage
    .locator('[data-slot="dialog-content"] button')
    .filter({ hasText: /Cancelar/i })
    .first();
  if (await btnCancelarOrc.isVisible()) {
    await btnCancelarOrc.click();
    await recPage.waitForTimeout(300);
  }
  await voltarPainelSPA();

  // Cena 7: Abrir "Planejamento operacional" e simular criação ("Novo plano")
  const d7 = msFor("cena-07-planejamento-op");
  await clicarPassoSPA(/Planejamento operacional/i, "/planejamento-operacional");
  await recPage.waitForTimeout(Math.round(d7 * 0.42));
  const btnNovoPlano = recPage
    .locator("main button")
    .filter({ hasText: /Novo plano|Criar primeiro plano/i })
    .first();
  if (await btnNovoPlano.isVisible()) {
    await btnNovoPlano.click();
  }
  await recPage.waitForTimeout(Math.max(800, d7 - Math.round(d7 * 0.42) - 700));
  const btnCancelarPlano = recPage
    .locator('[data-slot="dialog-content"] button')
    .filter({ hasText: /Cancelar/i })
    .first();
  if (await btnCancelarPlano.isVisible()) {
    await btnCancelarPlano.click();
    await recPage.waitForTimeout(350);
  }

  // Cena 8: Abrir plano existente e dialog "Adicionar tarefa"
  const d8 = msFor("cena-08-planejamento-detalhes");
  const btnVerPlano = recPage
    .locator("main button")
    .filter({ has: recPage.locator("svg.lucide-eye") })
    .first();
  if (await btnVerPlano.isVisible()) {
    await btnVerPlano.click();
    await recPage.waitForTimeout(1000);
  }
  await recPage.waitForTimeout(Math.round(d8 * 0.35));
  const btnAddTarefa = recPage
    .locator("button")
    .filter({ hasText: /Adicionar tarefa|Adicionar primeira tarefa/i })
    .first();
  if (await btnAddTarefa.isVisible()) {
    await btnAddTarefa.click();
  }
  await recPage.waitForTimeout(Math.max(800, d8 - Math.round(d8 * 0.35) - 2300));
  const btnCancelarTarefa = recPage
    .locator('[data-slot="dialog-content"] button')
    .filter({ hasText: /Cancelar/i })
    .first();
  if (await btnCancelarTarefa.isVisible()) {
    await btnCancelarTarefa.click();
    await recPage.waitForTimeout(300);
  }
  const btnFecharSheet = recPage
    .locator('[data-slot="sheet-close"], [data-slot="sheet-content"] button')
    .filter({ has: recPage.locator("svg.lucide-x") })
    .first();
  if (await btnFecharSheet.isVisible()) {
    await btnFecharSheet.click();
    await recPage.waitForTimeout(400);
  }
  await voltarPainelSPA();

  // Cena 9: Precisa de atenção (Checklist + botão Assumir)
  const d9 = msFor("cena-09-precisa-atencao");
  const precisaAtencao = recPage.locator("main").getByText("Precisa de atenção").first();
  if (await precisaAtencao.isVisible()) {
    await precisaAtencao.scrollIntoViewIfNeeded();
  } else {
    await recPage.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
  }
  await recPage.waitForTimeout(d9);

  // Cena 10: Tentar avançar fase sem concluir checklist (mostrar Avanço Bloqueado + Forçar avanço)
  const d10 = msFor("cena-10-bloqueio-avanco");
  const timelineHeading = recPage.locator("main").getByText("Linha do Tempo da Safra").first();
  if (await timelineHeading.isVisible()) {
    await timelineHeading.scrollIntoViewIfNeeded();
  }
  await recPage.waitForTimeout(400);
  const btnProximaFase = recPage.locator("main button").filter({ hasText: /Próxima Fase/i }).first();
  if (await btnProximaFase.isVisible()) {
    await btnProximaFase.click();
    await recPage.waitForTimeout(600);
    const btnConfirmAvanco = recPage
      .locator('[data-slot="dialog-content"] button')
      .filter({ hasText: /Avançar para/i })
      .first();
    if (await btnConfirmAvanco.isVisible()) {
      await btnConfirmAvanco.click();
      await recPage.waitForTimeout(1500);
    }
    const chkForcar = recPage
      .locator('[data-slot="dialog-content"] label')
      .filter({ hasText: /Forçar avanço/i })
      .first();
    if (await chkForcar.isVisible()) {
      await recPage.waitForTimeout(Math.round(d10 * 0.35));
      await chkForcar.click();
    }
    await recPage.waitForTimeout(Math.max(1000, d10 - Math.round(d10 * 0.35) - 2900));
    const btnCancelarAvanco = recPage
      .locator('[data-slot="dialog-content"] button')
      .filter({ hasText: /Cancelar/i })
      .first();
    if (await btnCancelarAvanco.isVisible()) {
      await btnCancelarAvanco.click();
      await recPage.waitForTimeout(400);
    }
  } else {
    await recPage.waitForTimeout(d10);
  }

  // Cena 11: Linha do Tempo + Encerramento
  const d11 = msFor("cena-11-encerramento");
  await recPage.waitForTimeout(d11);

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
