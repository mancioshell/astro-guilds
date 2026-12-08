import { Building2, Coins, Cpu, RotateCcw, Trophy } from "lucide-react";
import { useState } from "react";
import { BUILDING_IDS, BUILDINGS, activeMineCount, buildingPrice, type BuildingId } from "../../../shared/buildings.js";
import type { GameMove } from "../../../shared/types.js";
import type { PublicPlayer } from "../gameView.js";
import { BuildingIcon } from "./GameIcons.js";

type Construction = Extract<GameMove, { kind: "build" }>;

interface BuildingShopProps {
  player: PublicPlayer;
  stock: Partial<Record<BuildingId, number>>;
  choices: readonly Construction[];
  selected: BuildingId | null;
  staffed: boolean;
  privilege: boolean;
  balancedGame: boolean;
  waiveBonus: boolean;
  mineDiscount: number | undefined;
  onSelect: (id: BuildingId) => void;
  onStaff: (value: boolean) => void;
}

export function BuildingShop({ player, stock, choices, selected, staffed, privilege, balancedGame, waiveBonus, mineDiscount, onSelect, onStaff }: BuildingShopProps) {
  const [catalog, setCatalog] = useState(false);
  const legal = new Set(choices.map(({ building }) => building));
  const mines = activeMineCount(player);
  const canStaff = selected !== null && choices.some((move) => move.building === selected && move.staff);
  const visible = catalog ? BUILDING_IDS : BUILDING_IDS.filter((id) => legal.has(id));

  return <div className="space-y-3">
    <div className="switcher" aria-label="Filtro strutture">
      <button type="button" aria-pressed={!catalog} onClick={() => setCatalog(false)}>Costruibili <span>{legal.size}</span></button>
      <button type="button" aria-pressed={catalog} onClick={() => setCatalog(true)}>Catalogo</button>
    </div>
    {visible.length === 0 && <p className="empty-note"><Building2 size={18} aria-hidden="true" /> Nessuna costruzione disponibile per questa plancia.</p>}
    <div className="shop-list" aria-label="Strutture disponibili">
      {visible.map((id) => {
        const definition = BUILDINGS[id];
        const copies = stock[id] ?? 0;
        const cost = buildingPrice(id, id === selected ? mineDiscount ?? mines : mines, privilege && !(id === selected && waiveBonus), balancedGame);
        const owned = player.buildings.some((tile) => tile.id === id);
        return <button key={id} type="button" className="shop-card" disabled={!legal.has(id)} aria-pressed={selected === id} onClick={() => onSelect(id)}>
          <span className="shop-card-head"><span><BuildingIcon building={id} />{definition.name}</span>
            <span className="shop-price" aria-label={`${cost} Crediti`}><Coins size={14} aria-hidden="true" />{cost}</span></span>
          <small>{definition.description}</small>
          <span className="shop-meta"><span><Trophy size={12} aria-hidden="true" />{definition.prestige} VP</span>
            <span>{definition.slots} slot</span><span>{owned ? "Già costruita" : copies > 0 ? `${copies} in riserva` : "Esaurita"}</span></span>
        </button>;
      })}
    </div>
    {selected && <div className="inline-tip"><RotateCcw size={15} aria-hidden="true" />
      {choices.some((move) => move.building === selected && !move.rearrange)
        ? "Scegli uno slot evidenziato nella griglia Strutture."
        : "Ridisponi le Strutture per liberare due slot adiacenti."}
    </div>}
    {canStaff && <label className="choice-toggle"><input type="checkbox" checked={staffed} onChange={(event) => onStaff(event.currentTarget.checked)} />
      <Cpu size={15} aria-hidden="true" /><span>Assegna subito un Drone</span></label>}
  </div>;
}
