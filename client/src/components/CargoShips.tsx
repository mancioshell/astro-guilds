import { ArrowUpRight, Satellite, Truck } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { RESOURCE_IDS, RESOURCE_NAMES, type GameMotion, type GameMove, type Inventory, type Resource } from "../../../shared/types.js";
import type { PublicShip } from "../gameView.js";
import { ResourceIcon, RESOURCE_VISUALS, tone } from "./GameIcons.js";
import "./cargoSlots.css";

type Shipment = Extract<GameMove, { kind: "loadCargo" | "shipPrivate" }>;
type CargoLoad = Extract<GameMotion, { kind: "cargoLoaded" }>;

interface CargoShipsProps {
  ships: readonly PublicShip[];
  motions: readonly GameMotion[];
  choices?: readonly Shipment[];
  goods?: Inventory;
  onMove?: (move: GameMove) => void;
}

export function CargoShips({ ships, motions, choices, goods, onMove }: CargoShipsProps) {
  const [selected, setSelected] = useState<Resource | null>(null);
  const options = RESOURCE_IDS.filter((resource) => choices?.some((choice) => choice.resource === resource));
  const current = selected && options.includes(selected) ? selected : options[0];
  const privateMove = choices?.find((choice) => choice.kind === "shipPrivate" && choice.resource === current);
  const recentLoads = new Map<number, CargoLoad>();
  for (const motion of motions) {
    if (motion.kind === "cargoLoaded") recentLoads.set(motion.shipId, motion);
  }

  return <div className={choices ? "cargo-action" : "cargo-overview"}>
    {choices && options.length > 0 && <div className="cargo-resources" aria-label="Risorsa da spedire">
      {options.map((resource) => <button key={resource} type="button" aria-pressed={current === resource}
        className="choice-pill" style={tone(RESOURCE_VISUALS[resource].color)} onClick={() => setSelected(resource)}>
        <ResourceIcon resource={resource} size={15} />{RESOURCE_NAMES[resource]} <strong>{goods?.[resource]}</strong>
      </button>)}
    </div>}
    <div className="cargo-list">
      {ships.map((ship) => {
        const resource = ship.resource;
        const isFull = ship.loaded === ship.capacity;
        const loaded = choices?.find((choice) => choice.kind === "loadCargo" && choice.shipId === ship.id && choice.resource === current);
        const quantity = current && goods ? Math.min(goods[current], ship.capacity - ship.loaded) : 0;
        const recent = recentLoads.get(ship.id);
        const priorLoad = recent ? recent.loaded - recent.amount : 0;
        const loadTone = recent ? RESOURCE_VISUALS[recent.resource].color : undefined;
        const content = <><span className="cargo-icon">{resource ? <ResourceIcon resource={resource} /> : <Satellite size={18} aria-hidden="true" />}</span>
          <span className="cargo-details"><strong>Cargo {ship.id + 1}</strong><span>{resource ? RESOURCE_NAMES[resource] : "Stiva libera"}</span></span>
          <span className="cargo-status">{loaded ? `Carica ${quantity}` : `${ship.loaded} / ${ship.capacity}`}</span>
          <span className="cargo-meter" aria-hidden="true">{Array.from({ length: ship.capacity }, (_, index) => <i key={index} className="cargo-berth"
            data-filled={index < ship.loaded} data-incoming={Boolean(loaded && index >= ship.loaded && index < ship.loaded + quantity)}>
            {recent && index >= priorLoad && index < recent.loaded && <span key={recent.id} className="cargo-segment-load"
              style={{ "--load-delay": `${(index - priorLoad) * 28}ms` } as CSSProperties} />}
          </i>)}</span>
          {recent && <span key={recent.id} className="cargo-load-feedback" data-animation="cargo-load" aria-hidden="true">
            <ResourceIcon resource={recent.resource} size={13} /><strong>+{recent.amount}</strong>
          </span>}</>;
        const style = { ...tone(resource ? RESOURCE_VISUALS[resource].color : "#8bf5d4"), "--load-tone": loadTone } as CSSProperties;
        return choices ? <button type="button" className="cargo-card" disabled={!loaded || !onMove} key={ship.id} style={style}
          data-full={isFull} onClick={() => loaded && onMove?.(loaded)} aria-label={loaded ? `Carica ${quantity} ${RESOURCE_NAMES[loaded.resource]} sul Cargo ${ship.id + 1}` : undefined}>{content}</button>
          : <div className="cargo-card" key={ship.id} style={style} data-full={isFull}>{content}</div>;
      })}
    </div>
    {privateMove && <button className="button secondary full" type="button" onClick={() => onMove?.(privateMove)} disabled={!onMove}>
      <Truck size={16} aria-hidden="true" /> Spedizione privata <ArrowUpRight size={16} aria-hidden="true" />
    </button>}
  </div>;
}
