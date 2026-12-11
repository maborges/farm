import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.resolve(__dirname, "../../apps/web/package.json")
);
const { chromium } = require("@playwright/test");

const WEB_URL = process.env.VIDEO_BASE_URL || "http://127.0.0.1:3000";
const CAMPO_URL = process.env.VIDEO_CAMPO_URL || "http://127.0.0.1:3002";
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

async function navigatePWA(page, targetPath) {
  const link = page.locator(`a[href="${targetPath}"]`).first();
  if (await link.isVisible().catch(() => false)) {
    await link.click();
    await page.waitForURL((url) => url.pathname === targetPath || url.pathname.startsWith(`${targetPath}/`), {
      timeout: 10000,
    }).catch(() => {});
  } else {
    await page.evaluate((p) => {
      window.history.pushState({}, "", p);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, targetPath);
  }
  await page.waitForTimeout(450);
  if (page.url().includes("/pin")) {
    const pinBox = page.locator('input[type="password"], input[inputmode="numeric"]').first();
    if (await pinBox.isVisible().catch(() => false)) {
      await pinBox.fill("123456");
      await page.locator('button[type="submit"]').first().click().catch(() => {});
      await page.waitForTimeout(900);
    }
  }
}

async function main() {
  if (!LOGIN_EMAIL || !LOGIN_PASSWORD) {
    throw new Error(
      "Defina VIDEO_LOGIN_EMAIL e VIDEO_LOGIN_PASSWORD para gerar os códigos de ativação."
    );
  }

  fs.mkdirSync(RAW_DIR, { recursive: true });
  for (const old of fs.readdirSync(RAW_DIR)) {
    if (old.endsWith(".webm")) fs.unlinkSync(path.join(RAW_DIR, old));
  }

  const browser = await chromium.launch({ headless: true });

  // 1) Obter dois códigos de ativação na retaguarda Web (1 para celular, 1 para tablet)
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const adminPage = await adminCtx.newPage();
  await adminPage.goto(`${WEB_URL}/login`, { waitUntil: "domcontentloaded" });
  await adminPage.locator('input[type="email"], input[name="email"]').first().fill(LOGIN_EMAIL);
  await adminPage.locator('input[type="password"]').first().fill(LOGIN_PASSWORD);
  await adminPage.locator('button[type="submit"]').first().click();
  await adminPage.waitForURL((url) => !url.pathname.includes("/login"), {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await adminPage.waitForTimeout(1500);

  const [mobileCode, tabletCode] = await adminPage.evaluate(async () => {
    const token = localStorage.getItem("access_token") || localStorage.getItem("token") || "";
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const usersRes = await fetch("/api/v1/team/users", { headers, credentials: "include" });
    const usersData = await usersRes.json();
    const users = Array.isArray(usersData) ? usersData : usersData.items || usersData.users || [];
    const firstUserId = users[0]?.user_id || users[0]?.usuario_id || users[0]?.id;

    const fazRes = await fetch("/api/v1/unidades-produtivas", { headers, credentials: "include" });
    const fazData = await fazRes.json();
    const fazendas = Array.isArray(fazData) ? fazData : fazData.items || fazData.data || [];
    const firstFazendaId = fazendas[0]?.id;

    const createDevice = async (label) => {
      const devRes = await fetch("/api/v1/campo/devices", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          nome: `${label} ${new Date().toISOString().slice(11, 19)}`,
          user_id: firstUserId,
          fazenda_ids: firstFazendaId ? [firstFazendaId] : [],
          expires_days: 30,
          modulos: ["agricola"],
        }),
      });
      if (!devRes.ok) {
        throw new Error(`Falha ao criar dispositivo: ${devRes.status} ${await devRes.text()}`);
      }
      return (await devRes.json()).activation_code;
    };

    return [await createDevice("Celular Campo"), await createDevice("Tablet Cabine")];
  });
  await adminCtx.close();
  console.log("[INFO] Códigos gerados -> Celular:", mobileCode, "| Tablet:", tabletCode);

  const t0 = Date.now();

  // 2) Gravar fluxo principal no CELULAR (412x860, deviceScaleFactor 1 = 1:1 sem borda cinza)
  const mobileCtx = await browser.newContext({
    viewport: { width: 412, height: 860 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    recordVideo: { dir: RAW_DIR, size: { width: 412, height: 860 } },
  });
  await mobileCtx.addInitScript(() => {
    try { localStorage.setItem("theme", "light"); } catch {}
    document.documentElement.classList.remove("dark");
  });

  const mPage = await mobileCtx.newPage();
  mPage.on("framenavigated", (frame) => {
    if (frame === mPage.mainFrame()) console.log("[MOBILE NAV]", frame.url());
  });

  // Cena 1: Ativação no celular
  await mPage.goto(`${CAMPO_URL}/activate`, { waitUntil: "domcontentloaded" });
  await mPage.waitForTimeout(msFor("cena-01-saudacao", 10));

  // Cena 2: Preencher código + PIN e ativar
  const d2 = msFor("cena-02-ativacao-pin", 11);
  const codeInput = mPage.locator('input[name="activation_code"], input[placeholder*="Código" i]').first();
  const pinInput = mPage.locator('input[name="pin"]').first();
  const pinConfirmInput = mPage.locator('input[name="pin_confirm"]').first();
  if (await codeInput.isVisible().catch(() => false)) {
    await codeInput.fill(mobileCode);
    await mPage.waitForTimeout(500);
    await pinInput.fill("123456");
    await mPage.waitForTimeout(400);
    await pinConfirmInput.fill("123456");
    await mPage.waitForTimeout(500);
    await mPage.locator('button[type="submit"]').first().click();
    await mPage.waitForURL((url) => !url.pathname.includes("/activate"), {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    }).catch(() => {});
    await mPage.waitForTimeout(Math.max(1500, d2 - 2200));
  } else {
    await mPage.waitForTimeout(d2);
  }

  // Cena 3: Home no celular
  await mPage.waitForTimeout(msFor("cena-03-home-pwa", 11));

  // Cena 4: Tarefas no celular
  await navigatePWA(mPage, "/tarefas");
  await mPage.waitForTimeout(Math.max(1200, msFor("cena-04-tarefas-offline", 11) - 450));

  // Cena 5: Agricultura e Caderno no celular
  const d5 = msFor("cena-05-agricultura-caderno", 10);
  await navigatePWA(mPage, "/agricultura");
  await mPage.waitForTimeout(Math.round(d5 * 0.45));
  await navigatePWA(mPage, "/caderno");
  await mPage.waitForTimeout(Math.max(1200, d5 - Math.round(d5 * 0.45) - 900));

  // Cena 6: Sincronização no celular
  await navigatePWA(mPage, "/sync");
  await mPage.waitForTimeout(Math.max(1200, msFor("cena-06-sync-offline", 11) - 450));

  const mobileVideoPath = await mPage.video().path();
  await mobileCtx.close();
  const finalMobileWebm = path.join(RAW_DIR, "captura-mobile.webm");
  fs.renameSync(mobileVideoPath, finalMobileWebm);

  // 3) Gravar principais páginas em TABLET (1180x820 paisagem, touch)
  // Pré-ativa o contexto tablet sem gravar a tela de ativação, para abrir direto em /home
  const tabletCtx = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    deviceScaleFactor: 1,
    hasTouch: true,
    recordVideo: { dir: RAW_DIR, size: { width: 1180, height: 820 } },
  });
  await tabletCtx.addInitScript(() => {
    try { localStorage.setItem("theme", "light"); } catch {}
    document.documentElement.classList.remove("dark");
  });

  const tPage = await tabletCtx.newPage();
  tPage.on("framenavigated", (frame) => {
    if (frame === tPage.mainFrame()) console.log("[TABLET NAV]", frame.url());
  });

  // Ativa rapidamente no tablet para cair em /home antes das cenas de tablet
  const tTabletStart = Date.now();
  await tPage.goto(`${CAMPO_URL}/activate`, { waitUntil: "domcontentloaded" });
  const tCode = tPage.locator('input[name="activation_code"], input[placeholder*="Código" i]').first();
  await tCode.waitFor({ state: "visible", timeout: 15000 });
  await tCode.fill(tabletCode);
  await tPage.locator('input[name="pin"]').first().fill("123456");
  await tPage.locator('input[name="pin_confirm"]').first().fill("123456");
  await tPage.locator('button[type="submit"]').first().click();
  await tPage.waitForURL((url) => url.pathname.includes("/home"), {
    waitUntil: "domcontentloaded",
    timeout: 25000,
  });
  await tPage.waitForTimeout(800);
  const tabletOffsetSec = Math.max(0, (Date.now() - tTabletStart) / 1000);
  console.log("[INFO] Tablet chegou em /home em", tabletOffsetSec.toFixed(2), "s");
  fs.writeFileSync(
    path.join(RAW_DIR, "tablet-offset.json"),
    JSON.stringify({ offset_sec: Number(tabletOffsetSec.toFixed(2)) })
  );

  // Marca o início real da parte Tablet no tempo certo:
  // Cena 7: Principais páginas no Tablet (/home -> /tarefas -> /agricultura)
  const d7 = msFor("cena-07-tablet-cabine", 12);
  const part7 = Math.round(d7 / 3);
  await tPage.waitForTimeout(part7);
  await navigatePWA(tPage, "/tarefas");
  await tPage.waitForTimeout(part7);
  await navigatePWA(tPage, "/agricultura");
  await tPage.waitForTimeout(Math.max(1200, d7 - part7 * 2 - 900));

  // Cena 8: /sync e /home no Tablet para encerrar
  const d8 = msFor("cena-08-encerramento", 10);
  await navigatePWA(tPage, "/sync");
  await tPage.waitForTimeout(Math.round(d8 * 0.45));
  await navigatePWA(tPage, "/home");
  await tPage.waitForTimeout(Math.max(1200, d8 - Math.round(d8 * 0.45) - 900));

  const tabletVideoPath = await tPage.video().path();
  await tabletCtx.close();
  await browser.close();

  const finalTabletWebm = path.join(RAW_DIR, "captura-tablet.webm");
  fs.renameSync(tabletVideoPath, finalTabletWebm);

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`[OK] Capturas concluídas em ${elapsed}s -> mobile + tablet`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
