import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { GameView } from "../client/src/gameView.js";
import { BOT_DIFFICULTIES, BOT_PERSONALITIES } from "../shared/bots.js";
import type { BuildingId } from "../shared/buildings.js";
import { resolveFirstOfficer } from "../shared/protocol.js";
import type { RoomReply, TurnOptions } from "../shared/protocol.js";
import type { GameMove } from "../shared/types.js";
import { HostedGameError, HostedRooms } from "../server/src/hosted/HostedRooms.js";
import { SqliteRoomStore } from "../server/src/hosted/RoomStore.js";
import type { GamePosition } from "../server/src/logic/RulesEngine.js";

async function frame(rooms: HostedRooms, input: object) {
  const result = await rooms.dispatch(input);
  assert("state" in result);
  return { ...result, state: result.state as GameView };
}

function message(rooms: HostedRooms, token: string, name: string, payload?: unknown) {
  return frame(rooms, { action: "message", token, message: name, payload });
}

function move(rooms: HostedRooms, token: string, revision: number, move: GameMove) {
  return message(rooms, token, "move", { revision, move });
}

test("la riserva Deluxe si salva nella stanza e si applica solo a cinque giocatori", async (t) => {
  const store = new SqliteRoomStore(":memory:");
  t.after(() => store.close());
  const rooms = new HostedRooms(store);
  for (const [capacity, deluxePrestige, expectedReserve] of [[5, undefined, 122], [5, true, 126], [4, true, 100]] as const) {
    const host = await frame(rooms, { action: "create", name: "Ada", capacity, deluxePrestige });
    assert(host.token);
    const reopened = new HostedRooms(store);
    const synced = await frame(reopened, { action: "sync", token: host.token });
    assert.equal(synced.state.deluxePrestige, capacity === 5 && deluxePrestige === true);
    const started = await message(reopened, host.token, "start");
    assert.deepEqual(started.reply, { ok: true });
    assert.equal(started.state.prestigeReserve, expectedReserve);
  }
});

test("solo l’organizzatore configura i singoli bot e i profili sopravvivono alla ripresa", async (t) => {
  const store = new SqliteRoomStore(":memory:");
  t.after(() => store.close());
  const rooms = new HostedRooms(store);
  const host = await frame(rooms, { action: "create", name: "Ada", capacity: 4 });
  const guest = await frame(rooms, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  const vela = { playerId: "bot:1", difficulty: "expert", personality: "building" };
  const orione = { playerId: "bot:2", difficulty: "random", personality: "random" };
  assert.deepEqual((await message(rooms, guest.token, "setBotProfile", vela)).reply, { ok: false, error: "hostOnly" });
  assert.deepEqual((await message(rooms, host.token, "setBotProfile", { ...vela, playerId: "bot:3" })).reply,
    { ok: false, error: "invalidBotProfile" });
  assert.deepEqual((await message(rooms, host.token, "setBotProfile", { ...vela, difficulty: "missing" })).reply,
    { ok: false, error: "invalidBotProfile" });
  assert.deepEqual((await message(rooms, host.token, "setBotProfile", vela)).reply, { ok: true });
  assert.deepEqual((await message(rooms, host.token, "setBotProfile", orione)).reply, { ok: true });

  const reopened = new HostedRooms(store);
  const lobby = await frame(reopened, { action: "sync", token: guest.token });
  assert.deepEqual(lobby.state.botProfiles, [vela, orione]);
  const started = await message(reopened, host.token, "start");
  assert.deepEqual(started.state.botProfiles?.[0], vela);
  const drawn = started.state.botProfiles?.[1];
  assert(drawn && Object.hasOwn(BOT_DIFFICULTIES, drawn.difficulty) && Object.hasOwn(BOT_PERSONALITIES, drawn.personality));
  assert.deepEqual((await message(reopened, host.token, "setBotProfile", vela)).reply, { ok: false, error: "alreadyStarted" });
  const resumed = await frame(rooms, { action: "resume", token: guest.token });
  assert.deepEqual(resumed.state.botProfiles, started.state.botProfiles);
});

test("Balanced Game si conserva tra la creazione, l’avvio e la ripresa della stanza", async (t) => {
  const store = new SqliteRoomStore(":memory:");
  t.after(() => store.close());
  const first = new HostedRooms(store);
  const second = new HostedRooms(store);
  const host = await frame(first, { action: "create", name: "Ada", capacity: 5, balancedGame: true, deluxePrestige: true });
  const guest = await frame(second, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  assert.equal(guest.state.balancedGame, true);
  const started = await message(second, host.token, "start");
  assert.deepEqual(started.reply, { ok: true });
  const resumed = await frame(first, { action: "resume", token: guest.token });
  assert.equal(resumed.state.balancedGame, true);
  assert.equal(resumed.state.prestigeReserve, 126);
  assert.deepEqual(resumed.state.players.map(({ credits }) => credits), [4, 4, 4, 3, 3]);
});

test("un posto in partita sopravvive a una lunga disconnessione mentre un’altra gilda è online", async (t) => {
  const store = new SqliteRoomStore(":memory:");
  t.after(() => store.close());
  let now = 1_000;
  const first = new HostedRooms(store, () => now);
  const second = new HostedRooms(store, () => now);
  const host = await frame(first, { action: "create", name: "Ada", capacity: 2 });
  const guest = await frame(second, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  assert.deepEqual((await message(first, host.token, "start")).reply, { ok: true });

  now += 10 * 60_000;
  const stillPlaying = await frame(second, { action: "sync", token: guest.token });
  assert.equal(stillPlaying.state.players.find(({ id }) => id === host.playerId)?.connected, false);
  const resumed = await frame(first, { action: "resume", token: host.token });
  assert.equal(resumed.playerId, host.playerId);
  assert.equal(resumed.state.players.find(({ id }) => id === host.playerId)?.isBot, false);
});

test("due istanze condividono la partita, rifiutano mosse duplicate e riprendono da SQLite", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "astro-rooms-"));
  const database = join(directory, "rooms.sqlite");
  const stores = new Set<SqliteRoomStore>();
  const open = () => {
    const store = new SqliteRoomStore(database);
    stores.add(store);
    return store;
  };
  const close = (store: SqliteRoomStore) => {
    store.close();
    stores.delete(store);
  };
  t.after(() => {
    for (const store of stores) close(store);
    rmSync(directory, { recursive: true, force: true });
  });
  const one = open();
  const two = open();
  const first = new HostedRooms(one);
  const second = new HostedRooms(two);
  const host = await frame(first, { action: "create", name: "Ada", capacity: 2 });
  const guest = await frame(second, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  assert.equal(guest.state.players.length, 2);
  assert.deepEqual((await message(second, guest.token, "start", { firstOfficerId: guest.playerId })).reply, { ok: false, error: "hostOnly" });
  assert.deepEqual((await message(first, host.token, "start", { firstOfficerId: "posto-inesistente" })).reply, { ok: false, error: "invalidFirstOfficer" });
  assert.deepEqual((await message(second, guest.token, "voteOpening", "posto-inesistente")).reply, { ok: false, error: "invalidFirstOfficer" });
  assert.deepEqual((await message(second, guest.token, "voteOpening", guest.playerId)).reply, { ok: true });
  assert.equal((await frame(first, { action: "sync", token: host.token })).state.players[1]?.openingVote, guest.playerId);

  const start = { firstOfficerId: host.playerId };
  const starters = await Promise.all([message(first, host.token, "start", start), message(second, host.token, "start", start)]);
  assert.equal(starters.filter(({ reply }) => (reply as RoomReply).ok).length, 1);
  const begun = await frame(second, { action: "sync", token: guest.token });
  assert.equal(begun.state.phase, "roleSelection");
  assert.equal(begun.state.firstOfficerId, guest.playerId);
  assert.equal(begun.state.activePlayerId, guest.playerId);
  assert.equal(begun.state.ships.length, 2);
  assert.deepEqual(begun.state.players.map(({ prestige }) => prestige), [-1, -1]);
  assert.deepEqual((await message(first, host.token, "score", { playerId: guest.playerId })).reply, { prestige: 0 });
  assert.equal("sectorDeck" in begun.state, false);
  const pilot = begun.state.activePlayerId === host.playerId ? host : guest;
  assert(pilot.token);
  const revision = begun.state.revision;
  const choice = { kind: "chooseRole", role: "engineer" } as const;
  const choices = await Promise.all([move(first, pilot.token, revision, choice), move(second, pilot.token, revision, choice)]);
  assert.equal(choices.filter(({ reply }) => (reply as RoomReply).ok).length, 1);
  assert(choices.some(({ reply }) => (reply as { error?: string }).error === "staleRevision"));
  const after = await frame(second, { action: "sync", token: guest.token });
  assert.equal(after.state.pendingRole, "engineer");
  assert.deepEqual((await move(first, pilot.token, after.state.revision, { kind: "cancelRole" })).reply, { ok: true });
  await message(second, guest.token, "chat", "Pronti a partire");
  assert.deepEqual((await message(first, host.token, "suspend")).reply, { ok: true });

  const snapshot = await one.read(host.roomId);
  assert(snapshot);
  const legacy = JSON.parse(snapshot) as { game: { revision: number; buildingStock: Partial<Record<BuildingId, number>> } };
  const newBuildings = ["tradeNode", "geologicalStation", "scoutingOutpost"] as const;
  for (const id of newBuildings) delete legacy.game.buildingStock[id];
  assert(await one.compareAndSet(host.roomId, snapshot, JSON.stringify(legacy)));

  close(one);
  close(two);
  const restarted = new HostedRooms(open());
  const listed = await restarted.dispatch({ action: "list", seats: [
    { roomId: "old-room1", playerId: "previous", token: "old-room1:legacy" },
    { roomId: host.roomId, playerId: host.playerId, token: host.token },
  ] });
  assert("games" in listed);
  assert.equal(listed.games.length, 1);
  assert.equal(listed.games[0]?.connection, "suspended");
  const resumed = await frame(restarted, { action: "resume", token: host.token });
  assert.equal(resumed.playerId, host.playerId);
  assert.notEqual(resumed.token, host.token);
  assert.equal(resumed.state.chat[0]?.message, "Pronti a partire");
  assert.equal(resumed.state.pendingRole, "");
  assert.equal(resumed.state.revision, legacy.game.revision + 1);
  for (const id of newBuildings) assert.equal(resumed.state.buildingStock[id], 1);
  assert.equal((await frame(restarted, { action: "sync", token: guest.token })).state.revision, resumed.state.revision);
  await assert.rejects(restarted.dispatch({ action: "sync", token: host.token }),
    (error) => error instanceof HostedGameError && error.status === 401);
});

test("due client assegnano e confermano i Droni in concorrenza", async (t) => {
  const db = new SqliteRoomStore(":memory:");
  t.after(() => db.close());
  const first = new HostedRooms(db);
  const second = new HostedRooms(db);
  const host = await frame(first, { action: "create", name: "Ada", capacity: 2 });
  const guest = await frame(second, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  const hostToken = host.token;
  const guestToken = guest.token;
  const started = await message(first, hostToken, "start", { firstOfficerId: host.playerId });
  const chosen = await move(first, hostToken, started.state.revision, { kind: "chooseRole", role: "recruiter" });
  const confirmed = await move(first, hostToken, chosen.state.revision, { kind: "confirmRole" });
  const distributed = await move(first, hostToken, confirmed.state.revision, { kind: "recruitPrivilege", take: false });
  assert.deepEqual(distributed.reply, { ok: true });

  const clients = [[first, hostToken], [second, guestToken]] as const;
  const sendTogether = async (choice: GameMove) => {
    const options = await Promise.all(clients.map(async ([rooms, token]) => (await message(rooms, token, "options")).reply as TurnOptions));
    const replies = await Promise.all(clients.map(([rooms, token], index) => move(rooms, token, options[index]!.revision, choice)));
    assert.deepEqual(replies.map(({ reply }) => reply), [{ ok: true }, { ok: true }]);
  };
  await sendTogether({ kind: "transferDrone", from: "parking", to: "sector:0" });
  const assigned = await frame(first, { action: "sync", token: hostToken });
  assert.deepEqual(assigned.state.players.map(({ sectors }) => sectors[0]?.drones), [1, 1]);
  await sendTogether({ kind: "finishRecruitment" });
  const completed = await frame(first, { action: "sync", token: hostToken });
  assert.equal(completed.state.phase, "roleSelection");
  assert.equal(completed.state.colonyDrones, 2);
  assert(completed.state.players.every(({ recruitmentRevision }) => recruitmentRevision === 0));
});

test("due client confermano il Magazzino in concorrenza e scaricano solo i Cargo pieni", async (t) => {
  const db = new SqliteRoomStore(":memory:");
  t.after(() => db.close());
  const first = new HostedRooms(db);
  const second = new HostedRooms(db);
  const host = await frame(first, { action: "create", name: "Ada", capacity: 2 });
  const guest = await frame(second, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  const hostToken = host.token;
  const guestToken = guest.token;
  const started = await message(first, hostToken, "start");
  const raw = await db.read(started.roomId);
  assert(raw);
  const snapshot = JSON.parse(raw) as { game: GamePosition };
  snapshot.game.players[0]!.goods.energy = 4;
  snapshot.game.players[1]!.goods.crystals = 3;
  Object.assign(snapshot.game.ships[1]!, { resource: "silicon", loaded: 2 });
  assert(await db.compareAndSet(started.roomId, raw, JSON.stringify(snapshot)));

  const chosen = await move(first, hostToken, started.state.revision, { kind: "chooseRole", role: "commander" });
  const confirmed = await move(first, hostToken, chosen.state.revision, { kind: "confirmRole" });
  const shipping = await move(first, hostToken, confirmed.state.revision, { kind: "loadCargo", resource: "energy", shipId: 0 });
  assert.equal(shipping.state.phase, "warehouse");
  const [hostOptions, guestOptions] = await Promise.all([
    message(first, hostToken, "options"), message(second, guestToken, "options"),
  ]).then((frames) => frames.map(({ reply }) => reply as TurnOptions));
  assert.equal(hostOptions!.revision, guestOptions!.revision);
  const confirmations = await Promise.all([
    move(second, guestToken, guestOptions!.revision, { kind: "store", keepTypes: [], keepOne: "crystals" }),
    move(first, hostToken, hostOptions!.revision, { kind: "store", keepTypes: [], keepOne: null }),
  ]);
  assert.deepEqual(confirmations.map(({ reply }) => reply), [{ ok: true }, { ok: true }]);
  const waiting = confirmations.find(({ state }) => state.phase === "warehouse");
  assert.deepEqual(waiting?.state.ships.map(({ loaded }) => loaded), [4, 2]);
  const finished = await frame(first, { action: "sync", token: hostToken });
  assert.equal(finished.state.phase, "roleSelection");
  assert.deepEqual(finished.state.ships.map(({ loaded }) => loaded), [0, 2]);
  assert.equal(finished.state.players[1]!.goods.crystals, 1);
});

test("il metodo per il Primo Ufficiale è condiviso e il sorteggio include tutti i posti", async (t) => {
  const db = new SqliteRoomStore(":memory:");
  t.after(() => db.close());
  const rooms = new HostedRooms(db);
  const host = await frame(rooms, { action: "create", name: "Ada", capacity: 2 });
  const guest = await frame(rooms, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  assert.deepEqual((await message(rooms, guest.token, "setOpening", { method: "random" })).reply, { ok: false, error: "hostOnly" });
  assert.deepEqual((await message(rooms, host.token, "setOpening", { method: "random" })).reply, { ok: true });
  assert.equal((await frame(rooms, { action: "sync", token: guest.token })).state.openingMethod, "random");
  assert.equal(resolveFirstOfficer(guest.state.players, undefined, [], { method: "random" }, (size) => size - 1), guest.playerId);
  const chosen = await message(rooms, host.token, "setOpening", { method: "manual", firstOfficerId: guest.playerId });
  assert.deepEqual(chosen.reply, { ok: true });
  assert.equal((await frame(rooms, { action: "sync", token: guest.token })).state.openingNominee, guest.playerId);
  const started = await message(rooms, host.token, "start");
  assert.equal(started.state.firstOfficerId, guest.playerId);
});

test("la stanza conserva l’assegnazione in ordine anche dopo la riconnessione", async (t) => {
  const db = new SqliteRoomStore(":memory:");
  t.after(() => db.close());
  const rooms = new HostedRooms(db);
  const host = await frame(rooms, { action: "create", name: "Ada", capacity: 2, recruitmentInTurnOrder: true });
  const guest = await frame(rooms, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  assert.equal(guest.state.recruitmentInTurnOrder, true);
  const started = await message(rooms, host.token, "start");
  const chosen = await move(rooms, host.token, started.state.revision, { kind: "chooseRole", role: "recruiter" });
  const confirmed = await move(rooms, host.token, chosen.state.revision, { kind: "confirmRole" });
  assert(confirmed.state.recruitmentPrivilegePending);
  const distributed = await move(rooms, host.token, confirmed.state.revision, { kind: "recruitPrivilege", take: false });
  assert.deepEqual(distributed.reply, { ok: true });
  assert.equal(distributed.state.recruitmentPrivilegePending, false);
  const reopened = new HostedRooms(db);
  const resumed = await frame(reopened, { action: "resume", token: guest.token });
  assert(resumed.token);
  assert.equal(resumed.state.recruitmentInTurnOrder, true);
  assert.equal(resumed.state.activePlayerId, host.playerId);
  assert.deepEqual((await message(reopened, resumed.token, "options")).reply, { revision: distributed.state.revision, moves: [] });
  const transfer = { kind: "transferDrone", from: "parking", to: "sector:0" } as const;
  const assigned = await move(reopened, host.token, resumed.state.revision, transfer);
  const next = await move(reopened, host.token, assigned.state.revision, { kind: "finishRecruitment" });
  assert.equal(next.state.activePlayerId, guest.playerId);
  assert.deepEqual((await message(reopened, resumed.token, "options")).reply, { revision: next.state.revision, moves: [transfer] });
});

test("una partita salvata con una richiesta già accettata completa quella fase in ordine", async (t) => {
  const db = new SqliteRoomStore(":memory:");
  t.after(() => db.close());
  const rooms = new HostedRooms(db);
  const host = await frame(rooms, { action: "create", name: "Ada", capacity: 2 });
  const guest = await frame(rooms, { action: "join", name: "Lin", roomId: host.roomId });
  assert(host.token && guest.token);
  const started = await message(rooms, host.token, "start");
  const chosen = await move(rooms, host.token, started.state.revision, { kind: "chooseRole", role: "recruiter" });
  const confirmed = await move(rooms, host.token, chosen.state.revision, { kind: "confirmRole" });
  const raw = await db.read(host.roomId);
  assert(raw);
  const legacy = JSON.parse(raw) as { game: GamePosition; recruitmentInTurnOrder?: boolean };
  delete legacy.recruitmentInTurnOrder;
  delete legacy.game.recruitmentInTurnOrder;
  legacy.game.recruitmentOrderRequested = true;
  assert(await db.compareAndSet(host.roomId, raw, JSON.stringify(legacy)));

  const distributed = await move(rooms, host.token, confirmed.state.revision, { kind: "recruitPrivilege", take: false });
  assert.deepEqual(distributed.reply, { ok: true });
  assert.equal(distributed.state.recruitmentInTurnOrder, false);
  assert.equal(distributed.state.activePlayerId, host.playerId);
  assert(distributed.state.players.every(({ recruitmentRevision }) => recruitmentRevision === 0));
  const transfer = { kind: "transferDrone", from: "parking", to: "sector:0" } as const;
  const finish = { kind: "finishRecruitment" } as const;
  const moved = await move(rooms, host.token, distributed.state.revision, transfer);
  const next = await move(rooms, host.token, moved.state.revision, finish);
  const guestMoved = await move(rooms, guest.token, next.state.revision, transfer);
  const completed = await move(rooms, guest.token, guestMoved.state.revision, finish);
  assert.equal(completed.state.phase, "roleSelection");
  assert.equal(completed.state.colonyDrones, 2);
  assert.equal(completed.state.recruitmentInTurnOrder, false);
});

test("i bot avanzano sui successivi aggiornamenti, conservando il turno lato server", async (t) => {
  const db = new SqliteRoomStore(":memory:");
  t.after(() => db.close());
  let now = 10_000;
  const rooms = new HostedRooms(db, () => now, 10);
  const host = await frame(rooms, { action: "create", name: "Ada", capacity: 3 });
  assert(host.token);
  const started = await message(rooms, host.token, "start");
  assert.deepEqual(started.state.players.filter(({ isBot }) => isBot).map(({ name }) => name), ["Vela", "Orione"]);
  let current = started;
  if (current.state.activePlayerId === host.playerId) {
    const options = (await message(rooms, host.token, "options")).reply as TurnOptions;
    const choice = options.moves.find((option) => option.kind === "chooseRole" && option.role === "explorer");
    assert(choice);
    current = await move(rooms, host.token, options.revision, choice);
    current = await move(rooms, host.token, current.state.revision, { kind: "confirmRole" });
    current = await move(rooms, host.token, current.state.revision, { kind: "pass" });
  }
  assert.notEqual(current.state.activePlayerId, host.playerId);
  now += 11;
  const advanced = await frame(rooms, { action: "sync", token: host.token });
  assert.equal(advanced.state.revision, current.state.revision + 1);
  const early = await frame(rooms, { action: "sync", token: host.token });
  assert.equal(early.state.revision, advanced.state.revision);
});
