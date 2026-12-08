import { Server, createEndpoint, createRouter, matchMaker } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { ACTIVE_GAMES_BATCH_SIZE, ACTIVE_GAMES_PATH, ROOM_TYPE, type ActiveGameSeat, type ActiveGameStatus } from "../../shared/protocol.js";
import { AstroGuildsRoom } from "./rooms/AstroGuildsRoom.js";

const port = Number(process.env.PORT ?? 2567);
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT deve essere compreso tra 1 e 65535.");

function isSeat(value: unknown): value is ActiveGameSeat {
  if (!value || typeof value !== "object") return false;
  const { roomId, playerId, token } = value as Partial<ActiveGameSeat>;
  const isId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  return isId(roomId) && isId(playerId) && typeof token === "string" && token.startsWith(`${roomId}:`)
    && isId(token.slice(roomId.length + 1));
}

const activeGames = createEndpoint(ACTIVE_GAMES_PATH, { method: "POST" }, async (context) => {
  const seats: unknown = context.body;
  if (!Array.isArray(seats) || seats.length > ACTIVE_GAMES_BATCH_SIZE || !seats.every(isSeat)) {
    return Response.json({ error: "Posti non validi" }, { status: 400 });
  }
  const games: ActiveGameStatus[] = [];
  for (const { roomId, playerId, token } of seats) {
    const room = matchMaker.getLocalRoomById(roomId);
    if (!(room instanceof AstroGuildsRoom)) continue;
    const game = room.activeGameFor(playerId, token.slice(roomId.length + 1));
    if (game) games.push(game);
  }
  return Response.json({ games }, { headers: { "Cache-Control": "no-store" } });
});

const server = new Server({
  greet: false,
  auth: false,
  transport: new WebSocketTransport({ maxPayload: 16 * 1024 }),
  express(app) {
    app.disable("x-powered-by");
    app.get("/health", (_request, response) => response.json({ ok: true }));
    app.get("/", (_request, response) => response.type("text").send("Server Colyseus di Astro Guilds. Avvia l’interfaccia Next.js con npm run dev."));
  },
});

server.define(ROOM_TYPE, AstroGuildsRoom);
server.router = createRouter({ activeGames });
await server.listen(port, host);
console.log(`Astro Guilds in ascolto su http://${host}:${port}`);
