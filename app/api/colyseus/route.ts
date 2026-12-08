import { upgradeWebSocket } from "@vercel/functions";
import { connectColyseusRelay } from "../../../server/src/hosted/ColyseusRelay.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return Response.json({ error: "È richiesta una connessione WebSocket." }, { status: 426 });
  }
  return upgradeWebSocket(connectColyseusRelay, { maxPayload: 16_384 });
}
