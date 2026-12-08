import { HostedGameError, HostedRooms } from "../../../server/src/hosted/HostedRooms.js";
import { getRoomStore } from "../../../server/src/hosted/RoomStore.js";

export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  try {
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > 32_768) return Response.json({ error: "Richiesta troppo grande." }, { status: 413, headers });
    const input: unknown = JSON.parse(new TextDecoder().decode(buffer));
    const delay = Number(process.env.ASTRO_BOT_DELAY_MS ?? "650");
    const rooms = new HostedRooms(getRoomStore(), Date.now, Number.isInteger(delay) && delay >= 5 && delay <= 6000 ? delay : 650);
    return Response.json(await rooms.dispatch(input), { headers });
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ error: "Richiesta non valida." }, { status: 400, headers });
    if (error instanceof HostedGameError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("Astro Guilds API", error instanceof Error ? error.message : "Errore sconosciuto");
    return Response.json({ error: "Il server di gioco non è disponibile." }, { status: 503, headers });
  }
}
