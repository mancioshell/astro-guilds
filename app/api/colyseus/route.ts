import { upgradeWebSocket } from "@vercel/functions";
import { connectColyseusRelay } from "../../../server/src/hosted/ColyseusRelay.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    const headers = { "cache-control": "no-store", "x-astro-deployment": process.env.VERCEL_DEPLOYMENT_ID ?? "" };
    return Response.json({ error: "È richiesta una connessione WebSocket." }, { status: 426, headers });
  }
  return upgradeWebSocket(connectColyseusRelay, { maxPayload: 16_384 });
}
