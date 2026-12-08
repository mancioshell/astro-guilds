import { Client, type Room } from "@colyseus/sdk";
import { ACTIVE_GAMES_BATCH_SIZE, ACTIVE_GAMES_PATH, ROOM_TYPE, type ActiveGameSeat, type ActiveGameStatus, type HostedFrame } from "../../shared/protocol.js";
import type { PlayerCount } from "../../shared/types.js";
import { GameState } from "../../server/src/schema/GameState.js";
import type { GameView } from "./gameView.js";

type RoomMessage = "options" | "score" | "start" | "voteOpening" | "setOpening" | "move" | "requestRecruitmentOrder" | "chat" | "suspend";

export interface GameConnection {
  readonly roomId: string;
  readonly sessionId: string;
  readonly reconnectionToken: string;
  readonly state: GameView | null;
  request<Payload, Reply>(message: RoomMessage, payload?: Payload): Promise<Reply>;
  onStateChange(listener: (state: GameView) => void): void;
  onDrop(listener: () => void): void;
  onReconnect(listener: () => void): void;
  onLeave(listener: () => void): void;
  onError(listener: (code: number, message?: string) => void): void;
  disableAutomaticReconnect(): void;
  leave(consented?: boolean): Promise<unknown>;
}

const endpoint = process.env.NEXT_PUBLIC_ASTRO_ENDPOINT;
let colyseus: Client | undefined;

function client(): Client {
  if (!endpoint) throw new Error("Endpoint Colyseus mancante.");
  return colyseus ??= new Client(endpoint);
}

function snapshot(state: GameState | undefined): GameView | null {
  return state?.players.length ? state.toJSON() as unknown as GameView : null;
}

function fromColyseus(room: Room<any, GameState>): GameConnection {
  return {
    get roomId() { return room.roomId; },
    get sessionId() { return room.sessionId; },
    get reconnectionToken() { return room.reconnectionToken; },
    get state() { return snapshot(room.state); },
    request: (message, payload) => room.request(message, payload),
    onStateChange: (listener) => room.onStateChange((state) => { const next = snapshot(state); if (next) listener(next); }),
    onDrop: (listener) => room.onDrop(listener),
    onReconnect: (listener) => room.onReconnect(listener),
    onLeave: (listener) => room.onLeave(listener),
    onError: (listener) => room.onError(listener),
    disableAutomaticReconnect: () => { room.reconnection.enabled = false; },
    leave: (consented) => room.leave(consented),
  };
}

class GameHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function post<T>(body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/game", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(9000)]) : AbortSignal.timeout(9000),
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new GameHttpError(response.status, data?.error ?? "Connessione alla stanza non riuscita.");
  }
  return await response.json() as T;
}

class HttpConnection implements GameConnection {
  readonly roomId: string;
  readonly sessionId: string;
  readonly reconnectionToken: string;
  state: GameView;
  private version: number;
  private signature: string;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly controller = new AbortController();
  private stopped = false;
  private automaticReconnect = true;
  private disconnected = false;
  private readonly stateListeners: Array<(view: GameView) => void> = [];
  private readonly dropListeners: Array<() => void> = [];
  private readonly reconnectListeners: Array<() => void> = [];
  private readonly leaveListeners: Array<() => void> = [];
  private readonly errorListeners: Array<(code: number, message?: string) => void> = [];

  constructor(frame: HostedFrame) {
    if (!frame.token) throw new Error("Il server non ha assegnato un posto.");
    this.roomId = frame.roomId;
    this.sessionId = frame.playerId;
    this.reconnectionToken = frame.token;
    this.state = frame.state as GameView;
    this.version = frame.version;
    this.signature = JSON.stringify(frame.state);
    this.schedule(650);
  }

  onStateChange(listener: (state: GameView) => void): void { this.stateListeners.push(listener); }
  onDrop(listener: () => void): void { this.dropListeners.push(listener); }
  onReconnect(listener: () => void): void { this.reconnectListeners.push(listener); }
  onLeave(listener: () => void): void { this.leaveListeners.push(listener); }
  onError(listener: (code: number, message?: string) => void): void { this.errorListeners.push(listener); }
  disableAutomaticReconnect(): void { this.automaticReconnect = false; }

  async request<Payload, Reply>(message: RoomMessage, payload?: Payload): Promise<Reply> {
    const frame = await post<HostedFrame>({ action: "message", token: this.reconnectionToken, message, payload }, this.controller.signal);
    if (!this.stopped) this.accept(frame);
    return frame.reply as Reply;
  }

  async leave(consented = true): Promise<void> {
    if (this.stopped) return;
    this.stop();
    if (consented) await post({ action: "leave", token: this.reconnectionToken });
  }

  private accept(frame: HostedFrame): void {
    if (frame.version < this.version) return;
    this.version = frame.version;
    const signature = JSON.stringify(frame.state);
    if (signature === this.signature) return;
    this.signature = signature;
    this.state = frame.state as GameView;
    for (const listener of this.stateListeners) listener(this.state);
  }

  private schedule(delay: number): void {
    if (!this.stopped) this.timer = setTimeout(() => void this.poll(), delay);
  }

  private async poll(): Promise<void> {
    let delay = document.visibilityState === "hidden" ? 3200 : 850;
    try {
      const frame = await post<HostedFrame>({ action: "sync", token: this.reconnectionToken }, this.controller.signal);
      if (this.stopped) return;
      this.accept(frame);
      if (this.disconnected) {
        this.disconnected = false;
        for (const listener of this.reconnectListeners) listener();
      }
    } catch (reason) {
      if (this.stopped) return;
      if (!this.automaticReconnect || (reason instanceof GameHttpError && [401, 404].includes(reason.status))) {
        this.stop();
        if (reason instanceof GameHttpError) for (const listener of this.errorListeners) listener(reason.status, reason.message);
        return;
      }
      if (!this.disconnected) {
        this.disconnected = true;
        for (const listener of this.dropListeners) listener();
      }
      delay = 1600;
    }
    this.schedule(delay);
  }

  private stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.controller.abort();
    for (const listener of this.leaveListeners) listener();
  }
}

export const gameTransport = {
  async create(name: string, capacity: PlayerCount, deluxePrestige: boolean): Promise<GameConnection> {
    const options = { name, capacity, deluxePrestige };
    if (endpoint) return fromColyseus(await client().create<GameState>(ROOM_TYPE, options, GameState));
    return new HttpConnection(await post<HostedFrame>({ action: "create", ...options }));
  },
  async join(name: string, roomId: string): Promise<GameConnection> {
    if (endpoint) return fromColyseus(await client().joinById<GameState>(roomId, { name }, GameState));
    return new HttpConnection(await post<HostedFrame>({ action: "join", name, roomId }));
  },
  async resume(token: string): Promise<GameConnection> {
    if (endpoint) return fromColyseus(await client().reconnect<GameState>(token, GameState));
    return new HttpConnection(await post<HostedFrame>({ action: "resume", token }));
  },
  async lookup(seats: readonly ActiveGameSeat[], signal?: AbortSignal): Promise<ActiveGameStatus[]> {
    const games: ActiveGameStatus[] = [];
    for (let index = 0; index < seats.length; index += ACTIVE_GAMES_BATCH_SIZE) {
      const batch = seats.slice(index, index + ACTIVE_GAMES_BATCH_SIZE);
      const result = endpoint
        ? (await client().http.post(ACTIVE_GAMES_PATH, { body: batch, ...(signal ? { signal } : {}) })).data as { games: ActiveGameStatus[] }
        : await post<{ games: ActiveGameStatus[] }>({ action: "list", seats: batch }, signal);
      games.push(...result.games);
    }
    return games;
  },
};
