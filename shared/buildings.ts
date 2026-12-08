import { BOARD_COLUMNS, BOARD_SLOTS, type BuildingTile, type PayoutBonusId, type PayoutWaiver, type PlayerBoard, type PlayerCount, type Resource } from "./types.js";

export type BuildingEffect =
  | { kind: "production"; resource: Exclude<Resource, "energy"> }
  | { kind: "tradeBonus"; credits: number }
  | { kind: "tradeDuplicates" }
  | { kind: "staffNewBuilding" }
  | { kind: "staffExploration" }
  | { kind: "warehouse"; types: number }
  | { kind: "explorerIncome" }
  | { kind: "advancedExploration" }
  | { kind: "exploreMines" }
  | { kind: "productionBonus" }
  | { kind: "shippingBonus" }
  | { kind: "privateShipping" }
  | { kind: "scoreDrones" }
  | { kind: "scoreProduction" }
  | { kind: "scoreMonument" }
  | { kind: "scoreShipping" }
  | { kind: "scoreSectors" };

export interface BuildingDefinition {
  readonly name: string;
  readonly description: string;
  readonly tier: 1 | 2 | 3 | 4;
  readonly cost: number;
  readonly mineLevel: 1 | 2 | 3 | 4;
  readonly maxDrones: 1 | 2 | 3;
  readonly prestige: number;
  readonly slots: 1 | 2;
  readonly effect: BuildingEffect;
}

export const BUILDINGS = {
  smallSiliconRefinery: {
    name: "Raffineria Silicio Piccola", tier: 1, cost: 1, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Lavora il Silicio di un settore attivo durante la produzione.", effect: { kind: "production", resource: "silicon" },
  },
  smallHeliumExtractor: {
    name: "Estrattore Elio-3 Piccolo", tier: 1, cost: 2, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Lavora l’Elio-3 di un settore attivo durante la produzione.", effect: { kind: "production", resource: "helium3" },
  },
  tradeModule: {
    name: "Modulo Commerciale", tier: 1, cost: 1, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Incassi un Credito extra ogni volta che vendi al Mercato.", effect: { kind: "tradeBonus", credits: 1 },
  },
  smallWarehouse: {
    name: "Magazzino Piccolo", tier: 1, cost: 3, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Dopo le spedizioni conservi tutte le unità di un tipo di risorsa a scelta.", effect: { kind: "warehouse", types: 1 },
  },
  // Conservato per leggere e calcolare gli effetti delle strutture già costruite nei salvataggi.
  developmentModule: {
    name: "Modulo Sviluppo", tier: 1, cost: 2, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Incassi un Credito extra quando scegli l’Esploratore.", effect: { kind: "explorerIncome" },
  },
  geologicalStation: {
    name: "Stazione Geologica", tier: 1, cost: 2, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Durante l’Esplorazione puoi prendere una Miniera con la scelta normale anche quando un’altra gilda ha scelto il ruolo.", effect: { kind: "exploreMines" },
  },
  largeSiliconRefinery: {
    name: "Raffineria Silicio Grande", tier: 2, cost: 3, mineLevel: 2, maxDrones: 3, prestige: 2, slots: 1,
    description: "Ogni Drone lavora il Silicio di un settore attivo, fino a tre settori.", effect: { kind: "production", resource: "silicon" },
  },
  largeHeliumExtractor: {
    name: "Estrattore Elio-3 Grande", tier: 2, cost: 4, mineLevel: 2, maxDrones: 3, prestige: 2, slots: 1,
    description: "Ogni Drone lavora l’Elio-3 di un settore attivo, fino a tre settori.", effect: { kind: "production", resource: "helium3" },
  },
  titaniumFoundry: {
    name: "Fonderia Titanio", tier: 2, cost: 5, mineLevel: 3, maxDrones: 3, prestige: 3, slots: 1,
    description: "Ogni Drone lavora il Titanio di un settore attivo, fino a tre settori.", effect: { kind: "production", resource: "titanium" },
  },
  crystalSynthesizer: {
    name: "Sintetizzatore Cristalli", tier: 2, cost: 6, mineLevel: 3, maxDrones: 2, prestige: 3, slots: 1,
    description: "Ogni Drone lavora i Cristalli di un settore attivo, fino a due settori.", effect: { kind: "production", resource: "crystals" },
  },
  tradeNode: {
    name: "Nodo Scambi", tier: 2, cost: 5, mineLevel: 2, maxDrones: 1, prestige: 2, slots: 1,
    description: "Puoi vendere una risorsa di un tipo già presente al Mercato, se c’è uno slot libero.", effect: { kind: "tradeDuplicates" },
  },
  scoutingOutpost: {
    name: "Avamposto di Ricognizione", tier: 2, cost: 4, mineLevel: 2, maxDrones: 1, prestige: 2, slots: 1,
    description: "Durante l’Esplorazione puoi assegnare subito un Drone al Settore scoperto o alla Miniera che piazzi. Usa prima la riserva, poi la Nave Coloniale.", effect: { kind: "staffExploration" },
  },
  galacticExchange: {
    name: "Borsa Galattica", tier: 3, cost: 5, mineLevel: 2, maxDrones: 1, prestige: 2, slots: 1,
    description: "Incassi due Crediti extra a ogni vendita.", effect: { kind: "tradeBonus", credits: 2 },
  },
  shipyard: {
    name: "Cantiere Navale", tier: 3, cost: 2, mineLevel: 1, maxDrones: 1, prestige: 1, slots: 1,
    description: "Puoi aggiungere un Settore coperto prima della scelta normale.", effect: { kind: "advancedExploration" },
  },
  largeWarehouse: {
    name: "Magazzino Grande", tier: 3, cost: 6, mineLevel: 2, maxDrones: 1, prestige: 2, slots: 1,
    description: "Dopo le spedizioni conservi tutte le unità di due tipi di risorsa a scelta.", effect: { kind: "warehouse", types: 2 },
  },
  researchLab: {
    name: "Laboratorio Ricerca", tier: 3, cost: 7, mineLevel: 3, maxDrones: 1, prestige: 3, slots: 1,
    description: "Quando produci 2, 3, 4 o 5 tipi di risorsa, incassi rispettivamente 1, 2, 3 o 5 Crediti.", effect: { kind: "productionBonus" },
  },
  logisticsCenter: {
    name: "Centro Logistico", tier: 3, cost: 8, mineLevel: 3, maxDrones: 1, prestige: 3, slots: 1,
    description: "Durante l’Ingegnere puoi dare alla nuova Struttura un Drone dalla riserva o, se vuota, dalla Nave Coloniale.", effect: { kind: "staffNewBuilding" },
  },
  orbitalStation: {
    name: "Stazione Orbitale", tier: 3, cost: 8, mineLevel: 3, maxDrones: 1, prestige: 3, slots: 1,
    description: "Guadagni un Punto Prestigio extra per ogni carico, anche nelle spedizioni private.", effect: { kind: "shippingBonus" },
  },
  spaceport: {
    name: "Base Spazioporto", tier: 3, cost: 9, mineLevel: 3, maxDrones: 1, prestige: 3, slots: 1,
    description: "Una volta per fase Spedizioni, puoi spedire privatamente tutte le unità di un tipo. Ogni unità vale un Punto Prestigio.", effect: { kind: "privateShipping" },
  },
  technologyAcademy: {
    name: "Accademia Tecnologica", tier: 4, cost: 10, mineLevel: 4, maxDrones: 1, prestige: 4, slots: 2,
    description: "A fine partita ottieni un Punto Prestigio ogni tre Droni sulla tua plancia, inclusi quelli in parcheggio.", effect: { kind: "scoreDrones" },
  },
  guildCouncil: {
    name: "Consiglio di Gilda", tier: 4, cost: 10, mineLevel: 4, maxDrones: 1, prestige: 4, slots: 2,
    description: "A fine partita ottieni 2 VP per impianto produttivo grande e 1 VP per impianto produttivo piccolo, anche se vuoto.", effect: { kind: "scoreProduction" },
  },
  galacticMonument: {
    name: "Monumento Galattico", tier: 4, cost: 10, mineLevel: 4, maxDrones: 1, prestige: 4, slots: 2,
    description: "A fine partita ottieni 1 VP per ogni tua Struttura non produttiva, anche se vuota. Il Monumento stesso conta.", effect: { kind: "scoreMonument" },
  },
  mercenaryFortress: {
    name: "Fortezza Mercenaria", tier: 4, cost: 10, mineLevel: 4, maxDrones: 1, prestige: 4, slots: 2,
    description: "A fine partita ottieni un Punto Prestigio ogni quattro Punti Prestigio ottenuti con le spedizioni.", effect: { kind: "scoreShipping" },
  },
  centralCustoms: {
    name: "Dogana Centrale", tier: 4, cost: 10, mineLevel: 4, maxDrones: 1, prestige: 4, slots: 2,
    description: "A fine partita ottieni 4 VP se hai fino a 9 Settori e Miniere, 5 VP con 10 tessere, 6 con 11 e 7 con 12.", effect: { kind: "scoreSectors" },
  },
} as const satisfies Record<string, BuildingDefinition>;

export type BuildingId = keyof typeof BUILDINGS;
export const BUILDING_IDS = (Object.keys(BUILDINGS) as BuildingId[]).filter((id) => id !== "developmentModule");

export const PAYOUT_BONUSES = {
  merchant: { name: "Mercante", amount: 1 },
  tradeModule: { name: BUILDINGS.tradeModule.name, amount: BUILDINGS.tradeModule.effect.credits },
  galacticExchange: { name: BUILDINGS.galacticExchange.name, amount: BUILDINGS.galacticExchange.effect.credits },
  commander: { name: "Comandante", amount: 1 },
  orbitalStation: { name: BUILDINGS.orbitalStation.name, amount: 1 },
} as const satisfies Record<PayoutBonusId, { name: string; amount: number }>;

export function payoutBonuses(player: Pick<PlayerBoard, "buildings">, phase: "trade" | "ship", privilege: boolean): PayoutBonusId[] {
  const bonuses: PayoutBonusId[] = [];
  if (privilege) bonuses.push(phase === "trade" ? "merchant" : "commander");
  const buildings = phase === "trade" ? (["tradeModule", "galacticExchange"] as const) : (["orbitalStation"] as const);
  for (const id of buildings) {
    if (player.buildings.some((tile) => tile.id === id && tile.drones > 0)) bonuses.push(id);
  }
  return bonuses;
}

export function payoutAmount(bonuses: readonly PayoutBonusId[], waiver: PayoutWaiver = {}): number {
  if (waiver.waiveBonus) return 0;
  return bonuses.reduce((amount, id) => amount + (waiver.waiveBonuses?.includes(id) ? 0 : PAYOUT_BONUSES[id].amount), 0);
}

export function getBuildingStock(id: BuildingId, count: PlayerCount): number {
  if (id === "developmentModule") return 0;
  const building = BUILDINGS[id];
  if (count === 2) return building.effect.kind === "production" ? 2 : 1;
  if (building.effect.kind === "production") return building.maxDrones === 1 ? 4 : 3;
  return building.slots === 2 ? 1 : 2;
}

export function baseBuildingPrice(id: BuildingId, balancedGame = false): number {
  if (balancedGame) {
    if (id === "researchLab") return BUILDINGS.logisticsCenter.cost;
    if (id === "logisticsCenter") return BUILDINGS.researchLab.cost;
  }
  return BUILDINGS[id].cost;
}

export function buildingPrice(id: BuildingId, activeMines: number, engineerPrivilege: boolean, balancedGame = false): number {
  const cost = baseBuildingPrice(id, balancedGame);
  const { mineLevel } = BUILDINGS[id];
  return Math.max(0, cost - Math.min(activeMines, mineLevel) - Number(engineerPrivilege));
}

export function activeMineCount(player: Pick<PlayerBoard, "sectors">): number {
  return player.sectors.filter((tile) => tile.kind === "mine" && tile.drones > 0).length;
}

export function colonyRefillSize(players: readonly Pick<PlayerBoard, "buildings">[]): number {
  const vacancies = players.reduce((total, player) => total + player.buildings.reduce(
    (vacant, tile) => vacant + BUILDINGS[tile.id].maxDrones - tile.drones, 0,
  ), 0);
  return Math.max(players.length, vacancies);
}

export function getOccupiedBuildingSlots(player: Pick<PlayerBoard, "buildings">): Set<number> {
  const occupied = new Set<number>();
  for (const tile of player.buildings) {
    occupied.add(tile.slot);
    if (BUILDINGS[tile.id].slots === 2) occupied.add(tile.slot + 1);
  }
  return occupied;
}

export function availableBuildingSlots(occupied: ReadonlySet<number>, size: 1 | 2): number[] {
  return Array.from({ length: BOARD_SLOTS }, (_, slot) => slot).filter((slot) =>
    !occupied.has(slot) && (size === 1 || ((slot + 1) % BOARD_COLUMNS !== 0 && !occupied.has(slot + 1))));
}

function isBuildingSlot(slot: number, size: 1 | 2): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < BOARD_SLOTS
    && (size === 1 || (slot + 1) % BOARD_COLUMNS !== 0);
}

export function validBuildingArrangement(buildings: readonly BuildingTile[], positions: unknown, target: number): positions is number[] {
  if (!isBuildingSlot(target, 2) || !Array.isArray(positions) || positions.length !== buildings.length) return false;
  const occupied = new Set([target, target + 1]);
  return buildings.every(({ id }, index) => {
    const slot = positions[index];
    const size = BUILDINGS[id].slots;
    if (!isBuildingSlot(slot, size) || occupied.has(slot) || (size === 2 && occupied.has(slot + 1))) return false;
    occupied.add(slot);
    if (size === 2) occupied.add(slot + 1);
    return true;
  });
}

export function planBuildingArrangement(buildings: readonly BuildingTile[], target: number): number[] | undefined {
  if (!isBuildingSlot(target, 2)) return;
  const occupied = new Set([target, target + 1]);
  const positions: number[] = [];
  for (const size of [2, 1] as const) {
    for (const [index, { id }] of buildings.entries()) {
      if (BUILDINGS[id].slots !== size) continue;
      const slot = availableBuildingSlots(occupied, size)[0];
      if (slot === undefined) return;
      positions[index] = slot;
      occupied.add(slot);
      if (size === 2) occupied.add(slot + 1);
    }
  }
  return positions;
}

export function researchCredits(producedTypes: number): number {
  return producedTypes === 5 ? 5 : Math.max(0, producedTypes - 1);
}

export function customsPrestige(occupiedSectors: number): number {
  return Math.max(4, occupiedSectors - 5);
}
