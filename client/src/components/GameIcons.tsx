import {
  Atom, Bot, ChevronRight, CircleDot, Coins, Compass, Cpu, Factory, FlaskConical, Gem, Hammer, Hexagon,
  Landmark, Orbit, Pickaxe, RotateCw, Satellite, Store, Trophy, Warehouse, Zap, type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { BUILDINGS, type BuildingId } from "../../../shared/buildings.js";
import { RESOURCE_NAMES, type Resource, type RoleId, type SectorKind } from "../../../shared/types.js";

export const RESOURCE_VISUALS: Record<SectorKind, { icon: LucideIcon; color: string; name: string }> = {
  energy: { icon: Zap, color: "#ffd36e", name: RESOURCE_NAMES.energy },
  silicon: { icon: Hexagon, color: "#6edbff", name: RESOURCE_NAMES.silicon },
  helium3: { icon: Atom, color: "#c2aaff", name: RESOURCE_NAMES.helium3 },
  titanium: { icon: CircleDot, color: "#a7d6df", name: RESOURCE_NAMES.titanium },
  crystals: { icon: Gem, color: "#ff9bbd", name: RESOURCE_NAMES.crystals },
  mine: { icon: Pickaxe, color: "#e8bb82", name: "Miniera" },
};

export const ROLE_VISUALS: Record<RoleId, { icon: LucideIcon; color: string; base: string; privilege: string }> = {
  explorer: { icon: Compass, color: "#8bf5d4", base: "Piazza un settore dall’offerta.", privilege: "Puoi scegliere una Miniera." },
  engineer: { icon: Hammer, color: "#ffce87", base: "Costruisci una Struttura.", privilege: "Sconto di 1 Credito." },
  recruiter: { icon: Bot, color: "#8ec9ff", base: "Ricevi e assegna i Droni.", privilege: "Prendi 1 Drone dalla riserva." },
  producer: { icon: Factory, color: "#b3d79a", base: "Produci con Settori e Strutture attivi.", privilege: "Ottieni 1 risorsa prodotta extra." },
  merchant: { icon: Store, color: "#e6aef4", base: "Vendi una risorsa al Mercato.", privilege: "+1 Credito sulla vendita." },
  commander: { icon: Satellite, color: "#9baeff", base: "Spedisci risorse per guadagnare VP.", privilege: "+1 VP al tuo primo carico." },
  "researcher-1": { icon: FlaskConical, color: "#ff9eb9", base: "Il ruolo si risolve subito.", privilege: "Incassi 1 Credito." },
  "researcher-2": { icon: FlaskConical, color: "#ff9eb9", base: "Il ruolo si risolve subito.", privilege: "Incassi 1 Credito." },
};

export function tone(color: string): CSSProperties {
  return { "--tone": color } as CSSProperties;
}

export function ResourceIcon({ resource, size = 17 }: { resource: SectorKind; size?: number }) {
  const { icon: Icon, color } = RESOURCE_VISUALS[resource];
  return <Icon size={size} style={{ color }} aria-hidden="true" />;
}

export function ResourceChip({ resource, amount }: { resource: Resource; amount: number }) {
  const label = `${RESOURCE_NAMES[resource]}: ${amount}`;
  return <span className="resource-chip" role="img" style={tone(RESOURCE_VISUALS[resource].color)} aria-label={label} title={label}>
    <ResourceIcon resource={resource} /><span className="tabular-nums">{amount}</span>
  </span>;
}

export function BuildingIcon({ building, size = 18 }: { building: BuildingId; size?: number }) {
  const { effect } = BUILDINGS[building];
  if (effect.kind === "production") return <ResourceIcon resource={effect.resource} size={size} />;
  const Icon = effect.kind === "warehouse" ? Warehouse
    : effect.kind === "tradeBonus" ? Coins
    : effect.kind === "tradeDuplicates" ? Store
    : effect.kind === "staffNewBuilding" ? Cpu
    : effect.kind === "staffExploration" ? Bot
    : effect.kind === "exploreMines" ? Pickaxe
    : effect.kind === "productionBonus" ? FlaskConical
    : effect.kind === "privateShipping" || effect.kind === "shippingBonus" ? Satellite
    : BUILDINGS[building].tier === 4 ? Landmark
    : Compass;
  return <Icon size={size} aria-hidden="true" />;
}

export function Brand() {
  return <div className="brand"><span className="brand-mark"><Orbit size={23} strokeWidth={1.8} aria-hidden="true" /></span>
    <span>ASTRO<span className="brand-accent">GUILDS</span></span>
  </div>;
}

export function PlayerMetrics({ credits, prestige }: { credits: number; prestige: number }) {
  return <span className="player-metrics">
    <span title="Crediti" aria-label={`${credits} Crediti`}><Coins size={15} aria-hidden="true" />{credits}</span>
    <span title={prestige < 0 ? "Prestigio riservato" : "Punti Prestigio"} aria-label={prestige < 0 ? "Prestigio riservato" : `${prestige} Punti Prestigio`}>
      <Trophy size={15} aria-hidden="true" />{prestige < 0 ? "—" : prestige}
    </span>
  </span>;
}

export function ProgressButton({ label = "Attendi" }: { label?: string }) {
  return <span className="progress-label"><RotateCw size={15} className="motion-safe:animate-spin" aria-hidden="true" />{label}</span>;
}

export function ArrowIcon() {
  return <ChevronRight size={17} aria-hidden="true" />;
}
