import type { BuildingId } from "./buildings.js";
import type { BotProfileSelection } from "./bots.js";

export const RESOURCE_IDS = ["energy", "silicon", "helium3", "titanium", "crystals"] as const;
export type Resource = (typeof RESOURCE_IDS)[number];
export type Inventory = Record<Resource, number>;
export type SectorKind = Resource | "mine";

export const RESOURCE_NAMES = {
  energy: "Energia",
  silicon: "Silicio",
  helium3: "Elio-3",
  titanium: "Titanio",
  crystals: "Cristalli",
} as const satisfies Record<Resource, string>;

export const MARKET_VALUES = {
  energy: 0,
  silicon: 1,
  helium3: 2,
  titanium: 3,
  crystals: 4,
} as const satisfies Record<Resource, number>;

export const GOODS_SUPPLY = {
  energy: 10, silicon: 11, helium3: 11, titanium: 9, crystals: 9,
} as const satisfies Inventory;

export function availableGoods(
  players: readonly Pick<PlayerBoard, "goods">[],
  market: readonly Resource[],
  ships: readonly { resource: Resource | "" | null; loaded: number }[],
  supply: Readonly<Inventory> = GOODS_SUPPLY,
): Inventory {
  const remaining = { ...supply };
  for (const { goods } of players) for (const resource of RESOURCE_IDS) remaining[resource] -= goods[resource];
  for (const resource of market) remaining[resource]--;
  for (const ship of ships) if (ship.resource) remaining[ship.resource] -= ship.loaded;
  for (const resource of RESOURCE_IDS) remaining[resource] = Math.max(0, remaining[resource]);
  return remaining;
}

export const SECTOR_SUPPLY = {
  energy: 10,
  silicon: 12,
  helium3: 11,
  titanium: 9,
  crystals: 8,
  mine: 8,
} as const satisfies Record<SectorKind, number>;

export const DUEL_SUPPLY = {
  goods: { energy: 8, silicon: 9, helium3: 9, titanium: 7, crystals: 7 },
  sectors: { energy: 7, silicon: 9, helium3: 8, titanium: 6, crystals: 5, mine: 5 },
} as const satisfies { goods: Inventory; sectors: Record<SectorKind, number> };

export const DELUXE_PRESTIGE_RESERVE = 126;

export const BOARD_COLUMNS = 4;
export const BOARD_ROWS = 3;
export const BOARD_SLOTS = BOARD_COLUMNS * BOARD_ROWS;
export const MARKET_CAPACITY = 4;

export function emptyInventory(): Inventory {
  return { energy: 0, silicon: 0, helium3: 0, titanium: 0, crystals: 0 };
}

export const CORE_ROLES = [
  "explorer", "engineer", "recruiter", "producer", "merchant", "commander",
] as const;
export type RoleId = (typeof CORE_ROLES)[number] | "researcher-1" | "researcher-2";

export const ROLE_NAMES = {
  explorer: "Esploratore",
  engineer: "Ingegnere",
  recruiter: "Reclutatore",
  producer: "Produttore",
  merchant: "Mercante",
  commander: "Comandante",
  "researcher-1": "Ricercatore",
  "researcher-2": "Ricercatore",
} as const satisfies Record<RoleId, string>;

export type PlayerCount = 2 | 3 | 4 | 5;

export interface GameSetupOptions {
  deluxePrestige?: boolean;
  balancedGame?: boolean;
  recruitmentInTurnOrder?: boolean;
  botProfiles?: readonly BotProfileSelection[];
}

export interface PlayerCountRules {
  readonly initialCredits: number;
  readonly prestigeReserve: number;
  readonly droneReserve: number;
  readonly cargoCapacities: readonly number[];
  readonly roles: readonly RoleId[];
  readonly rolePicksPerPlayer: number;
}

export const PLAYER_COUNT_RULES = {
  2: { initialCredits: 3, prestigeReserve: 65, droneReserve: 40, cargoCapacities: [4, 6], roles: [...CORE_ROLES, "researcher-1"], rolePicksPerPlayer: 3 },
  3: { initialCredits: 2, prestigeReserve: 75, droneReserve: 55, cargoCapacities: [4, 5, 6], roles: CORE_ROLES, rolePicksPerPlayer: 1 },
  4: { initialCredits: 3, prestigeReserve: 100, droneReserve: 75, cargoCapacities: [5, 6, 7], roles: [...CORE_ROLES, "researcher-1"], rolePicksPerPlayer: 1 },
  5: { initialCredits: 4, prestigeReserve: 122, droneReserve: 95, cargoCapacities: [6, 7, 8], roles: [...CORE_ROLES, "researcher-1", "researcher-2"], rolePicksPerPlayer: 1 },
} as const satisfies Record<PlayerCount, PlayerCountRules>;

export function isPlayerCount(value: number): value is PlayerCount {
  return Number.isInteger(value) && value >= 2 && value <= 5;
}

export type GamePhase =
  | "roleSelection" | "explore" | "build" | "recruit" | "produce" | "produceBonus"
  | "trade" | "ship" | "warehouse" | "finished";

export interface PlayerSetup {
  id: string;
  name: string;
  isBot: boolean;
}

export interface SectorTile {
  slot: number;
  kind: SectorKind;
  drones: number;
}

export interface BuildingTile {
  slot: number;
  id: BuildingId;
  drones: number;
}

export interface PlayerBoard extends PlayerSetup {
  credits: number;
  prestige: number;
  parkingDrones: number;
  goods: Inventory;
  sectors: SectorTile[];
  buildings: BuildingTile[];
}

export interface RoleCard {
  id: RoleId;
  credits: number;
  chosenBy: string | null;
}

export interface CargoShip {
  id: number;
  capacity: number;
  resource: Resource | null;
  loaded: number;
}

export type DroneLocation = "parking" | `sector:${number}` | `building:${number}`;
export type ProductionBonus = "privilege" | "laboratory";
export type EndReason = "droneShortage" | "prestigeDepleted" | "buildingBoardFull";

export interface FinalResult {
  playerId: string;
  rank: number;
  shippingPrestige: number;
  buildingPrestige: number;
  bonusPrestige: number;
  totalPrestige: number;
  tiebreaker: number;
}

export interface GameEvent {
  id: number;
  round: number;
  playerId: string | null;
  role?: RoleId;
  roleChoice?: true;
  roleBenefit?: string;
  message: string;
}

export type GameMotionDetails =
  | { kind: "sectorPlaced" | "buildingPlaced"; slot: number }
  | { kind: "droneTransferred"; from: DroneLocation; to: DroneLocation }
  | { kind: "cargoLoaded"; shipId: number; resource: Resource; amount: number; loaded: number };

export type GameMotion = { id: number; playerId: string } & GameMotionDetails;

export type PayoutBonusId = "merchant" | "tradeModule" | "galacticExchange" | "commander" | "orbitalStation";
export type PayoutWaiver = { waiveBonus?: true; waiveBonuses?: readonly PayoutBonusId[] };

export type GameMove =
  | { kind: "chooseRole"; role: RoleId }
  | { kind: "confirmRole"; waiveBonus?: true }
  | { kind: "cancelRole" }
  | { kind: "exploreOffer"; index: number; slot: number; staff?: true }
  | { kind: "exploreMine"; slot: number; staff?: true }
  | { kind: "exploreDeck"; slot: number }
  | { kind: "build"; building: BuildingId; slot: number; staff?: true; waiveBonus?: true; mineDiscount?: number; rearrange?: true; positions?: readonly number[] }
  | { kind: "transferDrone"; from: DroneLocation; to: DroneLocation }
  | { kind: "recruitPrivilege"; take: boolean }
  | { kind: "finishRecruitment" }
  | { kind: "produce" }
  | { kind: "productionBonus"; resource: Resource }
  | { kind: "laboratoryBonus"; take: boolean }
  | ({ kind: "sell"; resource: Resource } & PayoutWaiver)
  | ({ kind: "loadCargo"; resource: Resource; shipId: number } & PayoutWaiver)
  | ({ kind: "shipPrivate"; resource: Resource } & PayoutWaiver)
  | { kind: "store"; keepTypes: readonly Resource[]; keepOne: Resource | null }
  | { kind: "pass" };

export interface MoveRequest {
  revision: number;
  move: GameMove;
}

export type MoveError = "staleRevision" | "notYourTurn" | "illegalMove" | "gameFinished";
