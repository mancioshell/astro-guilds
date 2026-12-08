import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client, type Room } from "@colyseus/sdk";
import type { BotProfileSelection } from "../shared/bots.js";
import { ACTIVE_GAMES_PATH, ROOM_TYPE, type ActiveGameSeat, type ActiveGameStatus, type RoomReply, type TurnOptions } from "../shared/protocol.js";
import type { GameMove, MoveRequest, RoleId } from "../shared/types.js";
import { GameState } from "../server/src/schema/GameState.js";

const root = fileURLToPath(new URL("../", import.meta.url));

async function until<T>(check: () => T | undefined | Promise<T | undefined>, label: string, milliseconds = 8000): Promise<T> {
  const expires = Date.now() + milliseconds;
  do {
    const result = await check();
    if (result !== undefined) return result;
    await delay(15);
  } while (Date.now() < expires);
  throw new Error(`Attesa scaduta: ${label}`);
}

async function freePort(): Promise<number> {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert(address && typeof address !== "string");
  socket.close();
  await once(socket, "close");
  return address.port;
}

function decide(options: TurnOptions): GameMove {
  const confirmation = options.moves.find((move) => move.kind === "confirmRole");
  if (confirmation) return confirmation;
  const roles: RoleId[] = ["recruiter", "engineer", "commander", "producer", "explorer", "merchant", "researcher-1"];
  for (const role of roles) {
    const candidate = options.moves.find((move) => move.kind === "chooseRole" && move.role === role);
    if (candidate) return candidate;
  }
  return options.moves.find((move) => move.kind === "transferDrone" && move.from === "parking")
    ?? options.moves.find((move) => move.kind !== "pass" && move.kind !== "transferDrone" && !(move.kind === "build" && move.rearrange))
    ?? options.moves[0]!;
}

test("i client condividono la partita, possono sospenderla e proseguono fino alla classifica", { timeout: 65_000 }, async (t) => {
  const port = await freePort();
  const endpoint = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["--import", "tsx", "server/src/index.ts"], {
    cwd: root,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), ASTRO_BOT_DELAY_MS: "5", ASTRO_RECONNECT_SECONDS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => { log += String(data); });
  const exited = once(server, "exit");
  const rooms: Room<any, GameState>[] = [];
  t.after(async () => {
    await Promise.race([
      Promise.allSettled(rooms.filter((room) => room.connection.isOpen).map((room) => room.leave())),
      delay(1500, undefined, { ref: false }),
    ]);
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await exited;
  });

  await until(async () => {
    if (server.exitCode !== null) throw new Error(log);
    try { if ((await fetch(`${endpoint}/health`)).ok) return true; }
    catch { /* Il processo sta aprendo la porta locale. */ }
  }, "avvio del server");

  const client = new Client(endpoint);
  const seatFor = (room: Room<any, GameState>): ActiveGameSeat => ({ roomId: room.roomId, playerId: room.sessionId, token: room.reconnectionToken });
  const listGames = async (...seats: ActiveGameSeat[]) => {
    const result = await client.http.post(ACTIVE_GAMES_PATH, { body: seats });
    return (result.data as { games: ActiveGameStatus[] }).games;
  };
  let host = await client.create<GameState>(ROOM_TYPE, { name: "Ada", capacity: 2, recruitmentInTurnOrder: true }, GameState);
  host.reconnection.enabled = false;
  rooms.push(host);
  const guest = await new Client(endpoint).joinById<GameState>(host.roomId, { name: "Elio" }, GameState);
  guest.reconnection.enabled = false;
  rooms.push(guest);
  await until(() => host.state?.players.length === 2 ? true : undefined, "ingresso nella lobby");
  assert.deepEqual(await guest.request<undefined, RoomReply>("start"), { ok: false, error: "hostOnly" });
  assert.deepEqual(await guest.request<string, RoomReply>("voteOpening", host.sessionId), { ok: true });
  await until(() => host.state.players.find(({ id }) => id === guest.sessionId)?.openingVote === host.sessionId ? true : undefined, "replica del voto");
  assert.deepEqual(await host.request<undefined, RoomReply>("start"), { ok: true });
  await until(() => guest.state?.phase === "roleSelection" ? true : undefined, "sincronizzazione della partita");
  assert.equal(guest.state.ships.length, 2);
  assert.equal(guest.state.roles.length, 7);
  assert.deepEqual(guest.state.players.map(({ prestige }) => prestige), [-1, -1]);
  assert.deepEqual(await guest.request<undefined, { prestige: number }>("score"), { prestige: 0 });

  const first = await host.request<undefined, TurnOptions>("options");
  const move = first.moves.find((entry) => entry.kind === "chooseRole" && entry.role === "recruiter")!;
  assert.deepEqual(await guest.request<MoveRequest, RoomReply>("move", { revision: first.revision, move }), { ok: false, error: "notYourTurn" });
  assert.deepEqual(await host.request<MoveRequest, RoomReply>("move", { revision: 0, move }), { ok: false, error: "staleRevision" });
  assert.deepEqual(await host.request<MoveRequest, RoomReply>("move", { revision: first.revision, move }), { ok: true });
  await until(() => guest.state.pendingRole === "recruiter" ? true : undefined, "scelta provvisoria condivisa");
  assert.equal(guest.state.phase, "roleSelection");
  assert.equal(guest.state.colonyDrones, 2);
  const pending = await host.request<undefined, TurnOptions>("options");
  assert.deepEqual(pending.moves, [{ kind: "confirmRole" }, { kind: "cancelRole" }]);
  assert.deepEqual(await host.request<MoveRequest, RoomReply>("move", { revision: pending.revision, move: { kind: "cancelRole" } }), { ok: true });
  await until(() => guest.state.pendingRole === "" ? true : undefined, "annullamento condiviso");
  const next = await host.request<undefined, TurnOptions>("options");
  assert.deepEqual(await host.request<MoveRequest, RoomReply>("move", { revision: next.revision, move }), { ok: true });
  const second = await host.request<undefined, TurnOptions>("options");
  assert.deepEqual(await host.request<MoveRequest, RoomReply>("move", { revision: second.revision, move: { kind: "confirmRole" } }), { ok: true });
  await until(() => guest.state.phase === "recruit" ? true : undefined, "avvio del ruolo confermato");

  const original = seatFor(host);
  const previousRevisionAtSuspend = guest.state.revision;
  assert.deepEqual(await listGames({ ...original, token: `${original.roomId}:completamente-errato` }), []);
  assert.equal((await listGames(original))[0]?.connection, "connected");
  assert.deepEqual(await host.request<undefined, RoomReply>("suspend"), { ok: true });
  await host.leave(false);
  await until(async () => (await listGames(original))[0]?.connection === "suspended" ? true : undefined, "posto sospeso nel server");

  const otherRoom = await client.create<GameState>(ROOM_TYPE, { name: "Seconda gilda", capacity: 2, balancedGame: true }, GameState);
  otherRoom.reconnection.enabled = false;
  rooms.push(otherRoom);
  const botProfile = { playerId: "bot:1", difficulty: "cadet", personality: "shipping" } satisfies BotProfileSelection;
  assert.deepEqual(await otherRoom.request<BotProfileSelection, RoomReply>("setBotProfile", botProfile), { ok: true });
  assert.deepEqual(await otherRoom.request<undefined, RoomReply>("start"), { ok: true });
  await until(() => otherRoom.state?.phase === "roleSelection" ? true : undefined, "avvio della variante Balanced Game");
  assert.equal(otherRoom.state.balancedGame, true);
  assert.deepEqual(otherRoom.state.botProfiles[0]?.toJSON(), botProfile);
  assert.deepEqual(otherRoom.state.players.map(({ credits }) => credits), [3, 2]);
  await delay(1150);
  assert.deepEqual((await listGames(original, seatFor(otherRoom))).map((game) => game.connection), ["suspended", "connected"]);
  await otherRoom.leave();
  assert.equal(guest.state.revision, previousRevisionAtSuspend);

  host = await client.reconnect<GameState>(original.token, GameState);
  host.reconnection.enabled = false;
  rooms.push(host);
  await until(() => host.state?.phase === "recruit" ? true : undefined, "ritorno alla fase sospesa");
  assert.equal(host.sessionId, original.playerId);
  assert.equal(host.state.revision, previousRevisionAtSuspend);
  assert.equal(host.state.recruitmentInTurnOrder, true);
  assert.deepEqual(await listGames(original), []);
  assert.equal((await listGames(seatFor(host)))[0]?.yourTurn, true);

  assert.deepEqual(await guest.request<string, RoomReply>("chat", "Buona partita!"), { ok: true });
  await until(() => host.state.chat.some(({ message }) => message === "Buona partita!") ? true : undefined, "replica della chat");
  await guest.leave();
  await until(() => host.state.players.find(({ id }) => id === guest.sessionId)?.isBot ? true : undefined, "subentro del bot");

  let previousRevision = -1;
  for (let count = 0; count < 450; count++) {
    const phase = await until(() => {
      const state = host.state;
      if (state.phase === "finished") return "finished";
      const simultaneous = state.players.some(({ recruitmentRevision, warehouseRevision }) => recruitmentRevision > 0 || warehouseRevision > 0);
      const player = state.players.find(({ id }) => id === host.sessionId);
      const revision = simultaneous
        ? player?.recruitmentRevision || player?.warehouseRevision || undefined
        : state.activePlayerId === host.sessionId ? state.revision : undefined;
      if (revision !== undefined && revision !== previousRevision) return state.phase;
    }, "turno del giocatore o classifica");
    if (phase === "finished") break;
    const options = await host.request<undefined, TurnOptions>("options");
    assert(options.moves.length > 0);
    const reply = await host.request<MoveRequest, RoomReply>("move", { revision: options.revision, move: decide(options) });
    assert.deepEqual(reply, { ok: true });
    previousRevision = options.revision;
  }
  assert.equal(host.state.phase, "finished", log);
  assert.equal(host.state.results.length, 2);
  assert.equal(host.state.results[0]!.rank, 1);
  assert(host.state.endReasons.length > 0);
  assert.deepEqual(await listGames(seatFor(host)), []);
});
