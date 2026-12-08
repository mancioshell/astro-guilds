import { useCallback, useEffect, useRef, useState } from "react";
import type { ActiveGameSeat, ActiveGameStatus, RoomReply } from "../../shared/protocol.js";
import type { PlayerCount } from "../../shared/types.js";
import type { GameView } from "./gameView.js";
import { gameTransport, type GameConnection } from "./gameTransport.js";
import { SAVED_SEAT_PREFIX, forgetSeat, rememberSeat, savedSeat, savedSeats } from "./savedGames.js";

const STORAGE_KEY = "astro-guilds.reconnection";
export type { GameConnection } from "./gameTransport.js";
export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting";
export type ActiveGamesState = { games: ActiveGameStatus[]; status: "loading" | "ready" | "unavailable" };

function roomSeat(room: GameConnection): ActiveGameSeat {
  return { roomId: room.roomId, playerId: room.sessionId, token: room.reconnectionToken };
}

function useActiveGames(enabled: boolean): ActiveGamesState {
  const [list, setList] = useState<ActiveGamesState>({ games: [], status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = async () => {
      clearTimeout(timer);
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const games = await gameTransport.lookup(savedSeats(), current.signal);
        if (!current.signal.aborted) setList({ games, status: "ready" });
      } catch {
        if (!current.signal.aborted) setList((previous) => ({ ...previous, status: "unavailable" }));
      } finally {
        if (!current.signal.aborted) timer = setTimeout(() => void refresh(), 5000);
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(SAVED_SEAT_PREFIX)) void refresh();
    };
    window.addEventListener("storage", onStorage);
    void refresh();
    return () => {
      request?.abort();
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, [enabled]);
  return list;
}

function savedToken(): string | null {
  try { return sessionStorage.getItem(STORAGE_KEY); }
  catch { return null; }
}

function saveToken(value: string | null): void {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, value);
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* Il gioco resta disponibile se il browser disabilita sessionStorage. */ }
}

function errorText(error: unknown): string {
  if (error instanceof Error && /already started|locked|full|seats|already full/i.test(error.message)) {
    return "La stanza è piena o la partita è già iniziata.";
  }
  if (error instanceof Error && /not found|no rooms|does not exist/i.test(error.message)) {
    return "Stanza non trovata. Controlla il codice e riprova.";
  }
  if (error instanceof Error && /pilota|posti|iniziata/i.test(error.message)) return error.message;
  return "Connessione alla stanza non riuscita. Riprova tra poco.";
}

export function useGameRoom() {
  const [room, setRoom] = useState<GameConnection | null>(null);
  const [view, setView] = useState<GameView | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [error, setError] = useState("");
  const [suspending, setSuspending] = useState(false);
  const current = useRef<GameConnection | null>(null);
  const connecting = useRef(false);
  const parking = useRef(false);
  const activeGames = useActiveGames(!room && status === "idle");

  const attach = useCallback((joined: GameConnection) => {
    current.current = joined;
    setRoom(joined);
    setStatus("connected");
    saveToken(joined.reconnectionToken);

    let recordedToken = "";
    const syncSeat = (next: GameView) => {
      if (next.phase === "finished") forgetSeat(roomSeat(joined));
      else if (next.round > 0 && recordedToken !== joined.reconnectionToken && rememberSeat(roomSeat(joined))) {
        recordedToken = joined.reconnectionToken;
      }
    };
    const snapshot = (next: GameView) => {
      if (current.current !== joined) return;
      syncSeat(next);
      setView(next);
    };
    joined.onStateChange(snapshot);
    if (joined.state) snapshot(joined.state);
    joined.onDrop(() => {
      if (current.current === joined) setStatus("reconnecting");
    });
    joined.onReconnect(() => {
      if (current.current !== joined) return;
      saveToken(joined.reconnectionToken);
      if (joined.state) syncSeat(joined.state);
      setError("");
      setStatus("connected");
    });
    joined.onLeave(() => {
      if (current.current !== joined) return;
      current.current = null;
      setRoom(null);
      setView(null);
      setStatus("idle");
      saveToken(null);
      setError("La connessione è terminata. Puoi creare una nuova stanza o unirti con un codice.");
    });
    joined.onError((_code, message) => {
      if (current.current === joined && message) setError(errorText(new Error(message)));
    });
  }, []);

  const connect = useCallback(async (action: () => Promise<GameConnection>, mode: "join" | "restore" | "resume" = "join") => {
    if (connecting.current || current.current) return;
    connecting.current = true;
    setError("");
    setStatus(mode === "join" ? "connecting" : "reconnecting");
    try {
      attach(await action());
    } catch (reason) {
      setStatus("idle");
      if (mode === "restore") saveToken(null);
      setError(mode === "restore" ? "Il rientro automatico non è riuscito. Controlla le partite in corso."
        : mode === "resume" && reason instanceof SavedGameUnavailable ? reason.message : errorText(reason));
    } finally {
      connecting.current = false;
    }
  }, [attach]);

  useEffect(() => {
    const token = savedToken();
    if (token) void connect(() => gameTransport.resume(token), "restore");
  }, [connect]);

  const create = (name: string, capacity: PlayerCount, deluxePrestige: boolean) =>
    connect(() => gameTransport.create(name, capacity, deluxePrestige));
  const join = (name: string, code: string) => connect(() => gameTransport.join(name, code));
  const resume = (game: ActiveGameStatus) => connect(async () => {
    const seat = savedSeat(game);
    if (!seat) throw new SavedGameUnavailable("Il posto salvato non è più disponibile.");
    const [available] = await gameTransport.lookup([seat]);
    if (!available) throw new SavedGameUnavailable("Questa partita non è più disponibile.");
    if (available.connection === "connected") throw new SavedGameUnavailable("La partita è già aperta in un’altra scheda.");
    return gameTransport.resume(seat.token);
  }, "resume");

  function showHome() {
    current.current = null;
    saveToken(null);
    setRoom(null);
    setView(null);
    setStatus("idle");
    setError("");
  }

  function leave() {
    const existing = current.current;
    if (parking.current) return;
    if (existing) forgetSeat(roomSeat(existing));
    showHome();
    void existing?.leave().catch(() => undefined);
  }

  async function suspend(): Promise<void> {
    const existing = current.current;
    if (!existing || parking.current || status !== "connected") return;
    if (!rememberSeat(roomSeat(existing))) {
      setError("Il browser deve poter salvare il posto per tornare alla partita dal menu.");
      return;
    }
    parking.current = true;
    setSuspending(true);
    setError("");
    try {
      const reply = await existing.request<undefined, RoomReply>("suspend");
      if (!reply.ok) {
        setError(reply.error === "gameFinished" ? "La partita è conclusa." : "Il posto non è disponibile per la sospensione.");
        return;
      }
      if (current.current !== existing) return;
      existing.disableAutomaticReconnect();
      showHome();
      await existing.leave(false);
    } catch {
      setError("La sospensione non è stata confermata. Controlla la connessione e riprova.");
    } finally {
      parking.current = false;
      setSuspending(false);
    }
  }

  return { room, view, status, error, setError, create, join, leave, suspend, suspending, activeGames, resume };
}

class SavedGameUnavailable extends Error {}
