import { createHash, randomBytes, randomInt } from "node:crypto";
import { parseBotProfileSelection } from "../../../shared/bots.js";
import {
  ACTIVE_GAMES_BATCH_SIZE, CHAT_MAX_LENGTH, NAME_MAX_LENGTH, fillPlayerSeats, parseOpeningSettings, resolveFirstOfficer,
  type ActiveGameStatus, type HostedFrame, type OpeningSettings, type RoomReply,
} from "../../../shared/protocol.js";
import { isPlayerCount, type GameSetupOptions, type PlayerCount } from "../../../shared/types.js";
import { BotAI, type BotPlan } from "../ai/BotAI.js";
import { activeBot, applyMove, assignSeatToBot, canAct, createGame, getLegalMoves, turnRevision, updateSavedGame, type GamePosition } from "../logic/RulesEngine.js";
import { BotProfileState, ChatMessageState, GameState, PlayerState, syncGameState } from "../schema/GameState.js";
import { getRoomStore, type RoomStore } from "./RoomStore.js";

const HEARTBEAT_INTERVAL = 5_000;
const ONLINE_WINDOW = 20_000;
const REJOIN_WINDOW = 120_000;
const CHAT_LIMIT = 80;

interface Seat {
  id: string;
  name: string;
  key: string;
  lastSeen: number;
  suspended: boolean;
  lastChat: number;
  openingVote?: string;
}

type HostedChat = { id: number; playerId: string; playerName: string; message: string; sentAt: number };

interface RoomRecord extends GameSetupOptions {
  id: string;
  version: number;
  capacity: PlayerCount;
  hostId: string;
  seats: Seat[];
  game: GamePosition | null;
  chat: HostedChat[];
  nextChat: number;
  botAt: number | null;
  botPlan: BotPlan | null;
  opening?: OpeningSettings;
}

export class HostedGameError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HostedGameError(400, "Richiesta non valida.");
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, limit) : "";
}

function roomId(value: unknown): string {
  if (typeof value !== "string" || !/^[\w-]{9}$/.test(value)) throw new HostedGameError(404, "Stanza non trovata.");
  return value;
}

function keyHash(secret: string): string {
  return createHash("sha256").update(secret).digest("base64url");
}

function credentials(value: unknown): { id: string; key: string } {
  if (typeof value !== "string" || !/^[\w-]{9}:[\w-]{43}$/.test(value)) throw new HostedGameError(401, "Posto non disponibile.");
  const [id, secret] = value.split(":") as [string, string];
  return { id, key: keyHash(secret) };
}

function newSeat(name: string, now: number): { seat: Seat; secret: string } {
  const secret = randomBytes(32).toString("base64url");
  return { secret, seat: { id: randomBytes(12).toString("base64url"), name, key: keyHash(secret), lastSeen: now, suspended: false, lastChat: 0 } };
}

function online(seat: Seat, now: number): boolean {
  return !seat.suspended && now - seat.lastSeen < ONLINE_WINDOW;
}

function view(room: RoomRecord, now: number): unknown {
  const state = new GameState({
    hostId: room.hostId, capacity: room.capacity, deluxePrestige: room.deluxePrestige === true, balancedGame: room.balancedGame === true,
    recruitmentInTurnOrder: room.recruitmentInTurnOrder === true,
  });
  state.openingMethod = room.opening?.method ?? "vote";
  state.openingNominee = room.opening?.method === "manual" ? room.opening.firstOfficerId : "";
  for (const seat of room.seats) state.players.push(new PlayerState({
    id: seat.id, name: seat.name, connected: online(seat, now), isBot: false, openingVote: seat.openingVote ?? "",
  }));
  if (room.game) syncGameState(state, room.game);
  else for (const profile of room.botProfiles ?? []) state.botProfiles.push(new BotProfileState(profile));
  for (const entry of room.chat) state.chat.push(new ChatMessageState(entry));
  return state.toJSON();
}

function frame(room: RoomRecord, seat: Seat, now: number, extra: Pick<HostedFrame, "token" | "reply"> = {}): HostedFrame {
  return { roomId: room.id, playerId: seat.id, version: room.version, state: view(room, now), ...extra };
}

export class HostedRooms {
  constructor(
    private readonly store: RoomStore,
    private readonly clock: () => number = Date.now,
    private readonly botDelay = 650,
  ) {}

  async dispatch(input: unknown): Promise<HostedFrame | { games: ActiveGameStatus[] } | { ok: true }> {
    const request = record(input);
    const now = this.clock();
    switch (request.action) {
      case "list": return { games: await this.list(request.seats, now) };
      case "create": return this.create(request, now);
      case "join": return this.join(request, now);
      case "resume":
      case "sync":
      case "message":
      case "leave": return this.authorized(request, now);
      default: throw new HostedGameError(400, "Operazione sconosciuta.");
    }
  }

  private async create(request: Record<string, unknown>, now: number): Promise<HostedFrame> {
    const name = text(request.name, NAME_MAX_LENGTH);
    if (!name) throw new HostedGameError(400, "Inserisci un nome per il tuo pilota.");
    if (typeof request.capacity !== "number" || !isPlayerCount(request.capacity)) throw new HostedGameError(400, "Scegli da 2 a 5 posti per la partita.");
    const { seat, secret } = newSeat(name, now);
    for (let attempt = 0; attempt < 6; attempt++) {
      const id = randomBytes(7).toString("base64url").slice(0, 9);
      const room: RoomRecord = {
        id, version: 1, capacity: request.capacity, hostId: seat.id, seats: [seat], game: null,
        chat: [], nextChat: 1, botAt: null, botPlan: null,
        deluxePrestige: request.capacity === 5 && request.deluxePrestige === true,
        balancedGame: request.balancedGame === true,
        recruitmentInTurnOrder: request.recruitmentInTurnOrder === true,
      };
      if (await this.store.compareAndSet(id, null, JSON.stringify(room))) return frame(room, seat, now, { token: `${id}:${secret}` });
    }
    throw new HostedGameError(503, "Creazione della stanza non riuscita. Riprova.");
  }

  private async join(request: Record<string, unknown>, now: number): Promise<HostedFrame> {
    const name = text(request.name, NAME_MAX_LENGTH);
    if (!name) throw new HostedGameError(400, "Inserisci un nome per il tuo pilota.");
    const id = roomId(request.roomId);
    const { seat, secret } = newSeat(name, now);
    const { room } = await this.update(id, (room) => {
      if (room.game || room.seats.length >= room.capacity) throw new HostedGameError(409, "La stanza è piena o la partita è già iniziata.");
      room.seats.push(seat);
      return {};
    });
    return frame(room, seat, now, { token: `${id}:${secret}` });
  }

  private async list(value: unknown, now: number): Promise<ActiveGameStatus[]> {
    if (!Array.isArray(value) || value.length > ACTIVE_GAMES_BATCH_SIZE) throw new HostedGameError(400, "Elenco posti non valido.");
    const requested: { proof: ReturnType<typeof credentials>; playerId: string; roomId: string }[] = [];
    for (const entry of value) {
      try {
        const seat = record(entry);
        if (typeof seat.playerId === "string") requested.push({ proof: credentials(seat.token), playerId: seat.playerId, roomId: roomId(seat.roomId) });
      } catch (error) {
        if (!(error instanceof HostedGameError)) throw error;
      }
    }
    const raw = await this.store.readMany(requested.map((seat) => seat.roomId));
    const games: ActiveGameStatus[] = [];
    requested.forEach(({ proof, roomId, playerId }, index) => {
      const value = raw[index];
      if (!value || proof.id !== roomId) return;
      const room = JSON.parse(value) as RoomRecord;
      const game = room.game;
      const seat = room.seats.find((seat) => seat.id === playerId && seat.key === proof.key);
      if (!seat || !game || game.phase === "finished") return;
      games.push({
        roomId, playerId, name: seat.name, round: game.round, phase: game.phase,
        yourTurn: canAct(game, seat.id),
        endReasons: game.endReasons, connection: seat.suspended ? "suspended" : online(seat, now) ? "connected" : "disconnected",
      });
    });
    return games;
  }

  private async authorized(request: Record<string, unknown>, now: number): Promise<HostedFrame | { ok: true }> {
    const { id, key } = credentials(request.token);
    const secret = request.action === "resume" ? randomBytes(32).toString("base64url") : undefined;
    const { room, result } = await this.update(id, (room) => {
      const seat = room.seats.find((seat) => seat.key === key);
      if (!seat) throw new HostedGameError(401, "Il posto non è più disponibile.");
      if (request.action === "leave") {
        this.removeSeat(room, seat.id, now);
        return { seat, reply: undefined, remove: room.seats.length === 0 };
      }
      if (secret) {
        seat.key = keyHash(secret);
        seat.suspended = false;
        seat.lastSeen = now;
      } else if (!seat.suspended && now - seat.lastSeen >= HEARTBEAT_INTERVAL) seat.lastSeen = now;

      if (request.action === "sync") {
        // Lobby places can expire. Once a game starts, a seat is reserved until
        // its owner explicitly leaves, even if all connections go away.
        if (!room.game && online(seat, now)) {
          for (const old of room.seats) {
            if (old.id !== seat.id && !old.suspended && now - old.lastSeen > REJOIN_WINDOW) this.removeSeat(room, old.id, now);
          }
        }
        this.advanceBot(room, now);
      }
      const reply = request.action === "message" ? this.message(room, seat, request, now) : undefined;
      return { seat, reply, remove: false };
    });
    if (request.action === "leave") return { ok: true };
    return frame(room, result.seat, now, {
      ...(secret ? { token: `${id}:${secret}` } : {}),
      ...(result.reply !== undefined ? { reply: result.reply } : {}),
    });
  }

  private message(room: RoomRecord, seat: Seat, request: Record<string, unknown>, now: number): unknown {
    if (seat.suspended) return { ok: false, error: "notInRoom" } satisfies RoomReply;
    switch (request.message) {
      case "options": return room.game
        ? { revision: turnRevision(room.game, seat.id), moves: getLegalMoves(room.game, seat.id) }
        : { revision: 0, moves: [] };
      case "score": return { prestige: room.game?.players.find(({ id }) => id === seat.id)?.prestige ?? 0 };
      case "voteOpening": {
        if (room.game) return { ok: false, error: "alreadyStarted" } satisfies RoomReply;
        if (room.opening && room.opening.method !== "vote") return { ok: false, error: "illegalMove" } satisfies RoomReply;
        const players = fillPlayerSeats(room.seats.map(({ id, name }) => ({ id, name, isBot: false })), room.capacity);
        const vote = request.payload;
        if (typeof vote !== "string" || (vote && !players.some(({ id }) => id === vote))) {
          return { ok: false, error: "invalidFirstOfficer" } satisfies RoomReply;
        }
        seat.openingVote = vote;
        return { ok: true } satisfies RoomReply;
      }
      case "setOpening": {
        if (room.game) return { ok: false, error: "alreadyStarted" } satisfies RoomReply;
        if (room.hostId !== seat.id) return { ok: false, error: "hostOnly" } satisfies RoomReply;
        const players = fillPlayerSeats(room.seats.map(({ id, name }) => ({ id, name, isBot: false })), room.capacity);
        const opening = parseOpeningSettings(players, request.payload);
        if (!opening) return { ok: false, error: "invalidFirstOfficer" } satisfies RoomReply;
        room.opening = opening;
        return { ok: true } satisfies RoomReply;
      }
      case "setBotProfile": {
        if (room.game) return { ok: false, error: "alreadyStarted" } satisfies RoomReply;
        if (room.hostId !== seat.id) return { ok: false, error: "hostOnly" } satisfies RoomReply;
        const profile = parseBotProfileSelection(request.payload, room.capacity - room.seats.length);
        if (!profile) return { ok: false, error: "invalidBotProfile" } satisfies RoomReply;
        room.botProfiles = [...(room.botProfiles ?? []).filter(({ playerId }) => playerId !== profile.playerId), profile];
        return { ok: true } satisfies RoomReply;
      }
      case "start": {
        if (room.game) return { ok: false, error: "alreadyStarted" } satisfies RoomReply;
        if (room.hostId !== seat.id) return { ok: false, error: "hostOnly" } satisfies RoomReply;
        const players = fillPlayerSeats(room.seats.map(({ id, name }) => ({ id, name, isBot: false })), room.capacity);
        const firstOfficerId = resolveFirstOfficer(players, request.payload, room.seats.map(({ openingVote }) => openingVote ?? ""), room.opening, randomInt);
        if (!firstOfficerId) return { ok: false, error: "invalidFirstOfficer" } satisfies RoomReply;
        this.commit(room, createGame(players, randomBytes(4).readUInt32LE(), firstOfficerId, room), now);
        return { ok: true } satisfies RoomReply;
      }
      case "suspend":
        if (!room.game) return { ok: false, error: "notInRoom" } satisfies RoomReply;
        if (room.game.phase === "finished") return { ok: false, error: "gameFinished" } satisfies RoomReply;
        seat.suspended = true;
        return { ok: true } satisfies RoomReply;
      case "move": {
        if (!room.game) return { ok: false, error: "notInRoom" } satisfies RoomReply;
        const result = applyMove(room.game, seat.id, request.payload);
        if (!result.ok) return result satisfies RoomReply;
        this.commit(room, result.position, now);
        return { ok: true } satisfies RoomReply;
      }
      case "chat": {
        const message = text(request.payload, CHAT_MAX_LENGTH);
        if (!message) return { ok: false, error: "emptyChat" } satisfies RoomReply;
        if (seat.lastChat && now - seat.lastChat < 650) return { ok: false, error: "chatCooldown" } satisfies RoomReply;
        seat.lastChat = now;
        if (room.chat.length >= CHAT_LIMIT) room.chat.shift();
        room.chat.push({ id: room.nextChat++, playerId: seat.id, playerName: seat.name, message, sentAt: now });
        return { ok: true } satisfies RoomReply;
      }
      default: throw new HostedGameError(400, "Messaggio sconosciuto.");
    }
  }

  private removeSeat(room: RoomRecord, playerId: string, now: number): void {
    room.seats = room.seats.filter(({ id }) => id !== playerId);
    if (room.hostId === playerId) room.hostId = room.seats[0]?.id ?? "";
    if (room.game) {
      const changed = assignSeatToBot(room.game, playerId);
      if (changed !== room.game) this.commit(room, changed, now);
    }
  }

  private commit(room: RoomRecord, game: GamePosition, now: number, plan: BotPlan | null = null): void {
    const bot = activeBot(game);
    const previous = room.game;
    const sameBotTurn = bot && previous && activeBot(previous)?.id === bot.id
      && turnRevision(previous, bot.id) === turnRevision(game, bot.id);
    room.game = game;
    if (!sameBotTurn) {
      room.botPlan = plan;
      room.botAt = bot ? now + this.botDelay : null;
    }
  }

  private advanceBot(room: RoomRecord, now: number): void {
    const game = room.game;
    if (!game || room.botAt === null || room.botAt > now) return;
    const player = activeBot(game);
    if (!player) return;
    const bot = new BotAI(room.botPlan ?? undefined);
    const move = bot.chooseMove(game, player.id) ?? getLegalMoves(game, player.id)[0];
    const result = applyMove(game, player.id, { revision: turnRevision(game, player.id), move });
    if (!result.ok) throw new Error("Il bot non ha trovato una mossa applicabile.");
    this.commit(room, result.position, now, bot.plan ?? null);
  }

  private async update<T extends object>(id: string, change: (room: RoomRecord) => T & { remove?: boolean }): Promise<{ room: RoomRecord; result: T }> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const previous = await this.store.read(id);
      if (!previous) throw new HostedGameError(404, "Stanza non trovata.");
      const room = JSON.parse(previous) as RoomRecord;
      if (room.game && updateSavedGame(room.game)) {
        room.botAt = activeBot(room.game) ? this.clock() + this.botDelay : null;
        room.botPlan = null;
      }
      const result = change(room);
      if (!result.remove && JSON.stringify(room) === previous) return { room, result };
      room.version++;
      if (await this.store.compareAndSet(id, previous, result.remove ? null : JSON.stringify(room))) return { room, result };
    }
    throw new HostedGameError(503, "La stanza è occupata. Riprova.");
  }
}

export function getHostedRooms(): HostedRooms {
  const delay = Number(process.env.ASTRO_BOT_DELAY_MS ?? "650");
  return new HostedRooms(getRoomStore(), Date.now, Number.isInteger(delay) && delay >= 5 && delay <= 6000 ? delay : 650);
}
