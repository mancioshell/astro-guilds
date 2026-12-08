import { ArrowDown, ArrowRight, Bot, Check, ChevronRight, Coins, Compass, Factory, Hand, Layers3, PackageCheck, Store, Target, Warehouse } from "lucide-react";
import { useState } from "react";
import { BUILDINGS, PAYOUT_BONUSES, activeMineCount, payoutAmount, payoutBonuses, researchCredits, type BuildingId } from "../../../shared/buildings.js";
import { MARKET_CAPACITY, MARKET_VALUES, RESOURCE_IDS, RESOURCE_NAMES, ROLE_NAMES, type DroneLocation, type GameMotion, type GameMove, type PayoutBonusId, type PayoutWaiver } from "../../../shared/types.js";
import { PHASE_NAMES, isSimultaneousPhase, type GameView, type PublicPlayer } from "../gameView.js";
import { BuildingShop } from "./BuildingShop.js";
import { CargoShips } from "./CargoShips.js";
import { ResourceIcon, ROLE_VISUALS } from "./GameIcons.js";
import { roundLength } from "./GameSidebars.js";
import { RearrangeModal } from "./RearrangeModal.js";
import { RoleConfirmation, RoleSelector } from "./RoleSelector.js";

export type ExploreChoice = { kind: "exploreOffer"; index: number } | { kind: "exploreMine" } | { kind: "exploreDeck" };
export type Placement = ExploreChoice | { kind: "build"; building: BuildingId };

export function matchesSectorPlacement(move: GameMove, placement: Placement | null): move is Extract<GameMove, { kind: ExploreChoice["kind"] }> {
  if (move.kind === "exploreOffer") return placement?.kind === move.kind && placement.index === move.index;
  return (move.kind === "exploreMine" || move.kind === "exploreDeck") && placement?.kind === move.kind;
}

interface TurnConsoleProps {
  game: GameView;
  self: PublicPlayer;
  choices: readonly GameMove[];
  motions: readonly GameMotion[];
  turn: boolean;
  syncing: boolean;
  placement: Placement | null;
  staff: boolean;
  waiveEngineeringBonus: boolean;
  mineDiscount: number | undefined;
  droneSource: DroneLocation | null;
  onPlacement: (selection: Placement) => void;
  onStaff: (value: boolean) => void;
  onWaiveEngineeringBonus: (value: boolean) => void;
  onMineDiscount: (value: number | undefined) => void;
  requestingOrder: boolean;
  onRequestOrder: () => void;
  onMove: (move: GameMove) => void;
  onWarehouse: () => void;
}

export function Market({ view }: { view: GameView }) {
  return <div className="market-slots" role="group" aria-label="Slot del Mercato Galattico">
    {Array.from({ length: MARKET_CAPACITY }, (_, index) => {
      const resource = view.market[index];
      return <span key={index} className="market-slot" data-occupied={Boolean(resource)} title={resource ? RESOURCE_NAMES[resource] : "Slot libero"}>
        {resource ? <ResourceIcon resource={resource} /> : <i className="vacant-mark" />}
        <span className="sr-only">{resource ? RESOURCE_NAMES[resource] : "Slot libero"}</span>
      </span>;
    })}
  </div>;
}

export function TurnConsole({ game, self, choices, motions, turn, syncing, placement, staff, waiveEngineeringBonus, mineDiscount,
  droneSource, onPlacement, onStaff, onWaiveEngineeringBonus, onMineDiscount, requestingOrder, onRequestOrder, onMove, onWarehouse }: TurnConsoleProps) {
  const [draft, setDraft] = useState<{ scope: string; moves: Extract<GameMove, { kind: "build" }>[] }>();
  const [waived, setWaived] = useState<{ revision: number; bonuses: PayoutBonusId[] }>();
  const scope = `${game.round}/${game.rolePicks}/${game.activePlayerId}`;
  const simultaneous = isSimultaneousPhase(game);
  const parallelAction = game.phase === "warehouse" ? "Organizza il magazzino" : "Assegna i tuoi Droni";
  const recruitment = choices.filter((move) => move.kind === "recruitPrivilege" && Boolean(move.sequential) === game.recruitmentOrderRequested);
  const takeExtra = recruitment.find((move) => move.kind === "recruitPrivilege" && move.take);
  const skipExtra = recruitment.find((move) => move.kind === "recruitPrivilege" && !move.take);
  const actor = game.players.find(({ id }) => id === game.activePlayerId);
  const has = (kind: GameMove["kind"]) => choices.some((choice) => choice.kind === kind);
  const roleChoices = new Set(choices.filter((choice) => choice.kind === "chooseRole").map(({ role }) => role));
  const pendingRole = turn ? game.roles.find(({ id }) => id === game.pendingRole) : undefined;
  const canWaiveRoleBonus = choices.some((move) => move.kind === "confirmRole" && move.waiveBonus);
  const canStaffSector = choices.some((move) => matchesSectorPlacement(move, placement) && move.kind !== "exploreDeck" && move.staff);
  const constructionChoices = choices.filter((move) => move.kind === "build");
  const selectedConstruction = constructionChoices.filter((move) => placement?.kind === "build" && move.building === placement.building);
  const canWaiveEngineeringBonus = selectedConstruction.some((move) => move.waiveBonus && move.mineDiscount === mineDiscount);
  const mineOptions = [...new Set(selectedConstruction.filter((move) => Boolean(move.waiveBonus) === waiveEngineeringBonus)
    .map((move) => move.mineDiscount))];
  const maxMineDiscount = placement?.kind === "build"
    ? Math.min(activeMineCount(self), BUILDINGS[placement.building].mineLevel) : 0;
  const construction = selectedConstruction.filter((move) => Boolean(move.staff) === staff
    && Boolean(move.waiveBonus) === waiveEngineeringBonus && mineDiscount === move.mineDiscount);
  const rearrangements = construction.filter((move) => move.rearrange);
  const canBuildDirectly = construction.some((move) => !move.rearrange);
  const sales = choices.filter((choice) => choice.kind === "sell");
  const shipments = choices.filter((choice) => choice.kind === "loadCargo" || choice.kind === "shipPrivate");
  const roleOwner = game.roleOwnerId === self.id;
  const bonuses = game.phase === "ship" && shipments.length > 0
    ? payoutBonuses(self, "ship", roleOwner && game.shippingPrivilegeAvailable)
    : game.phase === "trade" && sales.length > 0 ? payoutBonuses(self, "trade", roleOwner) : [];
  const rejected = waived?.revision === game.revision ? waived.bonuses.filter((id) => bonuses.includes(id)) : [];
  const matchesPayout = ({ waiveBonus, waiveBonuses }: PayoutWaiver) => !waiveBonus
    && (waiveBonuses?.length ?? 0) === rejected.length && rejected.every((id) => waiveBonuses?.includes(id));
  const payoutControls = bonuses.length > 0 && <fieldset className="space-y-2">
    <legend>{game.phase === "ship" ? "Bonus del carico" : "Bonus della vendita"}</legend>
    {bonuses.map((id) => {
      const { name, amount } = PAYOUT_BONUSES[id];
      return <label className="choice-toggle" key={id}>
        <input type="checkbox" checked={rejected.includes(id)} onChange={(event) => setWaived({
          revision: game.revision,
          bonuses: event.currentTarget.checked ? [...rejected, id] : rejected.filter((bonus) => bonus !== id),
        })} />
        <span>Rinuncia al bonus · {name} (+{amount} {game.phase === "ship" ? "VP" : amount === 1 ? "Credito" : "Crediti"})</span>
      </label>;
    })}
  </fieldset>;
  const tradeBonus = payoutAmount(bonuses, { waiveBonuses: rejected });
  const role = game.activeRole || undefined;
  const Icon = role ? ROLE_VISUALS[role].icon : Target;
  const label = syncing ? "Aggiornamento in corso"
    : simultaneous ? turn ? parallelAction : "In attesa delle altre gilde"
    : turn ? "Tocca a te" : actor?.name ? `Turno di ${actor.name}` : "Partita conclusa";

  return <section className="panel turn-panel" aria-labelledby="turn-heading">
    <header className="turn-heading"><span className="section-icon"><Icon size={20} aria-hidden="true" /></span>
      <div><p className={`turn-label ${turn ? "live" : ""}`} aria-live="polite"><span className="status-dot" />{label}</p>
        <h2 id="turn-heading">{PHASE_NAMES[game.phase]}</h2>
      </div>
    </header>
    {(game.phase === "roleSelection" || !turn) && <div className="turn-context">
      {game.phase === "roleSelection" ? <span>Ruoli scelti <strong>{game.rolePicks}/{roundLength(game.capacity)}</strong></span>
        : <span>{role ? ROLE_NAMES[role] : PHASE_NAMES[game.phase]}</span>}
      {!turn && game.pendingRole && <span>In attesa di conferma</span>}
      {!turn && actor?.isBot && <Bot size={16} aria-label="Bot" />}
    </div>}

    {game.phase === "roleSelection" && !pendingRole && game.offer.length > 0 && <div className="sector-preview">
      <h3>Prossimi Settori</h3>
      <ul>{game.offer.map((resource, index) => <li key={index}><ResourceIcon resource={resource} size={15} />{RESOURCE_NAMES[resource]}</li>)}</ul>
    </div>}

    {game.phase === "roleSelection" && (pendingRole
      ? <RoleConfirmation role={pendingRole} ready={has("confirmRole")}
        onWaive={canWaiveRoleBonus ? () => onMove({ kind: "confirmRole", waiveBonus: true }) : undefined}
        onConfirm={() => onMove({ kind: "confirmRole" })} onCancel={() => onMove({ kind: "cancelRole" })} />
      : <RoleSelector roles={game.roles} players={game.players} available={roleChoices} onMove={onMove} />)}

    {turn && game.phase === "explore" && <div className="phase-content">
      <p className="phase-instruction">Scegli una tessera, poi uno slot libero nella griglia Settori.</p>
      <div className="choice-list">
        {game.offer.map((resource, index) => <button key={index} className="list-choice" type="button"
          disabled={!choices.some((choice) => choice.kind === "exploreOffer" && choice.index === index)}
          aria-pressed={placement?.kind === "exploreOffer" && placement.index === index} onClick={() => onPlacement({ kind: "exploreOffer", index })}>
          <ResourceIcon resource={resource} /><span>{RESOURCE_NAMES[resource]}</span><ChevronRight size={17} aria-hidden="true" />
        </button>)}
        {has("exploreMine") && <button className="list-choice" type="button" aria-pressed={placement?.kind === "exploreMine"} onClick={() => onPlacement({ kind: "exploreMine" })}>
          <ResourceIcon resource="mine" /><span>Miniera</span><small>{game.minesRemaining} rimaste</small>
        </button>}
        {has("exploreDeck") && <button className="list-choice" type="button" aria-pressed={placement?.kind === "exploreDeck"} onClick={() => onPlacement({ kind: "exploreDeck" })}>
          <Layers3 size={17} aria-hidden="true" /><span>Settore coperto extra</span><small>{game.sectorDeckSize + game.discardedSectorCount} tessere tra mazzo e scarti</small>
        </button>}
      </div>
      {canStaffSector && <label className="choice-toggle">
        <input type="checkbox" checked={staff} onChange={(event) => onStaff(event.currentTarget.checked)} />
        <Bot size={15} aria-hidden="true" /><span>Assegna subito un Drone {game.droneReserve > 0 ? "dalla riserva" : "dalla Nave Coloniale"}</span>
      </label>}
      {placement && <a className="inline-tip" href="#board-heading"><ArrowDown size={16} aria-hidden="true" /> Vai alla plancia</a>}
      {choices.length === 1 && has("pass") && <p className="empty-note">Nessuna tessera piazzabile.</p>}
    </div>}

    {turn && game.phase === "build" && <div className="phase-content">
      <p className="phase-instruction">Scegli una Struttura, poi lo slot in cui costruirla.</p>
      <BuildingShop player={self} stock={game.buildingStock} choices={constructionChoices} balancedGame={game.balancedGame}
        selected={placement?.kind === "build" ? placement.building : null} staffed={staff} privilege={game.roleOwnerId === self.id}
        waiveBonus={waiveEngineeringBonus} mineDiscount={mineDiscount}
        onSelect={(building) => onPlacement({ kind: "build", building })} onStaff={onStaff} />
      {mineOptions.length > 1 && <div>
        <label className="field-label" htmlFor="mine-discount">Sconto delle Miniere</label>
        <select id="mine-discount" value={mineDiscount ?? ""} onChange={(event) => {
          const value = event.currentTarget.value;
          onMineDiscount(value === "" ? undefined : Number(value));
        }}>
          {mineOptions.map((option) => {
            const amount = option ?? maxMineDiscount;
            return <option key={option ?? "max"} value={option ?? ""}>
              {amount} {amount === 1 ? "Credito" : "Crediti"}{option === undefined ? " (massimo)" : ""}
            </option>;
          })}
        </select>
      </div>}
      {canWaiveEngineeringBonus && <label className="choice-toggle">
        <input type="checkbox" checked={waiveEngineeringBonus} onChange={(event) => onWaiveEngineeringBonus(event.currentTarget.checked)} />
        <span>Rinuncia allo sconto dell’Ingegnere</span>
      </label>}
      {canBuildDirectly && <a className="inline-tip" href="#board-heading"><ArrowDown size={16} aria-hidden="true" /> Vai alla plancia</a>}
      {rearrangements.length > 0 && <button type="button" className="button secondary full" aria-haspopup="dialog"
        onClick={() => setDraft({ scope, moves: rearrangements })}>
        Ridisponi le Strutture <ArrowRight size={17} aria-hidden="true" />
      </button>}
      {draft?.scope === scope && <RearrangeModal buildings={self.buildings} choices={draft.moves} busy={syncing}
        onMove={onMove} onClose={() => setDraft(undefined)} />}
    </div>}

    {game.phase === "recruit" && (game.recruitmentChoosingOrder || simultaneous || game.recruitmentOrderRequested) && <div className="phase-content">
      {game.recruitmentOrderRequested
        ? <p className="phase-instruction" role="status">Assegnazione in ordine richiesta. Inizia il Reclutatore.</p>
        : <><p className="phase-instruction">L’assegnazione è simultanea. Ogni gilda può chiedere di procedere in ordine fino all’ultima conferma.</p>
          <button type="button" className="button secondary full" disabled={requestingOrder} onClick={onRequestOrder}>Chiedi l’assegnazione in ordine</button></>}
    </div>}

    {turn && game.phase === "recruit" && <div className="phase-content">
      {game.recruitmentChoosingOrder ? <>
        {takeExtra && <>
          <p className="phase-instruction">Come Reclutatore puoi prendere un Drone extra dalla riserva prima di distribuire quelli della Nave Coloniale.</p>
          <button type="button" className="button primary full" disabled={requestingOrder} onClick={() => onMove(takeExtra)}>
            <Bot size={17} aria-hidden="true" /> Prendi il Drone extra
          </button>
        </>}
        {skipExtra && <button type="button" className={takeExtra ? "button secondary full" : "button primary full"} disabled={requestingOrder} onClick={() => onMove(skipExtra)}>
          {takeExtra ? "Rinuncia al Drone extra" : "Distribuisci i Droni"}
        </button>}
      </> : !syncing && <>
        <p className="phase-instruction">{droneSource ? "Scegli una destinazione evidenziata per il Drone." : "Seleziona un Drone sulla plancia o nel parcheggio, poi scegli la destinazione."}</p>
        <a className="inline-tip" href="#board-heading"><Bot size={16} aria-hidden="true" /> {self.parkingDrones} nel parcheggio <ArrowDown size={15} aria-hidden="true" /></a>
        {self.parkingDrones > 0 && !has("finishRecruitment") && <p className="phase-instruction">Assegna i Droni in parcheggio finché ci sono posti liberi.</p>}
        <button type="button" className="button primary full" disabled={!has("finishRecruitment")} onClick={() => onMove({ kind: "finishRecruitment" })}><Check size={17} aria-hidden="true" /> Conferma assegnazioni</button>
      </>}
    </div>}

    {turn && game.phase === "produce" && <div className="phase-content">
      <p className="phase-instruction">Puoi ritirare tutta la produzione disponibile per la tua gilda oppure passare.</p>
      <ul className="flex flex-wrap gap-2" aria-label="Produzione disponibile">
        {RESOURCE_IDS.filter((resource) => game.productionOutput[resource] > 0).map((resource) => (
          <li key={resource} className="inline-tip"><ResourceIcon resource={resource} size={16} />{game.productionOutput[resource]} {RESOURCE_NAMES[resource]}</li>
        ))}
      </ul>
      <button className="button primary full" type="button" disabled={!has("produce")} onClick={() => onMove({ kind: "produce" })}>
        <Factory size={17} aria-hidden="true" /> Produci
      </button>
    </div>}

    {turn && game.phase === "produceBonus" && (game.productionBonus === "laboratory" ? <div className="phase-content">
      <p className="phase-instruction">Hai prodotto {game.productionChoices.length} tipi di risorsa. Il Laboratorio Ricerca ti offre {researchCredits(game.productionChoices.length)} Crediti.</p>
      <button className="button primary full" type="button" disabled={!has("laboratoryBonus")} onClick={() => onMove({ kind: "laboratoryBonus", take: true })}>
        Incassa il bonus del Laboratorio
      </button>
      <button className="button secondary full" type="button" disabled={!has("laboratoryBonus")} onClick={() => onMove({ kind: "laboratoryBonus", take: false })}>
        Rinuncia al bonus del Laboratorio
      </button>
    </div> : <div className="phase-content">
      <p className="phase-instruction">Tutte le gilde hanno prodotto. Puoi prendere un’unità extra fra quelle ancora disponibili nella riserva.</p>
      <div className="choice-list">{choices.filter((choice) => choice.kind === "productionBonus").map((choice) => <button type="button" className="list-choice" key={choice.resource} onClick={() => onMove(choice)}>
        <ResourceIcon resource={choice.resource} /><span>{RESOURCE_NAMES[choice.resource]}</span><small>+1</small>
      </button>)}</div>
    </div>)}

    {turn && game.phase === "trade" && <div className="phase-content">
      <p className="phase-instruction">Vendi un’unità al <a className="market-link" href="#market-heading">Mercato</a>. Il Nodo Scambi attivo consente di vendere un tipo già presente.</p>
      {payoutControls}
      <div className="choice-list">{sales.filter(matchesPayout).map((choice) =>
        <button className="list-choice" type="button" key={choice.resource} onClick={() => onMove(choice)}>
          <ResourceIcon resource={choice.resource} /><span>{RESOURCE_NAMES[choice.resource]}</span>
          <small><Coins size={14} aria-hidden="true" /> +{MARKET_VALUES[choice.resource] + tradeBonus}</small>
        </button>)}</div>
      {choices.length === 1 && has("pass") && <p className="empty-note"><Store size={17} aria-hidden="true" /> Nessuna vendita disponibile.</p>}
    </div>}

    {turn && game.phase === "ship" && <div className="phase-content">
      <p className="phase-instruction">Scegli la risorsa. I Cargo abilitati sono quelli che possono imbarcarne più unità.</p>
      {payoutControls}
      <CargoShips ships={game.ships} motions={motions} goods={self.goods} choices={shipments.filter(matchesPayout)} onMove={onMove} />
    </div>}

    {turn && game.phase === "warehouse" && <div className="phase-content">
      <p className="phase-instruction">Usa la stiva base e tutti i posti disponibili nei Magazzini. {simultaneous && "Ogni gilda può confermare subito. "}I Cargo pieni scaricano dopo l’ultima conferma.</p>
      <button type="button" className="button primary full" disabled={!has("store")} onClick={onWarehouse}><Warehouse size={18} aria-hidden="true" /> Apri magazzino <ArrowRight size={17} aria-hidden="true" /></button>
    </div>}

    {has("pass") && <button className="button secondary full" type="button" onClick={() => onMove({ kind: "pass" })}>
      <Hand size={17} aria-hidden="true" /> {game.phase === "produce" ? "Salta la produzione" : game.phase === "produceBonus" ? "Rinuncia alla risorsa extra" : "Passa"}
    </button>}

    {!turn && game.phase !== "roleSelection" && <div className="empty-note">
      {game.phase === "warehouse" ? <PackageCheck size={18} aria-hidden="true" /> : game.phase === "produce" || game.phase === "produceBonus" ? <Factory size={18} aria-hidden="true" /> : <Compass size={18} aria-hidden="true" />}
      {simultaneous ? (game.phase === "warehouse" ? "Hai confermato il Magazzino. I Cargo pieni scaricheranno dopo l’ultima conferma." : "Hai confermato le assegnazioni. La fase termina dopo l’ultima conferma.")
        : game.recruitmentChoosingOrder ? "In attesa che il Reclutatore distribuisca i Droni."
        : actor?.connected || actor?.isBot ? "La fase prosegue in ordine di turno." : "Il giocatore sta tentando di riconnettersi."}
    </div>}
  </section>;
}
