import type { BuildingId } from "../../shared/buildings.js";
import type { OpeningMethod } from "../../shared/protocol.js";
import type {
  CargoShip, EndReason, FinalResult, GameEvent, GameMotion, GamePhase, Inventory, PlayerBoard, ProductionBonus, Resource, RoleCard, RoleId,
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
export type PublicEvent = Omit<GameEvent, "playerId"> & { playerId: string };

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
  capacity: number;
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
