import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.resolve(__dirname, "../../apps/web/package.json")
);
const { chromium } = require("@playwright/test");

const BASE_URL = process.env.VIDEO_BASE_URL || "http://127.0.0.1:3100";
const TIMINGS_PATH = path.join(__dirname, "timings.json");
const RAW_DIR = path.join(__dirname, "raw");

const timings = JSON.parse(fs.readFileSync(TIMINGS_PATH, "utf-8"));
const sceneMap = Object.fromEntries(timings.scenes.map((s) => [s.id, s]));

function msFor(id, fallbackSec = 10) {
  const scene = sceneMap[id];
  if (!scene) return fallbackSec * 1000;
  return Math.round((scene.duration + scene.pause_after) * 1000);
}

async function smoothScrollTo(page, selector, offsetY = -88) {
  await page.evaluate(
    ({ sel, offset }) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    },
    { sel: selector, offset: offsetY }
  );
}

async function main() {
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
  const t0 = Date.now();

  // Cena 1: Saudação na seção de planos
  await page.goto(`${BASE_URL}/#planos`, { waitUntil: "networkidle" });
  await smoothScrollTo(page, "#planos", -60);
  await page.waitForTimeout(msFor("cena-01-saudacao"));

  // Cena 2: Planos + aviso de valores vigentes
  const d2 = msFor("cena-02-planos-aviso");
  await smoothScrollTo(page, "#planos", 180);
  await page.waitForTimeout(d2);

  // Cena 3: Entrar em /register (Aba Simulação - Step 1)
  const d3 = msFor("cena-03-aba-simulacao");
  await page.goto(`${BASE_URL}/register`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  const numInputs = page.locator('input[type="number"]');
  if ((await numInputs.count()) >= 4) {
    await numInputs.nth(0).fill("500");
    await page.waitForTimeout(800);
    await numInputs.nth(1).fill("100");
    await page.waitForTimeout(800);
    await numInputs.nth(2).fill("200");
    await page.waitForTimeout(800);
    await numInputs.nth(3).fill("2");
  }
  const remainingD3 = Math.max(1000, d3 - 3900);
  await page.waitForTimeout(remainingD3);

  // Cena 4: Resumo HEq e pacotes na simulação
  const d4 = msFor("cena-04-heq-resumo");
  await page.evaluate(() => window.scrollTo({ top: 320, behavior: "smooth" }));
  await page.waitForTimeout(d4);

  // Cena 5: Avançar para Step 2 (Cadastro - campos obrigatórios)
  const d5 = msFor("cena-05-cadastro-obrigatorios");
  const nextStepBtn = page
    .locator("button")
    .filter({ hasText: /Continuar|Avançar|Próximo|Selecionar|Cadastrar/i })
    .last();
  if (await nextStepBtn.isVisible()) {
    await nextStepBtn.click();
    await page.waitForTimeout(1000);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.waitForTimeout(600);

  const fillByPlaceholder = async (ph, val) => {
    const loc = page.locator(`input[placeholder*="${ph}"]`).first();
    if (await loc.isVisible()) await loc.fill(val);
  };

  await fillByPlaceholder("Fazenda São José", "Fazenda Santa Maria");
  await fillByPlaceholder("Seu nome", "Maria Oliveira");
  await fillByPlaceholder("joaosilva", "mariaoliveira");
  await fillByPlaceholder("contato@fazenda.com", "maria@santamaria.agr.br");
  const passInputs = page.locator('input[type="password"]');
  if ((await passInputs.count()) >= 2) {
    await passInputs.nth(0).fill("Fazenda@2026");
    await passInputs.nth(1).fill("Fazenda@2026");
  }
  await page.waitForTimeout(Math.max(1000, d5 - 1600));

  // Cena 6: Campos não obrigatórios importantes (CNPJ/CPF, Apelido, CPF, WhatsApp)
  const d6 = msFor("cena-06-cadastro-opcionais");
  await fillByPlaceholder("000.000.000-00 ou", "12.345.678/0001-90");
  await page.waitForTimeout(700);
  await fillByPlaceholder("Como quer ser chamado", "Maria");
  await page.waitForTimeout(700);
  await fillByPlaceholder("000.000.000-00", "123.456.789-00");
  await page.waitForTimeout(700);
  await fillByPlaceholder("(00) 00000-0000", "(43) 99999-1234");
  await page.waitForTimeout(Math.max(1000, d6 - 2100));

  // Cena 7: Revisar e Confirmar (Step 3 - 14 dias grátis sem cartão)
  const d7 = msFor("cena-07-teste-14-dias");
  const reviewBtn = page
    .locator("button")
    .filter({ hasText: /Revisar e Confirmar/i })
    .first();
  if (await reviewBtn.isVisible()) {
    await reviewBtn.click();
    await page.waitForTimeout(1000);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.waitForTimeout(Math.max(1000, d7 - 1000));

  // Cena 8: Encerramento ("Até lá!") antes dos 4s finais
  await page.waitForTimeout(msFor("cena-08-encerramento"));

  const videoPath = await page.video().path();
  await context.close();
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
