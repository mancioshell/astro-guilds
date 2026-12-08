import { ArrowRight, Bot, Check, ChevronRight, CircleHelp, Compass, Copy, Crown, Hexagon, History, Link, Orbit, Rocket, Satellite, Users, Zap } from "lucide-react";
import { useState, type FormEvent } from "react";
import { defaultLobbyBotProfile, type BotProfileSelection } from "../../../shared/bots.js";
import { NAME_MAX_LENGTH, fillPlayerSeats, selectedFirstOfficer, type ActiveGameStatus, type CreateRoomOptions, type OpeningMethod, type OpeningSettings } from "../../../shared/protocol.js";
import { DELUXE_PRESTIGE_RESERVE, PLAYER_COUNT_RULES, type PlayerCount } from "../../../shared/types.js";
import { PHASE_NAMES, type GameView } from "../gameView.js";
import type { ActiveGamesState, ConnectionStatus } from "../useGameRoom.js";
import { Brand, ProgressButton } from "./GameIcons.js";
import { BOT_DIFFICULTY_CHOICES, BOT_DIFFICULTY_ICONS, BOT_PERSONALITY_CHOICES, BOT_PERSONALITY_ICONS, BotProfileMarks } from "./BotProfiles.js";
import "./landingMotion.css";

export function ShareCode({ code, invite = false }: { code: string; invite?: boolean }) {
  const [status, setStatus] = useState("");
  const [fallback, setFallback] = useState("");
  const copy = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set("room", code);
    const text = invite ? url.toString() : code;
    try {
      await navigator.clipboard.writeText(text);
      setStatus(invite ? "Link copiato" : "Codice copiato");
      setFallback("");
    } catch {
      setFallback(text);
      setStatus("Seleziona e copia");
    }
  };
  return <div className="share-control">
    <button className={invite ? "button secondary full" : "button subtle share-code"} onClick={() => void copy()} type="button" title={invite ? "Copia link di invito" : "Copia codice stanza"}>
      {status.includes("copiat") ? <Check size={16} aria-hidden="true" /> : invite ? <Link size={16} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      {invite ? "Copia invito" : <span className="font-mono">{code}</span>}
    </button>
    {status && <span className={`share-feedback ${fallback ? "copy-fallback" : ""}`} role="status">{status}
      {fallback && <input readOnly aria-label={invite ? "Link di invito" : "Codice da copiare"} value={fallback} onFocus={(event) => event.currentTarget.select()} />}
    </span>}
  </div>;
}

interface LobbyProps {
  invite: string;
  status: ConnectionStatus;
  error: string;
  roomCode?: string;
  view: GameView | null;
  selfId: string;
  starting: boolean;
  voting: boolean;
  onCreate: (options: CreateRoomOptions) => void;
  onJoin: (name: string, code: string) => void;
  onStart: () => void;
  onVote: (id: string) => void;
  onOpening: (settings: OpeningSettings) => void;
  onBotProfile: (settings: BotProfileSelection) => void;
  onLeave: () => void;
  onRules: () => void;
  activeGames: ActiveGamesState;
  onResume: (match: ActiveGameStatus) => void;
}

const OPENING_METHODS = { vote: "Votazione", random: "Sorteggio", manual: "Scelta concordata" } as const;

export function Lobby({ invite, status, error, roomCode, view, selfId, starting, voting,
  onCreate, onJoin, onStart, onVote, onOpening, onBotProfile, onLeave, onRules, activeGames, onResume }: LobbyProps) {
  const [mode, setMode] = useState<"create" | "join">(invite ? "join" : "create");
  const [capacity, setCapacity] = useState<PlayerCount>(3);
  const [deluxePrestige, setDeluxePrestige] = useState(false);
  const [balancedGame, setBalancedGame] = useState(false);
  const [recruitmentInTurnOrder, setRecruitmentInTurnOrder] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState(invite);
  const busy = status === "connecting" || status === "reconnecting" || Boolean(roomCode && !view);
  const host = view?.hostId === selfId;
  const slots = view ? Array.from({ length: view.capacity }, (_, index) => view.players[index]) : [];
  const starters = view?.phase === "lobby" ? fillPlayerSeats(view.players, view.capacity) : [];
  const bots = starters.filter(({ isBot }) => isBot);
  const votes = view?.players.map(({ openingVote }) => openingVote) ?? [];
  const ownVote = view?.players.find(({ id }) => id === selfId)?.openingVote;
  const selectedVote = starters.find(({ id }) => id === ownVote)?.id ?? "";
  const leader = starters.find(({ id }) => id === selectedFirstOfficer(starters, undefined, votes));
  const method = view?.openingMethod ?? "vote";
  const nominee = starters.find(({ id }) => id === view?.openingNominee);
  const tally = starters.map(({ id, name }) => ({ name, count: votes.filter((vote) => vote === id).length }))
    .filter(({ count }) => count > 0).map(({ name, count }) => `${name} ${count}`).join(" · ");
  const savedMatches = <HomeGames list={activeGames} busy={busy} onResume={onResume} />;

  function chooseMethod(method: OpeningMethod) {
    if (method === "manual") {
      if (leader) onOpening({ method, firstOfficerId: leader.id });
    } else onOpening({ method });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    if (mode === "create") onCreate({
      name: name.trim(), capacity, deluxePrestige: capacity === 5 && deluxePrestige, balancedGame, recruitmentInTurnOrder,
    });
    else if (code.trim()) onJoin(name.trim(), code.trim());
  }

  return <div className="landing">
    <header className="topbar landing-bar"><div className="topbar-inner"><Brand />
      <button type="button" className="button subtle" onClick={onRules}><CircleHelp size={17} aria-hidden="true" /> Regole</button>
    </div></header>
    <main className="landing-main">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-visual" aria-hidden="true">
          <div className="orbit-ring ring-outer" /><div className="orbit-ring ring-mid" /><div className="orbit-ring ring-inner" />
          <div className="orbit-crosshair" /><span className="orbit-node node-top"><Zap size={19} /></span>
          <span className="orbit-node node-left"><Hexagon size={20} /></span><span className="orbit-node node-right"><Satellite size={19} /></span>
          <span className="orbit-core"><Orbit size={78} strokeWidth={0.85} /></span>
          <i className="orbit-star star-one" /><i className="orbit-star star-two" /><i className="orbit-star star-three" />
          <span className="deep-field">
            <i className="deep-star" /><i className="deep-star" /><i className="deep-star" />
            <i className="deep-star" /><i className="deep-star" /><i className="deep-star" />
            <i className="deep-star" /><i className="deep-star" />
          </span>
          <span className="orbit-comet" />
        </div>
        <div className="hero-copy">
          <p className="eyebrow hero-label"><span className="status-dot" /> Strategia galattica a turni</p>
          <h1 id="hero-title">Astro<br /><span>Guilds</span></h1>
          <p>Guida una gilda tra le stelle. Esplora nuovi settori, costruisci la tua rete produttiva e conquista Prestigio sulle rotte cargo.</p>
          <div className="hero-meta"><span><Users size={16} aria-hidden="true" /> 2–5 giocatori</span><span><Bot size={16} aria-hidden="true" /> Gioca con amici o bot</span></div>
        </div>
      </section>

      <section className="panel lobby-panel" aria-labelledby="lobby-title">
        <span className="section-icon"><Compass size={23} aria-hidden="true" /></span>
        {roomCode && view?.phase === "lobby" ? <>
          <div className="lobby-heading"><h2 id="lobby-title">Sala d’attesa</h2><p>Invita i tuoi amici con il codice stanza.</p></div>
          <label className="field-label" htmlFor="invite-code">Codice stanza</label>
          <input id="invite-code" className="lobby-code" value={roomCode} readOnly onFocus={(event) => event.currentTarget.select()} />
          <ShareCode code={roomCode} invite />
          <div className="lobby-roster" aria-label="Posti disponibili">
            {slots.map((player, index) => <div className="lobby-seat" key={player?.id ?? index}>
              <span className="seat-token"><Users size={15} aria-hidden="true" /></span>
              <span><strong>{player?.name ?? "Posto libero"}</strong><small>{player ? (player.connected ? player.id === selfId ? "Tu" : "Connesso" : "In riconnessione") : "Assegnato a un bot all’avvio"}</small></span>
              {player && player.id === view.hostId && <Crown size={16} className="text-gold" aria-label="Organizzatore" />}
            </div>)}
          </div>
          {bots.length > 0 && <details className="rounded-lg border border-[#35495e] px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold">Bot della partita</summary>
            <div className="mt-2 grid gap-3">
              {bots.map(({ id, name }) => {
                const profile = view.botProfiles?.find(({ playerId }) => playerId === id) ?? defaultLobbyBotProfile(id);
                const Difficulty = BOT_DIFFICULTY_ICONS[profile.difficulty];
                const Personality = BOT_PERSONALITY_ICONS[profile.personality];
                return <fieldset key={id} className="grid gap-2" disabled={starting || busy || voting}>
                  <legend className="mb-2 text-sm font-semibold">{name}</legend>
                  {host ? <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs">
                      <span className="mb-2 flex items-center gap-1"><Difficulty size={14} aria-hidden="true" />Difficoltà <span className="sr-only">di {name}</span></span>
                      <select value={profile.difficulty} onChange={(event) => onBotProfile({
                        ...profile, playerId: id, difficulty: event.currentTarget.value as BotProfileSelection["difficulty"],
                      })}>
                        {Object.entries(BOT_DIFFICULTY_CHOICES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="mb-2 flex items-center gap-1"><Personality size={14} aria-hidden="true" />Personalità <span className="sr-only">di {name}</span></span>
                      <select value={profile.personality} onChange={(event) => onBotProfile({
                        ...profile, playerId: id, personality: event.currentTarget.value as BotProfileSelection["personality"],
                      })}>
                        {Object.entries(BOT_PERSONALITY_CHOICES).map(([value, { name }]) => <option value={value} key={value}>{name}</option>)}
                      </select>
                    </label>
                  </div> : <BotProfileMarks profile={profile} />}
                  <small>{BOT_PERSONALITY_CHOICES[profile.personality].description}</small>
                </fieldset>;
              })}
            </div>
          </details>}
          {view.capacity === 5 && <p className="inline-tip">Riserva iniziale di Prestigio · {view.deluxePrestige
            ? `${DELUXE_PRESTIGE_RESERVE} (Deluxe)`
            : `${PLAYER_COUNT_RULES[5].prestigeReserve} (classica)`}</p>}
          {view.balancedGame && <p className="inline-tip">Variante Balanced Game attiva</p>}
          <p className="inline-tip">Assegnazione dei Droni · {view.recruitmentInTurnOrder ? "In ordine di turno" : "Simultanea"}</p>
          {error && <p className="error-note" role="alert">{error}</p>}
          {host ? <div>
            <label className="field-label" htmlFor="opening-method">Come scegliere il Primo Ufficiale</label>
            <select id="opening-method" value={method} disabled={starting || busy || voting}
              onChange={(event) => chooseMethod(event.currentTarget.value as OpeningMethod)}>
              {Object.entries(OPENING_METHODS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div> : <p className="inline-tip" role="status">Metodo per il Primo Ufficiale · {OPENING_METHODS[method]}</p>}
          {method === "vote" && <div>
            <label className="field-label" htmlFor="first-officer">Primo Ufficiale</label>
            <select id="first-officer" value={selectedVote} disabled={starting || busy || voting}
              onChange={(event) => onVote(event.currentTarget.value)}>
              <option value="">Nessuna preferenza</option>
              {starters.map(({ id, name, isBot }) => <option key={id} value={id}>{name}{isBot ? " (bot)" : ""}</option>)}
            </select>
            <div className="mt-2 grid gap-2">
              <p className="inline-tip" role="status">{tally
                ? `Voti · ${tally}. In testa ${leader?.name}.`
                : `In assenza di voti inizia ${leader?.name ?? "il primo posto"}.`}</p>
              <small>A parità di voti vale l’ordine dei posti in sala.</small>
            </div>
          </div>}
          {method === "random" && <p className="inline-tip">Il Primo Ufficiale sarà sorteggiato all’avvio.</p>}
          {method === "manual" && (host ? <div>
            <label className="field-label" htmlFor="first-officer">Primo Ufficiale</label>
            <select id="first-officer" value={nominee?.id ?? ""} disabled={starting || busy || voting}
              onChange={(event) => onOpening({ method, firstOfficerId: event.currentTarget.value })}>
              <option value="" disabled>Scegli un pilota</option>
              {starters.map(({ id, name, isBot }) => <option key={id} value={id}>{name}{isBot ? " (bot)" : ""}</option>)}
            </select>
          </div> : <p className="inline-tip" role="status">
            {nominee ? `Primo Ufficiale · ${nominee.name}` : "In attesa della scelta del Primo Ufficiale."}
          </p>)}
          {host
            ? <button type="button" className="button primary full" disabled={starting || busy || voting || (method === "manual" && !nominee)} onClick={onStart}>
            {starting ? <ProgressButton label="Avvio" /> : <><Rocket size={18} aria-hidden="true" /> Inizia partita <ArrowRight size={18} aria-hidden="true" /></>}
            </button>
            : <p className="inline-tip" role="status">In attesa che l’organizzatore avvii la partita.</p>}
          <button type="button" className="button subtle full" onClick={onLeave}>Lascia la stanza</button>
        </> : <>
          <div className="lobby-heading"><h2 id="lobby-title">Prepara la partita</h2><p>Crea una stanza o entra con un codice.</p></div>
          {activeGames.games.length > 0 && savedMatches}
          <div className="switcher" aria-label="Modalità di accesso">
            <button type="button" aria-pressed={mode === "create"} disabled={busy} onClick={() => setMode("create")}>Crea stanza</button>
            <button type="button" aria-pressed={mode === "join"} disabled={busy} onClick={() => setMode("join")}>Entra con codice</button>
          </div>
          <form className="lobby-form" onSubmit={submit}>
            <div><label className="field-label" htmlFor="pilot-name">Nome del pilota</label>
              <input autoComplete="nickname" id="pilot-name" value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Es. Ada" required maxLength={NAME_MAX_LENGTH} disabled={busy} /></div>
            {mode === "create" ? <fieldset className="seat-count"><legend>Posti totali</legend>
              <div>{([2, 3, 4, 5] as const).map((count) => <button key={count} type="button" aria-pressed={capacity === count} onClick={() => setCapacity(count)} disabled={busy}>{count}</button>)}</div>
              <small>I posti liberi verranno occupati da bot all’avvio.</small>
            </fieldset> : <div><label className="field-label" htmlFor="room-code">Codice stanza</label>
              <input autoComplete="off" autoCapitalize="none" spellCheck={false} id="room-code" value={code} onChange={(event) => setCode(event.currentTarget.value)} placeholder="Incolla il codice" required maxLength={80} disabled={busy} /></div>}
            {mode === "create" && capacity === 5 && <div>
              <label className="field-label" htmlFor="prestige-reserve">Riserva iniziale di Prestigio</label>
              <select id="prestige-reserve" value={deluxePrestige ? "deluxe" : "classic"}
                onChange={(event) => setDeluxePrestige(event.currentTarget.value === "deluxe")} disabled={busy}>
                <option value="classic">Classica · {PLAYER_COUNT_RULES[5].prestigeReserve} punti</option>
                <option value="deluxe">Deluxe · {DELUXE_PRESTIGE_RESERVE} punti</option>
              </select>
            </div>}
            {mode === "create" && <div>
              <label className="field-label" htmlFor="recruitment-order">Assegnazione dei Droni</label>
              <select id="recruitment-order" value={recruitmentInTurnOrder ? "ordered" : "simultaneous"}
                onChange={(event) => setRecruitmentInTurnOrder(event.currentTarget.value === "ordered")}
                aria-describedby="recruitment-order-rules" disabled={busy}>
                <option value="simultaneous">Simultanea</option>
                <option value="ordered">In ordine di turno</option>
              </select>
              <small id="recruitment-order-rules" className="mt-2 block">Vale per ogni fase Reclutatore. In ordine di turno, inizia il Reclutatore.</small>
            </div>}
            {mode === "create" && <div>
              <label className="choice-toggle">
                <input type="checkbox" checked={balancedGame} aria-describedby="balanced-game-rules"
                  onChange={(event) => setBalancedGame(event.currentTarget.checked)} disabled={busy} />
                <span>Balanced Game</span>
              </label>
              <small id="balanced-game-rules">Laboratorio Ricerca 8 Crediti, Centro Logistico 7. Chi parte con Energia riceve 1 Credito in meno.</small>
            </div>}
            {error && <p className="error-note" role="alert">{error}</p>}
            <button className="button primary full" disabled={busy} type="submit">
              {busy ? <ProgressButton label={status === "reconnecting" ? "Riconnessione" : "Connessione"} /> : <>
                {mode === "create" ? "Crea stanza" : "Entra nella stanza"}<ChevronRight size={18} aria-hidden="true" />
              </>}
            </button>
          </form>
          {activeGames.games.length === 0 && savedMatches}
        </>}
      </section>
    </main>
  </div>;
}

function HomeGames({ list, busy, onResume }: { list: ActiveGamesState; busy: boolean; onResume: (match: ActiveGameStatus) => void }) {
  return <section className="home-games" aria-labelledby="home-games-heading">
    <h3 id="home-games-heading"><History size={17} aria-hidden="true" /> Partite in corso</h3>
    {list.status === "unavailable" && <p>Il server non risponde. Sto cercando di recuperare le partite.</p>}
    {list.status === "loading" && list.games.length === 0 && <p>Verifica delle partite in corso.</p>}
    {list.status === "ready" && list.games.length === 0 && <p>Quando sospendi una partita, la trovi qui.</p>}
    <ul className="home-game-list">
      {list.games.map((game) => {
        const open = game.connection === "connected";
        return <li key={`${game.roomId}/${game.playerId}`} className="home-game">
          <div className="home-game-info">
            <div><strong>{game.name}</strong> <span className="font-mono">{game.roomId}</span></div>
            <p>{game.endReasons.length ? "Ultimo round" : `Round ${game.round}`} · {PHASE_NAMES[game.phase]}</p>
            <p>{open ? "Aperta in un’altra scheda" : game.yourTurn ? "Tocca a te" : "Turno di un’altra gilda"}</p>
          </div>
          <button type="button" className="button secondary" aria-label={`Riprendi la partita ${game.roomId} di ${game.name}`}
            disabled={busy || open || list.status === "unavailable"} onClick={() => onResume(game)}>Riprendi</button>
        </li>;
      })}
    </ul>
  </section>;
}
