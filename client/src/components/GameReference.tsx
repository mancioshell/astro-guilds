import { CircleHelp, Coins, Trophy } from "lucide-react";
import { useState } from "react";
import {
  BUILDING_IDS, BUILDINGS, activeMineCount, availableBuildingSlots, baseBuildingPrice, buildingPrice, getOccupiedBuildingSlots, type BuildingId,
} from "../../../shared/buildings.js";
import { BOARD_SLOTS, MARKET_CAPACITY, MARKET_VALUES, RESOURCE_IDS, RESOURCE_NAMES, type PlayerBoard } from "../../../shared/types.js";
import { BuildingIcon, ResourceIcon } from "./GameIcons.js";
import { Modal } from "./Modal.js";

interface StructuresReferenceProps {
  stock: Record<BuildingId, number>;
  player: PlayerBoard;
  engineerPrivilege: boolean | null;
  balancedGame: boolean;
  onClose: () => void;
}

const catalogSections = [
  ["buildable", "Costruibili"],
  ["all", "Catalogo completo"],
  ["large", "Strutture Grandi"],
] as const;

export function StructuresReference({ stock, player, engineerPrivilege, balancedGame, onClose }: StructuresReferenceProps) {
  const [section, setSection] = useState<(typeof catalogSections)[number][0]>("buildable");
  const [simulatePrivilege, setSimulatePrivilege] = useState(true);
  const privilege = engineerPrivilege ?? simulatePrivilege;
  const mines = activeMineCount(player);
  const occupied = getOccupiedBuildingSlots(player);
  const hasSpace = { 1: availableBuildingSlots(occupied, 1).length > 0, 2: occupied.size <= BOARD_SLOTS - 2 };
  const owned = new Set(player.buildings.map(({ id }) => id));
  const entries = BUILDING_IDS.map((id) => ({
    id, definition: BUILDINGS[id], copies: stock[id], price: buildingPrice(id, mines, privilege, balancedGame),
  }));
  const buildable = entries.filter(({ id, definition, copies, price }) => copies > 0 && !owned.has(id) && hasSpace[definition.slots] && price <= player.credits);
  const sections = { buildable, all: entries, large: entries.filter(({ definition }) => definition.slots === 2) };

  return <Modal title="Catalogo strutture" onClose={onClose}>
    <div className="modal-body reference-body">
      <div className="switcher" aria-label="Sezione del catalogo">
        {catalogSections.map(([value, name]) => <button key={value} type="button" aria-pressed={section === value}
          onClick={() => setSection(value)}>{name} <span>{sections[value].length}</span></button>)}
      </div>
      {section === "buildable" && <>
        <p className="phase-instruction">Prezzi per la tua gilda con {player.credits} Crediti e {mines} {mines === 1 ? "Miniera attiva" : "Miniere attive"}. Puoi costruire al tuo turno durante la fase Ingegnere.</p>
        {engineerPrivilege === null && <label className="catalog-privilege">
          <input type="checkbox" checked={simulatePrivilege} onChange={(event) => setSimulatePrivilege(event.target.checked)} />
          Simula il privilegio Ingegnere (−1 Credito)
        </label>}
        {buildable.length === 0 && <p className="empty-note">Nessuna Struttura costruibile con le condizioni attuali.</p>}
      </>}
      {section === "all" && <p className="phase-instruction">Prezzi base e copie rimaste nella riserva condivisa. La scheda Costruibili mostra il prezzo per la tua gilda.</p>}
      {section === "large" && <p className="phase-instruction">Ogni Struttura Grande assegna i suoi VP base e il bonus di fine partita se ha un Drone assegnato.</p>}
      <ul className="reference-building-list" aria-label={catalogSections.find(([value]) => value === section)?.[1]}>
        {sections[section].map(({ id, definition, copies, price }) => {
          const cost = section === "buildable" ? price : baseBuildingPrice(id, balancedGame);
          return <li className="reference-building" key={id}>
            <div className="reference-building-heading">
              <BuildingIcon building={id} size={19} /><h3>{definition.name}</h3>
              <span className="status-chip">{copies > 0 ? `${copies} in riserva` : "Esaurita"}</span>
            </div>
            <div className="reference-building-facts">
              <span><Trophy size={14} aria-hidden="true" />{definition.prestige} VP base</span>
              <span><Coins size={14} aria-hidden="true" />{cost} {cost === 1 ? "Credito" : "Crediti"}</span>
              <span>{definition.slots} slot</span>
            </div>
            <p>{definition.description}</p>
          </li>;
        })}
      </ul>
    </div>
  </Modal>;
}

export function MarketPrices({ compact = false }: { compact?: boolean }) {
  return <dl className={compact ? "market-prices compact-market-prices" : "market-prices"} aria-label="Prezzi base per unità">
    {RESOURCE_IDS.map((resource) => {
      const price = MARKET_VALUES[resource];
      return <div key={resource}>
        <dt><ResourceIcon resource={resource} size={compact ? 14 : 18} /> {RESOURCE_NAMES[resource]}</dt>
        <dd>{price} {price === 1 ? "Credito" : "Crediti"}</dd>
      </div>;
    })}
  </dl>;
}

export function MarketLegendButton({ onClick }: { onClick: () => void }) {
  return <button className="icon-button market-legend-button" type="button" onClick={onClick}
    aria-label="Regole e prezzi del Mercato" title="Regole e prezzi del Mercato" aria-haspopup="dialog">
    <CircleHelp size={17} aria-hidden="true" />
  </button>;
}

export function MarketReference({ onClose }: { onClose: () => void }) {
  const merchantBonuses = [BUILDINGS.tradeModule, BUILDINGS.galacticExchange];
  return <Modal title="Legenda del mercato" onClose={onClose}>
    <div className="modal-body reference-body">
      <MarketPrices />
      <section className="market-reference-rules">
        <h3>Bonus alla vendita</h3>
        <ul>
          <li>Privilegio del Mercante <strong>+1 Credito</strong></li>
          {merchantBonuses.map(({ name, effect }) => <li key={name}>{name} con Drone <strong>+{effect.credits} {effect.credits === 1 ? "Credito" : "Crediti"}</strong></li>)}
        </ul>
        <p>Durante la fase Mercante puoi vendere un’unità, anche di Energia a prezzo base zero. Il Nodo Scambi attivo consente di vendere un tipo già presente. Appena tutti i {MARKET_CAPACITY} slot sono occupati, il Mercato si svuota e la fase termina. Se resta spazio, le merci rimangono per la fase successiva.</p>
      </section>
    </div>
  </Modal>;
}
