import type { ActiveGameSeat } from "../../shared/protocol.js";

export const SAVED_SEAT_PREFIX = "astro-guilds.seat.";

function storageKey(seat: Pick<ActiveGameSeat, "roomId" | "playerId">): string {
  return `${SAVED_SEAT_PREFIX}${seat.roomId}/${seat.playerId}`;
}

function parseSeat(key: string, value: string | null): ActiveGameSeat | undefined {
  try {
    const seat = JSON.parse(value ?? "null") as Partial<ActiveGameSeat> | null;
    if (seat && typeof seat.roomId === "string" && typeof seat.playerId === "string" && typeof seat.token === "string"
      && seat.token.startsWith(`${seat.roomId}:`) && key === storageKey({ roomId: seat.roomId, playerId: seat.playerId })) {
      return { roomId: seat.roomId, playerId: seat.playerId, token: seat.token };
    }
  } catch { /* Una voce illeggibile non impedisce di caricare gli altri posti. */ }
}

export function savedSeats(): ActiveGameSeat[] {
  try {
    const storage = window.localStorage;
    const result: ActiveGameSeat[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(SAVED_SEAT_PREFIX)) continue;
      const seat = parseSeat(key, storage.getItem(key));
      if (seat) result.push(seat);
    }
    return result;
  } catch { return []; }
}

export function savedSeat(game: Pick<ActiveGameSeat, "roomId" | "playerId">): ActiveGameSeat | undefined {
  try {
    const key = storageKey(game);
    return parseSeat(key, window.localStorage.getItem(key));
  } catch { return undefined; }
}

export function rememberSeat(seat: ActiveGameSeat): boolean {
  try {
    const key = storageKey(seat);
    if (window.localStorage.getItem(key) !== JSON.stringify(seat)) window.localStorage.setItem(key, JSON.stringify(seat));
    return true;
  } catch { return false; }
}

export function forgetSeat(seat: ActiveGameSeat): void {
  try {
    if (savedSeat(seat)?.token === seat.token) window.localStorage.removeItem(storageKey(seat));
  } catch { /* Il browser può impedire l'accesso alla memoria locale. */ }
}
