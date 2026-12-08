import { Bot, Box, Grid2X2, Layers3, Plus, Rocket } from "lucide-react";
import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { BUILDINGS } from "../../../shared/buildings.js";
import { BOARD_COLUMNS, BOARD_SLOTS, RESOURCE_IDS, RESOURCE_NAMES, type DroneLocation, type GameMotion } from "../../../shared/types.js";
import type { PublicPlayer } from "../gameView.js";
import { BuildingIcon, PlayerMetrics, ResourceChip, ResourceIcon, RESOURCE_VISUALS, tone } from "./GameIcons.js";

const SLOTS = Array.from({ length: BOARD_SLOTS }, (_, slot) => slot);

interface BoardProps {
  player: PublicPlayer;
  self: boolean;
  prestige: number;
  sectorSlots: ReadonlySet<number>;
  buildingSlots: ReadonlySet<number>;
  droneTargets: ReadonlySet<DroneLocation>;
  droneSource: DroneLocation | null;
  motions: readonly GameMotion[];
  onSector: (slot: number) => void;
  onBuilding: (slot: number) => void;
  onDrone: (location: DroneLocation) => void;
}

function gridPosition(slot: number, span = 1): CSSProperties {
  return { gridColumn: `${slot % BOARD_COLUMNS + 1} / span ${span}`, gridRow: Math.floor(slot / BOARD_COLUMNS) + 1 };
}

function DronePips({ count, capacity }: { count: number; capacity: number }) {
  return <span className="drone-pips" aria-label={`${count} Droni su ${capacity}`}>
    {Array.from({ length: capacity }, (_, index) => <i key={index} data-filled={index < count} />)}
  </span>;
}

type DroneTransfer = Extract<GameMotion, { kind: "droneTransferred" }>;
type DroneSignal = { id: number; arrival: boolean };

function DroneFlight({ board, from, to }: { board: RefObject<HTMLElement | null>; from: DroneLocation; to: DroneLocation }) {
  const flight = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const surface = board.current;
    const marker = flight.current;
    const origin = surface?.querySelector(`[data-drone-location="${from}"]`);
    const destination = surface?.querySelector(`[data-drone-location="${to}"]`);
    if (!surface || !marker || !origin || !destination) return;

    const panel = surface.getBoundingClientRect();
    const start = origin.getBoundingClientRect();
    const end = destination.getBoundingClientRect();
    const x = start.left + start.width / 2;
    const y = start.top + start.height / 2;
    const dx = end.left + end.width / 2 - x;
    const dy = end.top + end.height / 2 - y;
    // Piega la traiettoria verso il centro della plancia quando parte dagli slot superiori.
    const arc = Math.min(42, Math.max(17, Math.hypot(dx, dy) * 0.18));
    const direction = y - panel.top < 115 ? 1 : -1;
    marker.style.left = `${x - panel.left - surface.clientLeft}px`;
    marker.style.top = `${y - panel.top - surface.clientTop}px`;
    marker.style.setProperty("--flight-x", `${dx}px`);
    marker.style.setProperty("--flight-y", `${dy}px`);
    marker.style.setProperty("--flight-mid-x", `${dx * 0.52}px`);
    marker.style.setProperty("--flight-mid-y", `${dy * 0.52 + arc * direction}px`);
    marker.dataset.ready = "true";
  }, [board, from, to]);

  return <span ref={flight} className="drone-flight" data-animation="drone-flight" aria-hidden="true"><Bot size={17} /></span>;
}

function SlotSignal({ placement, drone }: { placement: number | undefined; drone: DroneSignal | undefined }) {
  return <>
    {placement !== undefined && <span key={placement} className="tile-impact" data-animation="tile-placement" aria-hidden="true" />}
    {drone && <span key={drone.id} className="drone-signal" data-animation={drone.arrival ? "drone-arrival" : "drone-departure"} aria-hidden="true" />}
  </>;
}

export function Board({ player, self, prestige, sectorSlots, buildingSlots, droneTargets, droneSource, motions, onSector, onBuilding, onDrone }: BoardProps) {
  const board = useRef<HTMLElement>(null);
  const sectors = new Map(player.sectors.map((tile) => [tile.slot, tile]));
  const buildings = new Map(player.buildings.map((tile) => [tile.slot, tile]));
  const extensions = new Set(player.buildings.filter(({ id }) => BUILDINGS[id].slots === 2).map((tile) => tile.slot + 1));
  const used = player.buildings.length + extensions.size;
  const parkingActive = droneTargets.has("parking") || droneSource === "parking";
  const placements = new Map<DroneLocation, number>();
  const signals = new Map<DroneLocation, DroneSignal>();
  const transfers: DroneTransfer[] = [];
  for (const motion of motions) {
    if (motion.playerId !== player.id) continue;
    if (motion.kind === "sectorPlaced") placements.set(`sector:${motion.slot}`, motion.id);
    if (motion.kind === "buildingPlaced") placements.set(`building:${motion.slot}`, motion.id);
    if (motion.kind === "droneTransferred") {
      transfers.push(motion);
      signals.set(motion.from, { id: motion.id, arrival: false });
      signals.set(motion.to, { id: motion.id, arrival: true });
    }
  }

  return <section ref={board} className="panel board-panel" aria-labelledby="board-heading">
    <header className="board-header">
      <div className="flex min-w-0 items-center gap-3">
        <span className="section-icon"><Rocket size={20} aria-hidden="true" /></span>
        <div className="min-w-0"><p className="eyebrow">{self ? "La tua plancia" : "Plancia giocatore"}</p>
          <h2 className="truncate text-2xl font-semibold" id="board-heading">{player.name}</h2>
        </div>
      </div>
      <PlayerMetrics credits={player.credits} prestige={prestige} />
    </header>

    <div className="inventory-strip" aria-label="Risorse disponibili">
      {RESOURCE_IDS.map((resource) => <div className="inventory-item" key={resource}>
        <ResourceChip resource={resource} amount={player.goods[resource]} />
        <span>{RESOURCE_NAMES[resource]}</span>
      </div>)}
    </div>

    <div className="board-section">
      <div className="board-section-title"><h3><Grid2X2 size={16} aria-hidden="true" /> Settori e miniere</h3><span>{player.sectors.length} / {BOARD_SLOTS}</span></div>
      <div className="board-grid" aria-label="Griglia Settori">
        {SLOTS.map((slot) => {
          const tile = sectors.get(slot);
          const location = `sector:${slot}` as const;
          const selected = droneSource === location;
          const actionable = tile ? droneTargets.has(location) || selected : sectorSlots.has(slot);
          const kind = tile ? RESOURCE_VISUALS[tile.kind] : undefined;
          const placed = placements.get(location);
          return <button type="button" className={`board-cell ${tile ? "occupied" : "vacant"}`} key={slot}
            style={{ ...gridPosition(slot), ...(kind ? tone(kind.color) : {}) }} disabled={!actionable}
            data-target={actionable} data-selected={selected} data-active={Boolean(tile?.drones)} data-drone-location={location}
            aria-label={tile ? `${kind!.name}, settore ${slot + 1}, ${tile.drones} Droni` : `Piazza nel settore ${slot + 1}`}
            onClick={() => tile ? onDrone(location) : onSector(slot)}>
            {tile ? <span key={placed ?? "content"} className="board-tile-content" data-placed={placed !== undefined}>
              <ResourceIcon resource={tile.kind} size={19} /><span className="board-tile-label">{kind!.name}</span><DronePips count={tile.drones} capacity={1} />
            </span>
              : actionable ? <Plus size={19} aria-hidden="true" /> : <i className="vacant-mark" />}
            <SlotSignal placement={placed} drone={signals.get(location)} />
          </button>;
        })}
      </div>
    </div>

    <div className="board-section">
      <div className="board-section-title"><h3><Layers3 size={16} aria-hidden="true" /> Strutture</h3>
        <span>{used} / {BOARD_SLOTS}</span>
      </div>
      <div className="board-grid" aria-label="Griglia Strutture">
        {SLOTS.filter((slot) => !extensions.has(slot)).map((slot) => {
          const tile = buildings.get(slot);
          const definition = tile ? BUILDINGS[tile.id] : undefined;
          const location = `building:${slot}` as const;
          const selected = droneSource === location;
          const actionable = tile ? droneTargets.has(location) || selected : buildingSlots.has(slot);
          const placed = placements.get(location);
          return <button type="button" className={`board-cell building-cell ${tile ? "occupied" : "vacant"}`} key={slot}
            style={gridPosition(slot, definition?.slots)} disabled={!actionable} data-target={actionable}
            data-selected={selected} data-active={Boolean(tile?.drones)} data-drone-location={location} title={definition?.description}
            aria-label={tile ? `${definition!.name}, struttura ${slot + 1}, ${tile.drones} Droni` : `Costruisci nello slot ${slot + 1}`}
            onClick={() => tile ? onDrone(location) : onBuilding(slot)}>
            {tile ? <span key={placed ?? "content"} className="board-tile-content" data-placed={placed !== undefined}>
              <BuildingIcon building={tile.id} /><span className="board-tile-label">{definition!.name}</span><DronePips count={tile.drones} capacity={definition!.maxDrones} />
            </span>
              : actionable ? <Plus size={19} aria-hidden="true" /> : <i className="vacant-mark" />}
            <SlotSignal placement={placed} drone={signals.get(location)} />
          </button>;
        })}
      </div>
    </div>

    <button className="parking-row" type="button" onClick={() => onDrone("parking")} disabled={!parkingActive}
      data-target={parkingActive} data-selected={droneSource === "parking"} data-drone-location="parking" aria-label={`Parcheggio, ${player.parkingDrones} Droni`}>
      <span><Box size={17} aria-hidden="true" /> Parcheggio Droni</span>
      <span><Bot size={17} aria-hidden="true" /><strong>{player.parkingDrones}</strong></span>
      <SlotSignal placement={undefined} drone={signals.get("parking")} />
    </button>
    {transfers.map((transfer) => <DroneFlight key={transfer.id} board={board} from={transfer.from} to={transfer.to} />)}
  </section>;
}
