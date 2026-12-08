import { HostedGameError, getHostedRooms } from "../../../server/src/hosted/HostedRooms.js";

export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  try {
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > 32_768) return Response.json({ error: "Richiesta troppo grande." }, { status: 413, headers });
    const input: unknown = JSON.parse(new TextDecoder().decode(buffer));
    return Response.json(await getHostedRooms().dispatch(input), { headers });
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ error: "Richiesta non valida." }, { status: 400, headers });
    if (error instanceof HostedGameError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("Astro Guilds API", error instanceof Error ? error.message : "Errore sconosciuto");
    return Response.json({ error: "Il server di gioco non è disponibile." }, { status: 503, headers });
  }
}
