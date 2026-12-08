import { createServer } from "node:http";
import { Room, Server, connectClientToRoom, createAuthContext, matchMaker, type Client } from "@colyseus/core";
import { WebSocketClient, WebSocketTransport } from "@colyseus/ws-transport";
import type WebSocket from "ws";
import { RELAY_ROOM_TYPE, type HostedRelayReply } from "../../../shared/protocol.js";
import { HostedGameError, getHostedRooms } from "./HostedRooms.js";

class HostedRelayRoom extends Room {
  maxClients = 1;
  patchRate = null;
  private token?: string;
  private timer: ReturnType<typeof setTimeout> | undefined;

  onCreate(): void {
    this.onMessage("attach", async (client, token: unknown) => {
      if (typeof token !== "string" || this.token) return this.unauthorized();
      const reply = await this.dispatch({ action: "sync", token });
      if (reply.ok && this.clients.includes(client) && !this.token) {
        this.token = token;
        if ((reply.frame.state as { phase: string }).phase !== "finished") this.watch(client, reply.frame.version);
        else clearTimeout(this.timer);
      }
      return reply;
    });
    this.onMessage("command", async (_client, input: unknown) => {
      if (!this.token) return this.unauthorized();
      if (!input || typeof input !== "object" || !("message" in input) || typeof input.message !== "string") {
        return { ok: false, status: 400, message: "Messaggio non valido." } satisfies HostedRelayReply;
      }
      const payload = "payload" in input ? input.payload : undefined;
      return this.dispatch({ action: "message", token: this.token, message: input.message, payload });
    });
  }

  onJoin(client: Client): void {
    this.timer = setTimeout(() => client.leave(), 12_000);
    this.timer.unref();
  }

  onLeave(): void {
    clearTimeout(this.timer);
  }

  private unauthorized(): HostedRelayReply {
    return { ok: false, status: 401, message: "Il posto non è disponibile." };
  }

  private async dispatch(request: object): Promise<HostedRelayReply> {
    try {
      const result = await getHostedRooms().dispatch(request);
      if ("state" in result) return { ok: true, frame: result };
    } catch (error) {
      if (error instanceof HostedGameError) return { ok: false, status: error.status, message: error.message };
      console.error("Astro Guilds Colyseus relay", error instanceof Error ? error.message : "Errore sconosciuto");
    }
    return { ok: false, status: 503, message: "Il server di gioco non è disponibile." };
  }

  private watch(client: Client, version: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      const reply = await this.dispatch({ action: "sync", token: this.token });
      if (!this.clients.includes(client)) return;
      if (!reply.ok) {
        if (reply.status === 401 || reply.status === 404) client.leave();
        else this.watch(client, version);
        return;
      }
      if (reply.frame.version !== version) client.send("snapshot", reply.frame);
      if ((reply.frame.state as { phase: string }).phase !== "finished") this.watch(client, reply.frame.version);
    }, 850);
    this.timer.unref();
  }
}

let relayReady: Promise<unknown> | undefined;

function startRelay(): Promise<unknown> {
  const server = new Server({
    greet: false,
    auth: false,
    transport: new WebSocketTransport({ server: createServer(), pingInterval: 0 }),
  });
  server.define(RELAY_ROOM_TYPE, HostedRelayRoom);
  return server.serverless();
}

export async function connectColyseusRelay(socket: WebSocket): Promise<void> {
  socket.on("error", () => socket.close());
  try {
    await (relayReady ??= startRelay());
    if (socket.readyState !== socket.OPEN) return;
    // Reserve the short-lived relay on the same instance that accepted the
    // socket. Real room IDs and player tokens live in Redis, not MatchMaker.
    const reservation = await matchMaker.create(RELAY_ROOM_TYPE, {});
    if (socket.readyState !== socket.OPEN) return;
    const client = new WebSocketClient(reservation.sessionId, socket);
    await connectClientToRoom(matchMaker.getLocalRoomById(reservation.roomId), client, createAuthContext({ headers: {} }), {});
  } catch (error) {
    console.error("Astro Guilds Colyseus connection", error instanceof Error ? error.message : "Errore sconosciuto");
    socket.close(1011);
  }
}
