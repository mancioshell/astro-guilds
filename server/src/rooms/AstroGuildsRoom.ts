import { randomBytes, randomInt } from "node:crypto";
import { Room, ServerError, type Client } from "colyseus";
import { parseBotProfileSelection } from "../../../shared/bots.js";
import { CHAT_MAX_LENGTH, NAME_MAX_LENGTH, fillPlayerSeats, parseOpeningSettings, resolveFirstOfficer, type ActiveGameStatus, type JoinOptions, type OpeningSettings, type RoomReply, type TurnOptions } from "../../../shared/protocol.js";
import { isPlayerCount } from "../../../shared/types.js";
import { BotAI } from "../ai/BotAI.js";
import { activeBot, applyMove, assignSeatToBot, canAct, createGame, getLegalMoves, turnRevision, type GamePosition } from "../logic/RulesEngine.js";
import { BotProfileState, ChatMessageState, GameState, PlayerState, syncGameState } from "../schema/GameState.js";

const CHAT_LIMIT = 80;

function durationFromEnv(key: string, fallback: number, min: number, max: number): number {
  const raw = process.env[key];
  const value = Number(raw);
  return raw !== undefined && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function cleanText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, limit) : "";
}

export class AstroGuildsRoom extends Room<{ state: GameState }> {
  private game: GamePosition | undefined;
  private opening: OpeningSettings | undefined;
  private readonly bot = new BotAI();
  private botTimer: ReturnType<AstroGuildsRoom["clock"]["setTimeout"]> | undefined;
  private nextChatId = 1;
  private readonly lastChatAt = new Map<string, number>();
  private readonly suspended = new Set<string>();
  private readonly heldSeats = new Map<string, ReturnType<AstroGuildsRoom["allowReconnection"]>>();
  private readonly botDelay = durationFromEnv("ASTRO_BOT_DELAY_MS", 650, 5, 6000);
  private readonly reconnectSeconds = durationFromEnv("ASTRO_RECONNECT_SECONDS", 120, 1, 600);

  onCreate(options: Partial<JoinOptions> = {}): void {
    this.state = new GameState();
    const capacity = options.capacity ?? 3;
    if (!isPlayerCount(capacity)) throw new ServerError(4216, "Scegli da 2 a 5 posti per la partita.");
    this.maxClients = capacity;
    this.state.capacity = capacity;
    this.state.deluxePrestige = capacity === 5 && options.deluxePrestige === true;
    this.state.balancedGame = options.balancedGame === true;
    this.state.recruitmentInTurnOrder = options.recruitmentInTurnOrder === true;
    this.onMessage("options", (client): TurnOptions => this.turnOptions(client));
    this.onMessage("score", (client) => ({ prestige: this.game?.players.find(({ id }) => id === client.sessionId)?.prestige ?? 0 }));
    this.onMessage<unknown>("start", (client, payload): RoomReply => this.startGame(client, payload));
    this.onMessage<unknown>("voteOpening", (client, payload): RoomReply => this.voteOpening(client, payload));
    this.onMessage<unknown>("setOpening", (client, payload): RoomReply => this.setOpening(client, payload));
    this.onMessage<unknown>("setBotProfile", (client, payload): RoomReply => this.setBotProfile(client, payload));
    this.onMessage("suspend", (client): RoomReply => this.suspend(client));
    this.onMessage<unknown>("move", (client, payload): RoomReply => this.play(client, payload));
    this.onMessage<unknown>("chat", (client, payload): RoomReply => this.addChat(client, payload));
  }

  onJoin(client: Client, options: Partial<JoinOptions> = {}): void {
    if (this.game) throw new ServerError(4216, "La partita è già iniziata.");
    const name = cleanText(options.name, NAME_MAX_LENGTH);
    if (!name) throw new ServerError(4216, "Inserisci un nome per il tuo pilota.");
    this.state.players.push(new PlayerState({ id: client.sessionId, name, isBot: false, connected: true }));
    if (!this.state.hostId) this.state.hostId = client.sessionId;
  }

  onDrop(client: Client): void {
    const player = this.findPlayer(client.sessionId);
    if (!player) return;
    player.connected = false;
    if (this.suspended.has(client.sessionId) && this.game?.phase !== "finished") {
      this.heldSeats.set(client.sessionId, this.allowReconnection(client, "manual"));
    } else {
      this.allowReconnection(client, this.reconnectSeconds);
    }
  }

  onReconnect(client: Client): void {
    this.suspended.delete(client.sessionId);
    this.heldSeats.delete(client.sessionId);
    const player = this.findPlayer(client.sessionId);
    if (player) player.connected = true;
  }

  onLeave(client: Client): void {
    this.suspended.delete(client.sessionId);
    this.heldSeats.delete(client.sessionId);
    const index = this.state.players.findIndex((player) => player.id === client.sessionId);
    if (index < 0) return;
    this.lastChatAt.delete(client.sessionId);
    this.state.players[index]!.connected = false;
    if (this.game) {
      const position = assignSeatToBot(this.game, client.sessionId);
      if (position !== this.game) this.commit(position);
      return;
    }
    this.state.players.splice(index, 1);
    if (this.state.hostId === client.sessionId) {
      this.state.hostId = this.state.players.find((player) => player.connected)?.id ?? this.state.players[0]?.id ?? "";
    }
  }

  onDispose(): void {
    this.botTimer?.clear();
  }

  activeGameFor(playerId: string, token: string): ActiveGameStatus | undefined {
    const game = this.game;
    const player = this.findPlayer(playerId);
    if (!game || game.phase === "finished" || !player || player.isBot) return;
    const client = this.clients.get(playerId);
    const reserved = client ? client.reconnectionToken === token : this.hasReservedSeat(playerId, token);
    if (!reserved) return;

    return {
      roomId: this.roomId, playerId, name: player.name, round: game.round, phase: game.phase,
      yourTurn: canAct(game, playerId), endReasons: [...game.endReasons],
      connection: player.connected ? "connected" : this.suspended.has(playerId) ? "suspended" : "disconnected",
    };
  }

  private findPlayer(id: string): PlayerState | undefined {
    return this.state.players.find((player) => player.id === id);
  }

  private turnOptions(client: Client): TurnOptions {
    return {
      revision: this.game ? turnRevision(this.game, client.sessionId) : this.state.revision,
      moves: this.game ? getLegalMoves(this.game, client.sessionId) : [],
    };
  }

  private startGame(client: Client, payload: unknown): RoomReply {
    if (this.game) return { ok: false, error: "alreadyStarted" };
    if (this.state.hostId !== client.sessionId) return { ok: false, error: "hostOnly" };
    const players = fillPlayerSeats(this.state.players.map(({ id, name }) => ({ id, name, isBot: false })), this.state.capacity);
    const firstOfficerId = resolveFirstOfficer(players, payload, this.state.players.map(({ openingVote }) => openingVote), this.opening, randomInt);
    if (!firstOfficerId) return { ok: false, error: "invalidFirstOfficer" };
    const { deluxePrestige, balancedGame, recruitmentInTurnOrder, botProfiles } = this.state;
    this.commit(createGame(players, randomBytes(4).readUInt32LE(), firstOfficerId, {
      deluxePrestige, balancedGame, recruitmentInTurnOrder, botProfiles: [...botProfiles],
    }));
    void this.lock().catch((error: unknown) => console.error("Impossibile bloccare la stanza", error));
    return { ok: true };
  }

  private voteOpening(client: Client, vote: unknown): RoomReply {
    if (this.game) return { ok: false, error: "alreadyStarted" };
    if (this.opening && this.opening.method !== "vote") return { ok: false, error: "illegalMove" };
    const player = this.findPlayer(client.sessionId);
    if (!player?.connected) return { ok: false, error: "notInRoom" };
    const players = fillPlayerSeats(this.state.players.map(({ id, name }) => ({ id, name, isBot: false })), this.state.capacity);
    if (typeof vote !== "string" || (vote && !players.some(({ id }) => id === vote))) {
      return { ok: false, error: "invalidFirstOfficer" };
    }
    player.openingVote = vote;
    return { ok: true };
  }

  private setOpening(client: Client, payload: unknown): RoomReply {
    if (this.game) return { ok: false, error: "alreadyStarted" };
    if (this.state.hostId !== client.sessionId) return { ok: false, error: "hostOnly" };
    const players = fillPlayerSeats(this.state.players.map(({ id, name }) => ({ id, name, isBot: false })), this.state.capacity);
    const opening = parseOpeningSettings(players, payload);
    if (!opening) return { ok: false, error: "invalidFirstOfficer" };
    this.opening = opening;
    this.state.openingMethod = opening.method;
    this.state.openingNominee = opening.method === "manual" ? opening.firstOfficerId : "";
    return { ok: true };
  }

  private setBotProfile(client: Client, payload: unknown): RoomReply {
    if (this.game) return { ok: false, error: "alreadyStarted" };
    if (this.state.hostId !== client.sessionId) return { ok: false, error: "hostOnly" };
    const profile = parseBotProfileSelection(payload, this.state.capacity - this.state.players.length);
    if (!profile) return { ok: false, error: "invalidBotProfile" };
    const current = this.state.botProfiles.find(({ playerId }) => playerId === profile.playerId);
    if (current) Object.assign(current, profile);
    else this.state.botProfiles.push(new BotProfileState(profile));
    return { ok: true };
  }

  private suspend(client: Client): RoomReply {
    if (!this.game || !this.findPlayer(client.sessionId)?.connected) return { ok: false, error: "notInRoom" };
    if (this.game.phase === "finished") return { ok: false, error: "gameFinished" };
    this.suspended.add(client.sessionId);
    return { ok: true };
  }

  private play(client: Client, payload: unknown): RoomReply {
    if (!this.game || !this.findPlayer(client.sessionId)?.connected) return { ok: false, error: "notInRoom" };
    const result = applyMove(this.game, client.sessionId, payload);
    if (!result.ok) return result;
    this.commit(result.position);
    return { ok: true };
  }

  private addChat(client: Client, payload: unknown): RoomReply {
    const player = this.findPlayer(client.sessionId);
    if (!player?.connected) return { ok: false, error: "notInRoom" };
    const message = cleanText(payload, CHAT_MAX_LENGTH);
    if (!message) return { ok: false, error: "emptyChat" };
    const sentAt = Date.now();
    if (sentAt - (this.lastChatAt.get(player.id) ?? 0) < 650) return { ok: false, error: "chatCooldown" };
    this.lastChatAt.set(player.id, sentAt);
    if (this.state.chat.length >= CHAT_LIMIT) this.state.chat.shift();
    this.state.chat.push(new ChatMessageState({ id: this.nextChatId++, playerId: player.id, playerName: player.name, message, sentAt }));
    return { ok: true };
  }

  private commit(game: GamePosition): void {
    this.botTimer?.clear();
    this.botTimer = undefined;
    this.game = game;
    syncGameState(this.state, game);
    if (game.phase === "finished") {
      for (const reservation of this.heldSeats.values()) reservation.reject(false);
      this.heldSeats.clear();
      this.suspended.clear();
    }
    const actor = activeBot(game);
    if (!actor) return;

    this.botTimer = this.clock.setTimeout(() => {
      const current = this.game;
      if (current !== game) return;
      let action;
      try {
        action = this.bot.chooseMove(current, actor.id);
      } catch (error) {
        console.error("Errore durante la valutazione del bot", error);
      }
      action ??= getLegalMoves(current, actor.id)[0];
      if (!action) throw new Error(`Turno del bot senza mosse legali (${current.phase}).`);
      const result = applyMove(current, actor.id, { revision: turnRevision(current, actor.id), move: action });
      if (!result.ok) throw new Error(`Mossa del bot rifiutata (${result.error}).`);
      this.commit(result.position);
    }, this.botDelay);
  }
}
