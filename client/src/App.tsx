"use client";

import { AlertCircle, ChevronRight, CircleHelp, Home, Layers3, Satellite, Store, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BUILDINGS } from "../../shared/buildings.js";
import type { BotProfileSelection } from "../../shared/bots.js";
import type { OpeningSettings, RoomError, RoomReply, TurnOptions } from "../../shared/protocol.js";
import { ROLE_NAMES, type DroneLocation, type GameMove, type MoveRequest } from "../../shared/types.js";
import { Board } from "./components/Board.js";
import { CargoShips } from "./components/CargoShips.js";
import { FinalRoundNotice, MatchProgress, RoundBadge, isFinalRound } from "./components/FinalRoundNotice.js";
import { Brand, ProgressButton, ROLE_VISUALS } from "./components/GameIcons.js";
import { MarketLegendButton, MarketPrices, MarketReference, StructuresReference } from "./components/GameReference.js";
import { Fleet, GameActivity, Results, Supplies } from "./components/GameSidebars.js";
import { Lobby, ShareCode } from "./components/Lobby.js";
import { Modal } from "./components/Modal.js";
import { Market, TurnConsole, matchesSectorPlacement, type Placement } from "./components/TurnConsole.js";
import { WarehouseModal } from "./components/WarehouseModal.js";
import { isSimultaneousPhase, simultaneousRevision, type GameView } from "./gameView.js";
import { useGameMotions } from "./useGameMotions.js";
import { useGameRoom, type GameConnection } from "./useGameRoom.js";

const ERRORS: Record<RoomError, string> = {
  staleRevision: "Il turno è cambiato. Le mosse disponibili sono state aggiornate.",
  notYourTurn: "Questa mossa è riservata al giocatore di turno.",
  illegalMove: "Questa mossa non è più disponibile.",
  gameFinished: "La partita è conclusa.",
  notInRoom: "La connessione alla stanza è in attesa di ripristino.",
  hostOnly: "Solo l’organizzatore può cambiare le impostazioni e avviare la partita.",
  alreadyStarted: "La partita è già iniziata.",
  invalidFirstOfficer: "Il Primo Ufficiale selezionato non è più disponibile. Scegli un altro posto.",
  invalidBotProfile: "Il profilo del bot o il suo posto non è più disponibile.",
  emptyChat: "Scrivi un messaggio prima di inviarlo.",
  chatCooldown: "Attendi un istante prima di inviare un altro messaggio.",
};

function Rules({ close }: { close: () => void }) {
  return <Modal title="Regole di Astro Guilds" onClose={close}>
    <div className="modal-body rules-body">
      <p>Guadagni Prestigio spedendo risorse e costruendo Strutture. Vince la gilda con più VP. A parità contano la somma di Crediti e risorse, poi il primo posto è condiviso.</p>
      <div className="rules-roles">
        {Object.entries(ROLE_VISUALS).filter(([id]) => id !== "researcher-2").map(([key, details]) => {
          const Icon = details.icon;
          return <div key={key}><Icon size={18} style={{ color: details.color }} aria-hidden="true" />
            <div><h3>{ROLE_NAMES[key as keyof typeof ROLE_NAMES]}</h3><p>{details.base} {details.privilege}</p></div></div>;
        })}
      </div>
      <h3>Turni e plancia</h3>
      <p>Puoi annullare la scelta del ruolo prima della conferma. Chi conferma incassa i Crediti sulla carta e può usare il privilegio del ruolo. Poi tutti svolgono l’azione a partire da quella gilda. A fine round i ruoli inutilizzati accumulano 1 Credito e il Primo Ufficiale passa al posto successivo. Ogni plancia ha 12 spazi per Settori e Miniere e 12 per Strutture. Un settore o una struttura si attivano con almeno un Drone.</p>
      <p>Alla creazione della stanza scegli se assegnare i Droni simultaneamente o in ordine di turno. L’impostazione vale per tutte le fasi Reclutatore. In ordine di turno, il Reclutatore assegna per primo.</p>
      <p>L’offerta dei Settori è visibile prima della scelta del ruolo. Ogni gilda, in ordine di turno, può produrre tutte le risorse che le spettano dalla riserva comune oppure passare. Dopo il giro, il Produttore può prendere una risorsa extra di un tipo che ha prodotto e che è ancora disponibile.</p>
      <p>Il Produttore è una scelta delicata. Se la gilda successiva sceglie Mercante o Comandante, può vendere o caricare prima di te. Se scegli l’ultimo ruolo del round, conta chi aprirà il round seguente.</p>
      <p>Fra i Cargo compatibili, usa quello che imbarca più unità del tipo scelto. Il Prestigio personale viene rivelato alle altre gilde nella classifica finale.</p>
      <h3>Fine partita</h3>
      <p>Il round si completa se finisce il Prestigio, se la Nave Coloniale non può essere ricaricata a sufficienza o se una gilda occupa tutti i suoi spazi Struttura. Alla fine si sommano i VP delle spedizioni, i VP base delle Strutture e i bonus delle Strutture Grandi attive.</p>
      <h3>Variante a due</h3>
      <p>Di base ogni gilda parte con 3 Crediti. Il Primo Ufficiale riceve Silicio e l’altra gilda Energia. Si usano 35 Settori, 5 Miniere e 40 merci. Ci sono 65 VP, 40 Droni in riserva e 2 sulla Nave Coloniale. Si scelgono tre ruoli a testa, alternandosi. Le due stive Cargo contengono 4 e 6 risorse.</p>
      <h3>Balanced Game</h3>
      <p>Se attivi la variante alla creazione della stanza, il Laboratorio Ricerca costa 8 Crediti e il Centro Logistico 7. Le gilde che iniziano con Energia ricevono 1 Credito in meno.</p>
    </div>
  </Modal>;
}

interface GameScreenProps {
  room: GameConnection;
  game: GameView;
  connected: boolean;
  error: string;
  onError: (message: string) => void;
  onRules: () => void;
  onLeave: () => void;
  onSuspend: () => void;
  suspending: boolean;
}

function GameScreen({ room, game, connected, error, onError, onRules, onLeave, onSuspend, suspending }: GameScreenProps) {
  const self = game.players.find(({ id }) => id === room.sessionId)!;
  const finished = game.phase === "finished";
  const finalRound = isFinalRound(game);
  const simultaneous = isSimultaneousPhase(game);
  const simultaneousTurn = simultaneousRevision(self);
  const myTurn = !finished && (simultaneous ? simultaneousTurn > 0 : game.activePlayerId === self.id);
  const actionRevision = simultaneous ? simultaneousTurn : game.revision;
  const scope = `${game.round}/${game.rolePicks}/${game.phase}/${simultaneous ? self.id : game.activePlayerId}`;
  const [inspected, setInspected] = useState<{ scope: string; id: string }>();
  const [selection, setSelection] = useState<{ scope: string; placement: Placement; waiveBonus?: boolean; mineDiscount: number | undefined }>();
  const [staffing, setStaffing] = useState<{ scope: string; enabled: boolean }>();
  const [drone, setDrone] = useState<{ scope: string; from: DroneLocation }>();
  const [warehouse, setWarehouse] = useState<string>();
  const [leavePrompt, setLeavePrompt] = useState(false);
  const [reference, setReference] = useState<"structures" | "market">();
  const [turnOptions, setTurnOptions] = useState<TurnOptions>();
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState<number>();
  const [myPrestige, setMyPrestige] = useState(-1);
  const busyMove = useRef<number | null>(null);
  const motions = useGameMotions(game.motions, connected);
  const boardPlayer = (inspected?.scope === scope && game.players.find(({ id }) => id === inspected.id)) || self;
  const currentSelection = selection?.scope === scope ? selection : undefined;
  const placement = currentSelection?.placement ?? null;
  const waiveEngineeringBonus = currentSelection?.waiveBonus ?? false;
  const mineDiscount = currentSelection?.mineDiscount;
  const droneSource = drone?.scope === scope ? drone.from : null;
  const actionReady = connected && !suspending && myTurn && pending !== actionRevision && turnOptions?.revision === actionRevision;
  const choices = actionReady ? turnOptions.moves : [];
  const canStaff = choices.some((move) => "staff" in move && move.staff);
  const staff = canStaff && (staffing?.scope !== scope || staffing.enabled);

  useEffect(() => {
    if (!connected || finished) return;
    let active = true;
    void room.request<undefined, { prestige: number }>("score").then(({ prestige }) => {
      if (active) setMyPrestige(prestige);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [room, connected, finished, game.revision]);

  useEffect(() => {
    if (!connected || !myTurn) return;
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const fetchMoves = () => {
      void room.request<undefined, TurnOptions>("options").then((options) => {
        if (active) setTurnOptions(options);
      }).catch(() => {
        if (!active) return;
        retry = setTimeout(fetchMoves, 900);
      });
    };
    fetchMoves();
    return () => { active = false; clearTimeout(retry); };
  }, [room, connected, myTurn, actionRevision, refresh]);

  async function sendMove(move: GameMove): Promise<void> {
    if (!actionReady || busyMove.current === actionRevision) return;
    const revision = actionRevision;
    busyMove.current = revision;
    setPending(revision);
    onError("");
    if (move.kind === "transferDrone") setDrone(undefined);
    try {
      const reply = await room.request<MoveRequest, RoomReply>("move", { revision, move });
      if (reply.ok) {
        if (move.kind === "store") setWarehouse(undefined);
        if (move.kind === "exploreDeck") setSelection(undefined);
      } else {
        onError(ERRORS[reply.error]);
        setPending((previous) => previous === revision ? undefined : previous);
        setRefresh((previous) => previous + 1);
      }
    } catch {
      onError("La mossa non è stata confermata. Attendi l’aggiornamento della stanza.");
      setPending((previous) => previous === revision ? undefined : previous);
      setRefresh((previous) => previous + 1);
    } finally {
      if (busyMove.current === revision) busyMove.current = null;
    }
  }

  async function sendChat(message: string): Promise<boolean> {
    if (!connected) return false;
    try {
      const reply = await room.request<string, RoomReply>("chat", message);
      onError(reply.ok ? "" : ERRORS[reply.error]);
      return reply.ok;
    } catch {
      onError("Invio del messaggio non riuscito.");
      return false;
    }
  }

  function choosePlacement(next: Placement) {
    setSelection({ scope, placement: next, mineDiscount: undefined });
    setInspected({ scope, id: self.id });
  }

  const sectorOptions = choices.filter((move) => matchesSectorPlacement(move, placement))
    .filter((move) => move.kind === "exploreDeck" || Boolean(move.staff) === staff);
  const buildOptions = choices.filter((move) => move.kind === "build" && placement?.kind === "build"
    && move.building === placement.building && Boolean(move.staff) === staff && !move.rearrange
    && Boolean(move.waiveBonus) === waiveEngineeringBonus && move.mineDiscount === mineDiscount).filter((move) => move.kind === "build");
  const transfers = choices.filter((move) => move.kind === "transferDrone");
  const targets = new Set(droneSource ? transfers.filter((move) => move.from === droneSource).map((move) => move.to) : transfers.map((move) => move.from));
  const storeOptions = choices.filter((move) => move.kind === "store");
  const warehouseCapacity = self.buildings.reduce((total, tile) => {
    const effect = BUILDINGS[tile.id].effect;
    return total + (tile.drones > 0 && effect.kind === "warehouse" ? effect.types : 0);
  }, 0);

  function clickDrone(location: DroneLocation) {
    if (droneSource === location) setDrone(undefined);
    else if (droneSource) {
      const choice = transfers.find(({ from, to }) => from === droneSource && to === location);
      if (choice) void sendMove(choice);
    } else if (targets.has(location)) setDrone({ scope, from: location });
  }

  const play = (move: GameMove) => { void sendMove(move); };

  return <div className="game-shell" data-final-round={finalRound}>
    <header className="topbar"><div className="topbar-inner">
      <Brand />
      <div className="topbar-actions">
        <RoundBadge round={game.round} final={finalRound} />
        <MatchProgress game={game} />
        <ShareCode code={room.roomId} />
        <button type="button" className="icon-button" onClick={onRules} title="Regole" aria-label="Regole"><CircleHelp size={20} /></button>
        <button type="button" className="icon-button" onClick={() => finished ? onLeave() : setLeavePrompt(true)} title="Schermata iniziale" aria-label="Torna alla schermata iniziale"><Home size={19} /></button>
      </div>
    </div></header>

    <main className="arena">
      {!connected && <div className="arena-notice" role="status"><WifiOff size={17} aria-hidden="true" /> Connessione interrotta. Riconnessione in corso.</div>}
      {error && <div className="arena-notice error-note" role="alert"><AlertCircle size={17} aria-hidden="true" /> {error}</div>}
      <FinalRoundNotice game={game} />

      <aside className="arena-left stack">
        <Fleet game={game} selfId={self.id} myPrestige={myPrestige} selected={boardPlayer.id} motions={motions} onSelect={(id) => setInspected({ scope, id })} />
        <Supplies game={game} />
      </aside>

      <div className="arena-center stack">
        {finished && <Results game={game} />}
        <Board player={boardPlayer} self={boardPlayer.id === self.id}
          prestige={!finished && boardPlayer.id === self.id ? myPrestige : boardPlayer.prestige}
          sectorSlots={new Set(boardPlayer.id === self.id ? sectorOptions.map(({ slot }) => slot) : [])}
          buildingSlots={new Set(boardPlayer.id === self.id ? buildOptions.map(({ slot }) => slot) : [])}
          droneTargets={boardPlayer.id === self.id ? targets : new Set()}
          droneSource={boardPlayer.id === self.id && actionReady ? droneSource : null}
          motions={motions}
          onSector={(slot) => { const move = sectorOptions.find((option) => option.slot === slot); if (move) play(move); }}
          onBuilding={(slot) => { const move = buildOptions.find((option) => option.slot === slot); if (move) play(move); }}
          onDrone={clickDrone} />
        <div className="panel trade-docks">
          <section className="dock-cargo" aria-labelledby="cargo-heading">
            <header className="panel-heading"><div><Satellite size={18} aria-hidden="true" /><h2 id="cargo-heading">Rotte Cargo</h2></div></header>
            <CargoShips ships={game.ships} motions={motions} />
          </section>
          <section className="dock-market" aria-labelledby="market-heading">
            <header className="panel-heading"><div>
              <Store size={17} aria-hidden="true" /><h2 id="market-heading" tabIndex={-1}>Mercato</h2>
              <MarketLegendButton onClick={() => setReference("market")} />
            </div></header>
            <div className="market-layout">
              <Market view={game} />
              <div className="dock-prices"><h3>Prezzi di vendita</h3><MarketPrices compact /></div>
            </div>
          </section>
        </div>
      </div>

      <aside className="arena-right stack">
        {!finished && <TurnConsole game={game} self={self} choices={choices} motions={motions} turn={myTurn} syncing={myTurn && !actionReady}
          placement={placement} canStaff={canStaff} staff={staff} waiveEngineeringBonus={waiveEngineeringBonus} mineDiscount={mineDiscount}
          droneSource={droneSource} onPlacement={choosePlacement}
          onStaff={(enabled) => setStaffing({ scope, enabled })}
          onWaiveEngineeringBonus={(value) => { if (currentSelection) setSelection({ ...currentSelection, waiveBonus: value }); }}
          onMineDiscount={(value) => { if (currentSelection) setSelection({ ...currentSelection, mineDiscount: value }); }}
          onMove={play} onWarehouse={() => setWarehouse(scope)} />}
        <section className="panel catalog-panel" aria-labelledby="catalog-heading">
          <header className="panel-heading"><div><Layers3 size={17} aria-hidden="true" /><h2 id="catalog-heading">Catalogo strutture</h2></div></header>
          <button type="button" className="button secondary catalog-open" aria-haspopup="dialog" onClick={() => setReference("structures")}>
            Apri catalogo <ChevronRight size={17} aria-hidden="true" />
          </button>
        </section>
        <GameActivity game={game} selfId={self.id} chatDisabled={!connected} onChat={sendChat} />
      </aside>
    </main>

    {warehouse === scope && game.phase === "warehouse" && myTurn && <WarehouseModal choices={actionReady ? storeOptions : (turnOptions?.moves ?? []).filter((move) => move.kind === "store")}
      goods={self.goods} capacity={warehouseCapacity} busy={!actionReady} onMove={play} onClose={() => setWarehouse(undefined)} />}
    {reference === "structures" && <StructuresReference stock={game.buildingStock} player={self} balancedGame={game.balancedGame}
      engineerPrivilege={game.activeRole === "engineer" ? game.roleOwnerId === self.id : null} onClose={() => setReference(undefined)} />}
    {reference === "market" && <MarketReference onClose={() => setReference(undefined)} />}
    {leavePrompt && <Modal title="Torna alla schermata iniziale" onClose={() => { if (!suspending) setLeavePrompt(false); }}><div className="modal-body space-y-4">
      <p>Sospendi la partita per ritrovarla tra le tue partite in corso. Se la abbandoni, un bot prende il tuo posto.</p>
      {error && <p className="error-note" role="alert">{error}</p>}
      <button type="button" className="button primary full" disabled={suspending || !connected || pending === actionRevision} onClick={onSuspend}>
        {suspending ? <ProgressButton label="Sospensione" /> : "Sospendi e torna al menu"}
      </button>
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={suspending} onClick={() => setLeavePrompt(false)}>Resta</button>
        <button type="button" className="button danger" disabled={suspending} onClick={onLeave}>Abbandona partita</button></div>
    </div></Modal>}
  </div>;
}

export default function App({ invite }: { invite: string }) {
  const connection = useGameRoom();
  const [rules, setRules] = useState(false);
  const [starting, setStarting] = useState(false);
  const [voting, setVoting] = useState(false);
  const game = connection.view;
  const room = connection.room;

  async function start(): Promise<void> {
    if (!room || starting) return;
    setStarting(true);
    connection.setError("");
    try {
      const reply = await room.request<undefined, RoomReply>("start");
      if (!reply.ok) connection.setError(ERRORS[reply.error]);
    } catch {
      connection.setError("L’avvio della partita non è stato confermato.");
    } finally {
      setStarting(false);
    }
  }

  async function updateLobby(
    message: "voteOpening" | "setOpening" | "setBotProfile",
    choice: string | OpeningSettings | BotProfileSelection,
  ): Promise<void> {
    if (!room || voting) return;
    setVoting(true);
    connection.setError("");
    try {
      const reply = await room.request<string | OpeningSettings | BotProfileSelection, RoomReply>(message, choice);
      if (!reply.ok) connection.setError(ERRORS[reply.error]);
    } catch {
      connection.setError("La modifica alle impostazioni della stanza non è stata confermata.");
    } finally {
      setVoting(false);
    }
  }

  const onRules = () => setRules(true);
  return <>
    {game && game.phase !== "lobby" && room && game.players.some(({ id }) => id === room.sessionId)
      ? <GameScreen key={room.roomId} room={room} game={game} connected={connection.status === "connected"}
        error={connection.error} onError={connection.setError} onRules={onRules} onLeave={connection.leave}
        onSuspend={() => void connection.suspend()} suspending={connection.suspending} />
      : <Lobby invite={invite} status={connection.status} error={connection.error}
        {...(room ? { roomCode: room.roomId } : {})} view={game} selfId={room?.sessionId ?? ""} starting={starting} voting={voting}
        onCreate={(options) => void connection.create(options)}
        onJoin={(name, code) => void connection.join(name, code)}
        onStart={() => void start()} onVote={(id) => void updateLobby("voteOpening", id)} onOpening={(settings) => void updateLobby("setOpening", settings)}
        onBotProfile={(settings) => void updateLobby("setBotProfile", settings)}
        onLeave={connection.leave} onRules={onRules}
        activeGames={connection.activeGames} onResume={(match) => void connection.resume(match)} />}
    {room && !game && <div className="sr-only" role="status"><ProgressButton label="Caricamento della stanza" /></div>}
    {rules && <Rules close={() => setRules(false)} />}
  </>;
}
