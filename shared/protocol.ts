import type { EndReason, GameMove, GamePhase, GameSetupOptions, MoveError, PlayerCount, PlayerSetup } from "./types.js";

export const ROOM_TYPE = "astro_guilds";
export const RELAY_ROOM_TYPE = "astro_guilds_relay";
export const RELAY_PATH = "/api/colyseus";
export const NAME_MAX_LENGTH = 24;
export const CHAT_MAX_LENGTH = 240;
export const BOT_NAMES = ["Vela", "Orione", "Nova", "Altair"] as const;
export const ACTIVE_GAMES_PATH = "/active-games";
export const ACTIVE_GAMES_BATCH_SIZE = 24;

export interface JoinOptions extends GameSetupOptions {
  name: string;
  capacity?: PlayerCount;
}

export interface CreateRoomOptions extends JoinOptions {
  capacity: PlayerCount;
}

export interface StartOptions {
  firstOfficerId: string;
}

export type OpeningSettings = { method: "vote" | "random" } | { method: "manual"; firstOfficerId: string };
export type OpeningMethod = OpeningSettings["method"];

export function parseOpeningSettings(players: readonly PlayerSetup[], value: unknown): OpeningSettings | undefined {
  if (!value || typeof value !== "object" || !("method" in value)) return;
  if (value.method === "vote" || value.method === "random") return { method: value.method };
  if (value.method === "manual" && "firstOfficerId" in value) {
    const candidate = players.find(({ id }) => id === value.firstOfficerId);
    if (candidate) return { method: "manual", firstOfficerId: candidate.id };
  }
}

export function fillPlayerSeats(seats: readonly PlayerSetup[], capacity: number): PlayerSetup[] {
  const players = [...seats];
  for (let index = 0; players.length < capacity && index < BOT_NAMES.length; index++) {
    players.push({ id: `bot:${index + 1}`, name: BOT_NAMES[index]!, isBot: true });
  }
  return players;
}

export function selectedFirstOfficer(
  players: readonly PlayerSetup[], options: unknown, votes: readonly string[] = [],
): string | undefined {
  const fallback = options === undefined || options === null
    ? players[0]?.id
    : typeof options === "object" && "firstOfficerId" in options
      ? players.find(({ id }) => id === options.firstOfficerId)?.id
      : undefined;
  if (!fallback) return;
  let winner = fallback;
  let highest = 0;
  for (const { id } of players) {
    const total = votes.filter((vote) => vote === id).length;
    if (total <= highest) continue;
    winner = id;
    highest = total;
  }
  return winner;
}

export function resolveFirstOfficer(
  players: readonly PlayerSetup[], options: unknown, votes: readonly string[], opening: OpeningSettings | undefined,
  draw: (max: number) => number,
): string | undefined {
  if (opening?.method === "random") return players.length > 0 ? players[draw(players.length)]?.id : undefined;
  if (opening?.method === "manual") return players.find(({ id }) => id === opening.firstOfficerId)?.id;
  return selectedFirstOfficer(players, options, votes);
}

export interface RecruitmentOrderRequest {
  round: number;
  rolePicks: number;
}

export const BOT_RECRUITMENT_ORDER_DELAY = 4000;

export interface TurnOptions {
  revision: number;
  moves: GameMove[];
}

export type RoomError = MoveError | "notInRoom" | "hostOnly" | "alreadyStarted" | "invalidFirstOfficer" | "emptyChat" | "chatCooldown";
export type RoomReply = { ok: true } | { ok: false; error: RoomError };

export interface ActiveGameSeat {
  roomId: string;
  playerId: string;
  token: string;
}

export interface ActiveGameStatus {
  roomId: string;
  playerId: string;
  name: string;
  round: number;
  phase: Exclude<GamePhase, "finished">;
  yourTurn: boolean;
  endReasons: EndReason[];
  connection: "connected" | "suspended" | "disconnected";
}

export interface HostedFrame {
  roomId: string;
  playerId: string;
  version: number;
  state: unknown;
  token?: string;
  reply?: unknown;
}

export type HostedRelayReply =
  | { ok: true; frame: HostedFrame }
  | { ok: false; status: number; message: string };
