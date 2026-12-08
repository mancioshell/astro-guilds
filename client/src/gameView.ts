import { colonyRefillSize, getOccupiedBuildingSlots, type BuildingId } from "../../shared/buildings.js";
import type { BotProfileSelection } from "../../shared/bots.js";
import type { OpeningMethod } from "../../shared/protocol.js";
import {
  BOARD_SLOTS, DELUXE_PRESTIGE_RESERVE, PLAYER_COUNT_RULES,
  type CargoShip, type EndReason, type FinalResult, type GameEvent, type GameMotion, type GamePhase, type Inventory, type PlayerBoard,
  type PlayerCount, type ProductionBonus, type Resource, type RoleCard, type RoleId,
} from "../../shared/types.js";

export type PublicPlayer = PlayerBoard & { connected: boolean; recruitmentRevision: number; warehouseRevision: number; openingVote: string };

export function simultaneousRevision(player: PublicPlayer): number {
  return player.recruitmentRevision || player.warehouseRevision || 0;
}

export function isSimultaneousPhase(game: GameView): boolean {
  return game.players.some((player) => simultaneousRevision(player) > 0);
}
export type PublicShip = Omit<CargoShip, "resource"> & { resource: Resource | "" };
export type PublicRole = Omit<RoleCard, "chosenBy"> & { chosenBy: string };
export type PublicEvent = Omit<GameEvent, "playerId" | "role" | "roleChoice"> & { playerId: string; role?: RoleId | ""; roleChoice?: boolean };

export interface ChatEntry {
  id: number;
  playerId: string;
  playerName: string;
  message: string;
  sentAt: number;
}

export interface GameView {
  revision: number;
  round: number;
  phase: GamePhase | "lobby";
  capacity: PlayerCount;
  hostId: string;
  firstOfficerId: string;
  activePlayerId: string;
  roleOwnerId: string;
  activeRole: RoleId | "";
  pendingRole: RoleId | "";
  rolePicks: number;
  players: PublicPlayer[];
  roles: PublicRole[];
  market: Resource[];
  ships: PublicShip[];
  colonyDrones: number;
  droneReserve: number;
  prestigeReserve: number;
  deluxePrestige: boolean;
  balancedGame: boolean;
  botProfiles?: BotProfileSelection[];
  minesRemaining: number;
  sectorDeckSize: number;
  discardedSectorCount: number;
  offer: Resource[];
  buildingStock: Record<BuildingId, number>;
  productionChoices: Resource[];
  productionOutput: Inventory;
  productionBonus: ProductionBonus | "";
  shippingPrivilegeAvailable: boolean;
  goodsSupply: Inventory;
  recruitmentPrivilegePending: boolean;
  recruitmentInTurnOrder: boolean;
  openingMethod: OpeningMethod;
  openingNominee: string;
  endReasons: EndReason[];
  results: FinalResult[];
  events: PublicEvent[];
  chat: ChatEntry[];
  motions: GameMotion[];
}

export const PHASE_NAMES: Record<GameView["phase"], string> = {
  lobby: "Sala d’attesa",
  roleSelection: "Scelta del ruolo",
  explore: "Esplorazione",
  build: "Costruzione",
  recruit: "Reclutamento",
  produce: "Produzione",
  produceBonus: "Bonus produzione",
  trade: "Commercio",
  ship: "Spedizioni",
  warehouse: "Magazzino",
  finished: "Classifica finale",
};

export const END_REASON_NAMES: Record<EndReason, string> = {
  droneShortage: "Droni insufficienti per la Nave Coloniale",
  prestigeDepleted: "Riserva di Prestigio esaurita",
  buildingBoardFull: "Una plancia Strutture è completa",
};

type MatchProgressPosition = Pick<GameView, "phase" | "capacity" | "deluxePrestige" | "prestigeReserve" | "droneReserve" | "endReasons">
  & { players: readonly Pick<PlayerBoard, "buildings">[] };

function percentage(used: number, threshold: number): number {
  return Math.min(99, Math.max(0, Math.floor(100 * used / Math.max(1, threshold))));
}

export function getMatchProgress(game: MatchProgressPosition) {
  const rules = PLAYER_COUNT_RULES[game.capacity];
  const initialPrestige = game.capacity === 5 && game.deluxePrestige ? DELUXE_PRESTIGE_RESERVE : rules.prestigeReserve;
  const refillDrones = colonyRefillSize(game.players);
  const occupiedSlots = Math.max(0, ...game.players.map((player) => getOccupiedBuildingSlots(player).size));
  const spentPrestige = Math.max(0, initialPrestige - game.prestigeReserve);

  const conditions: Record<EndReason, number> = {
    prestigeDepleted: percentage(spentPrestige, initialPrestige),
    // The first failing reserve contains one Drone fewer than the required refill.
    droneShortage: percentage(rules.droneReserve - game.droneReserve, rules.droneReserve - refillDrones + 1),
    buildingBoardFull: percentage(occupiedSlots, BOARD_SLOTS),
  };
  for (const reason of game.endReasons) conditions[reason] = 100;
  const overall = game.phase === "finished" ? 100 : Math.max(...Object.values(conditions));
  return { overall, conditions, initialPrestige, spentPrestige, refillDrones, occupiedSlots };
}
