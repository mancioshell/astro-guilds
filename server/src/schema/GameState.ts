import { schema, t, type ArraySchema, type SchemaType } from "@colyseus/schema";
import { BUILDING_IDS, type BuildingId } from "../../../shared/buildings.js";
import type { BotProfileChoice } from "../../../shared/bots.js";
import type { OpeningMethod } from "../../../shared/protocol.js";
import { GOODS_SUPPLY, emptyInventory, type DroneLocation, type GameMotion, type GamePhase, type ProductionBonus, type Resource, type RoleId, type SectorKind } from "../../../shared/types.js";
import { getAvailableProduction, type GamePosition } from "../logic/RulesEngine.js";

export const GoodsState = schema({
  energy: t.number().default(0),
  silicon: t.number().default(0),
  helium3: t.number().default(0),
  titanium: t.number().default(0),
  crystals: t.number().default(0),
}, "GoodsState");

export const SectorState = schema({
  slot: t.uint8(),
  kind: t.string<SectorKind>(),
  drones: t.uint8(),
}, "SectorState");

export const BuildingState = schema({
  slot: t.uint8(),
  id: t.string<BuildingId>(),
  drones: t.uint8(),
}, "BuildingState");

export const PlayerState = schema({
  id: t.string(),
  name: t.string(),
  isBot: t.boolean(),
  connected: t.boolean().default(false),
  credits: t.number().default(0),
  prestige: t.number().default(0),
  parkingDrones: t.uint8().default(0),
  goods: GoodsState,
  sectors: t.array(SectorState),
  buildings: t.array(BuildingState),
  recruitmentRevision: t.number().default(0),
  openingVote: t.string().default(""),
  warehouseRevision: t.number().default(0),
}, "PlayerState");
export type PlayerState = SchemaType<typeof PlayerState>;

// Le stringhe vuote rappresentano campi senza valore sul protocollo pubblico.
export const RoleState = schema({
  id: t.string<RoleId>(),
  credits: t.number(),
  chosenBy: t.string().default(""),
}, "RoleState");

export const CargoShipState = schema({
  id: t.uint8(),
  capacity: t.uint8(),
  resource: t.string<Resource | "">().default(""),
  loaded: t.uint8(),
}, "CargoShipState");

export const ScoreState = schema({
  playerId: t.string(),
  rank: t.uint8(),
  shippingPrestige: t.number(),
  buildingPrestige: t.number(),
  bonusPrestige: t.number(),
  totalPrestige: t.number(),
  tiebreaker: t.number(),
}, "ScoreState");

export const GameEventState = schema({
  id: t.number(),
  round: t.number(),
  playerId: t.string().default(""),
  message: t.string(),
  role: t.string<RoleId | "">().default(""),
  roleChoice: t.boolean().default(false),
  roleBenefit: t.string().default(""),
}, "GameEventState");
export type GameEventState = SchemaType<typeof GameEventState>;

const GameMotionState = schema({
  id: t.number(),
  playerId: t.string(),
  kind: t.string<GameMotion["kind"]>(),
  slot: t.uint8().default(0),
  from: t.string<DroneLocation | "">().default(""),
  to: t.string<DroneLocation | "">().default(""),
  shipId: t.uint8().default(0),
  resource: t.string<Resource | "">().default(""),
  amount: t.uint8().default(0),
  loaded: t.uint8().default(0),
}, "GameMotionState");

export const ChatMessageState = schema({
  id: t.number(),
  playerId: t.string(),
  playerName: t.string(),
  message: t.string(),
  sentAt: t.number(),
}, "ChatMessageState");

export const BotProfileState = schema({
  playerId: t.string(),
  difficulty: t.string<BotProfileChoice["difficulty"]>(),
  personality: t.string<BotProfileChoice["personality"]>(),
}, "BotProfileState");

export const GameState = schema({
  revision: t.number().default(0),
  round: t.number().default(0),
  phase: t.string<GamePhase | "lobby">().default("lobby"),
  hostId: t.string().default(""),
  capacity: t.uint8().default(2),
  firstOfficerId: t.string().default(""),
  activePlayerId: t.string().default(""),
  roleOwnerId: t.string().default(""),
  activeRole: t.string<RoleId | "">().default(""),
  rolePicks: t.uint8().default(0),
  players: t.array(PlayerState),
  roles: t.array(RoleState),
  market: t.array("string"),
  ships: t.array(CargoShipState),
  colonyDrones: t.uint8().default(0),
  droneReserve: t.uint8().default(0),
  prestigeReserve: t.uint8().default(0),
  minesRemaining: t.uint8().default(0),
  sectorDeckSize: t.uint8().default(0),
  discardedSectorCount: t.uint8().default(0),
  offer: t.array("string"),
  buildingStock: t.map("uint8"),
  productionChoices: t.array("string"),
  productionBonus: t.string<ProductionBonus | "">().default(""),
  shippingPrivilegeAvailable: t.boolean().default(false),
  endReasons: t.array("string"),
  results: t.array(ScoreState),
  events: t.array(GameEventState),
  chat: t.array(ChatMessageState),
  motions: t.array(GameMotionState),
  pendingRole: t.string<RoleId | "">().default(""),
  goodsSupply: GoodsState,
  recruitmentPrivilegePending: t.boolean().default(false),
  recruitmentInTurnOrder: t.boolean().default(false),
  openingMethod: t.string<OpeningMethod>().default("vote"),
  openingNominee: t.string().default(""),
  productionOutput: GoodsState,
  deluxePrestige: t.boolean().default(false),
  balancedGame: t.boolean().default(false),
  botProfiles: t.array(BotProfileState),
}, "GameState");
export type GameState = SchemaType<typeof GameState>;

// Mantiene i riferimenti Schema già replicati quando cambia solo il loro contenuto.
function syncRows<Source, Row>(
  rows: ArraySchema<Row>,
  values: readonly Source[],
  create: (source: Source) => Row,
  update: (row: Row, source: Source) => void,
): void {
  values.forEach((value, index) => {
    const existing = rows[index];
    const row = existing ?? create(value);
    update(row, value);
    if (existing === undefined) rows.push(row);
  });
  if (rows.length > values.length) rows.splice(values.length, rows.length - values.length);
}

function syncValues<Value>(target: ArraySchema<Value>, source: readonly Value[]): void {
  source.forEach((value, index) => {
    if (index >= target.length) target.push(value);
    else if (target[index] !== value) target[index] = value;
  });
  if (target.length > source.length) target.splice(source.length, target.length - source.length);
}

function syncHistory<Source extends { id: number }, Row extends { id: number }>(
  target: ArraySchema<Row>, source: readonly Source[], create: (record: Source) => Row,
): void {
  const firstId = source[0]?.id;
  while (target.length > 0 && (firstId === undefined || target[0]!.id < firstId)) target.shift();
  const lastId = target.at(-1)?.id ?? 0;
  for (const record of source) {
    if (record.id > lastId) target.push(create(record));
  }
}

/** Proietta solo lo stato pubblico. Connessioni e chat appartengono alla stanza. */
export function syncGameState(target: GameState, game: GamePosition): void {
  target.round = game.round;
  target.balancedGame = game.balancedGame === true;
  syncRows(target.botProfiles, game.botProfiles ?? [], (profile) => new BotProfileState(profile), (row, profile) => {
    Object.assign(row, profile);
  });
  target.phase = game.phase;
  target.firstOfficerId = game.players[game.firstOfficerSeat]!.id;
  target.activePlayerId = game.activeSeat === null ? "" : game.players[game.activeSeat]!.id;
  target.roleOwnerId = game.roleOwnerSeat === null ? "" : game.players[game.roleOwnerSeat]!.id;
  target.activeRole = game.activeRole ?? "";
  target.pendingRole = game.pendingRole ?? "";
  target.rolePicks = game.rolePicks;
  target.colonyDrones = game.colonyDrones;
  target.droneReserve = game.droneReserve;
  target.prestigeReserve = game.prestigeReserve;
  target.minesRemaining = game.minesRemaining;
  target.sectorDeckSize = game.sectorDeck.length;
  target.discardedSectorCount = game.discardedSectors.length;
  target.productionBonus = game.productionBonuses[0] ?? "";
  target.shippingPrivilegeAvailable = game.shippingPrivilegeAvailable;
  Object.assign(target.goodsSupply, game.supply?.goods ?? GOODS_SUPPLY);
  const producer = game.phase === "produce" && game.activeSeat !== null ? game.players[game.activeSeat] : undefined;
  Object.assign(target.productionOutput, producer ? getAvailableProduction(game, producer) : emptyInventory());
  target.recruitmentPrivilegePending = game.phase === "recruit" && Boolean(game.recruitmentPrivilegePending);
  target.recruitmentInTurnOrder = game.recruitmentInTurnOrder === true;

  // L'ordine della lobby può differire dall'ordine definitivo dei posti.
  const connections = new Map(target.players.map((player) => [player.id, player.connected]));
  syncRows(target.players, game.players, () => new PlayerState(), (row, player) => {
    if (row.id !== player.id) {
      row.sectors.clear();
      row.buildings.clear();
    }
    row.id = player.id;
    row.name = player.name;
    row.isBot = player.isBot;
    row.connected = connections.get(player.id) ?? false;
    row.credits = player.credits;
    row.prestige = game.phase === "finished" ? player.prestige : -1;
    row.parkingDrones = player.parkingDrones;
    row.recruitmentRevision = game.recruitmentTurns?.[player.id] ?? 0;
    row.warehouseRevision = game.warehouseTurns?.[player.id] ?? 0;
    row.openingVote = "";
    Object.assign(row.goods, player.goods);
    syncRows(row.sectors, player.sectors, (tile) => new SectorState(tile), (tile, source) => Object.assign(tile, source));
    syncRows(row.buildings, player.buildings, (tile) => new BuildingState(tile), (tile, source) => Object.assign(tile, source));
  });

  syncRows(target.roles, game.roles, () => new RoleState(), (row, value) => {
    row.id = value.id;
    row.credits = value.credits;
    row.chosenBy = value.chosenBy ?? "";
  });
  syncRows(target.ships, game.ships, () => new CargoShipState(), (row, value) => {
    row.id = value.id;
    row.capacity = value.capacity;
    row.resource = value.resource ?? "";
    row.loaded = value.loaded;
  });
  syncValues(target.market, game.market);
  syncValues(target.offer, game.offer);
  syncValues(target.productionChoices, game.productionChoices);
  syncValues(target.endReasons, game.endReasons);
  for (const id of BUILDING_IDS) target.buildingStock.set(id, game.buildingStock[id]);

  syncRows(target.results, game.results, (result) => new ScoreState(result), (row, result) => Object.assign(row, result));
  syncHistory(target.events, game.events, (event) => new GameEventState({ ...event, playerId: event.playerId ?? "" }));
  syncHistory(target.motions, game.motions, (motion) => new GameMotionState(motion));
  target.revision = game.revision;
}
