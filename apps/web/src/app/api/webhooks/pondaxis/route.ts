import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getBackendOrigin(): string {
  const raw = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
  return raw.endsWith("/api/v1") ? raw.replace(/\/api\/v1$/, "") : raw;
}

function verifyLocalHmacIfConfigured(
  rawBody: string,
  pathname: string,
  timestamp: string,
  signature: string
): boolean | null {
  const secret = process.env.PONDAXIS_WEBHOOK_SECRET;
  if (!secret) return null;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }
  if (!signature.startsWith("sha256=")) return false;
  const message = `POST\n${pathname}\n${timestamp}\n${rawBody}`;
  const expectedBase64 = crypto
    .createHmac("sha256", secret)
    .update(message, "utf8")
    .digest("base64");
  const expectedHeader = `sha256=${expectedBase64}`;
  const a = Buffer.from(expectedHeader, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const rawBuffer = await request.arrayBuffer();
  const rawBody = Buffer.from(rawBuffer).toString("utf8");
  const timestamp = request.headers.get("x-tara-timestamp") ?? "";
  const signature = request.headers.get("x-tara-signature") ?? "";
  const eventId = request.headers.get("x-tara-event-id") ?? "";
  const accountId = request.headers.get("x-tara-account-id") ?? "";

  const localCheck = verifyLocalHmacIfConfigured(
    rawBody,
    request.nextUrl.pathname,
    timestamp,
    signature
  );
  if (localCheck === false) {
    return NextResponse.json({ detail: "Assinatura Pondaxis inválida ou expirada." }, { status: 401 });
  }

  try {
    const response = await fetch(`${getBackendOrigin()}/api/v1/integracoes/balanca/events`, {
      method: "POST",
      headers: {
        "content-type": request.headers.get("content-type") ?? "application/json",
        "x-tara-event-id": eventId,
        "x-tara-account-id": accountId,
        "x-tara-timestamp": timestamp,
        "x-tara-signature": signature,
        "x-pondaxis-original-path": request.nextUrl.pathname,
      },
      body: rawBuffer,
    });

    if (response.status === 204) {
      return new NextResponse(null, { status: 204 });
    }
    const text = await response.text();
    return new NextResponse(text || null, {
      status: response.status,
      headers: { "content-type": response.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return NextResponse.json({ detail: "Backend indisponível para processar webhook." }, { status: 503 });
  }
}
