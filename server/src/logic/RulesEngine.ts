import { BUILDING_IDS, BUILDINGS, activeMineCount, availableBuildingSlots, buildingPrice, colonyRefillSize, customsPrestige, getBuildingStock, getOccupiedBuildingSlots, payoutAmount, payoutBonuses, planBuildingArrangement, researchCredits, validBuildingArrangement, type BuildingEffect, type BuildingId } from "../../../shared/buildings.js";
import { defaultLobbyBotProfile, resolveBotProfile, type ResolvedBotProfile } from "../../../shared/bots.js";
import {
  BOARD_SLOTS, DELUXE_PRESTIGE_RESERVE, DUEL_SUPPLY, MARKET_CAPACITY, MARKET_VALUES, PLAYER_COUNT_RULES,
  RESOURCE_IDS, RESOURCE_NAMES, ROLE_NAMES, SECTOR_SUPPLY, availableGoods, emptyInventory, isPlayerCount,
  type CargoShip, type DroneLocation, type EndReason, type FinalResult, type GameEvent,
  type GameMotion, type GameMotionDetails, type GameMove, type GamePhase, type GameSetupOptions, type Inventory, type MoveError, type PlayerBoard, type PlayerCount, type PlayerSetup,
  type PayoutBonusId, type PayoutWaiver, type ProductionBonus, type Resource, type RoleCard, type RoleId, type SectorKind,
} from "../../../shared/types.js";

export { getOccupiedBuildingSlots } from "../../../shared/buildings.js";

/** Stato autorevole, utilizzabile anche in simulazioni senza una stanza Colyseus. */
export interface GamePosition {
  revision: number;
  round: number;
  phase: GamePhase;
  players: PlayerBoard[];
  playerCount: PlayerCount;
  deluxePrestige?: boolean;
  balancedGame?: boolean;
  recruitmentInTurnOrder?: boolean;
  botProfiles?: readonly ResolvedBotProfile[];
  firstOfficerSeat: number;
  activeSeat: number | null;
  roleOwnerSeat: number | null;
  activeRole: RoleId | null;
  pendingRole: RoleId | null;
  rolePicks: number;
  phaseTurns: number;
  roles: RoleCard[];
  sectorDeck: Resource[];
  sectorShuffleSeed: number;
  discardedSectors: Resource[];
  offer: Resource[];
  explorerDrewExtra: boolean;
  minesRemaining: number;
  droneReserve: number;
  prestigeReserve: number;
  colonyDrones: number;
  recruitmentPrivilegePending?: true;
  // Older saves can have accepted an order request for the current phase.
  recruitmentOrderRequested?: true;
  recruitmentTurns?: Record<string, number>;
  warehouseTurns?: Record<string, number>;
  supply?: { goods: Inventory; sectors: Record<SectorKind, number> };
  buildingStock: Record<BuildingId, number>;
  market: Resource[];
  ships: CargoShip[];
  cargoPasses: number;
  shippingPrivilegeAvailable: boolean;
  privateShipments: string[];
  productionChoices: Resource[];
  productionBonuses: ProductionBonus[];
  producerPrivilegeChoices: Resource[];
  endReasons: EndReason[];
  results: FinalResult[];
  events: GameEvent[];
  motions: GameMotion[];
  nextEventId: number;
}

export type ApplyMoveResult = { ok: true; position: GamePosition } | { ok: false; error: MoveError };

const MAX_EVENTS = 100;
const MAX_MOTIONS = 24;

function shuffleSectors(tiles: Resource[], seed: number): number {
  for (let index = tiles.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swap = Math.floor((seed / 0x100000000) * (index + 1));
    [tiles[index], tiles[swap]] = [tiles[swap]!, tiles[index]!];
  }
  return seed;
}

function recycleSectors(game: GamePosition): void {
  if (game.sectorDeck.length > 0 || game.discardedSectors.length === 0) return;
  game.sectorDeck = game.discardedSectors;
  game.discardedSectors = [];
  game.sectorShuffleSeed = shuffleSectors(game.sectorDeck, game.sectorShuffleSeed);
}

function refillOffer(game: GamePosition): void {
  while (game.offer.length < game.players.length + 1) {
    recycleSectors(game);
    const sector = game.sectorDeck.shift();
    if (!sector) break;
    game.offer.push(sector);
  }
}

export function createGame(
  seats: readonly PlayerSetup[], seed: number, firstOfficerId = seats[0]?.id, setup: GameSetupOptions | boolean = {},
): GamePosition {
  const count = seats.length;
  if (!isPlayerCount(count)) throw new RangeError("Astro Guilds richiede da 2 a 5 giocatori.");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("Il seme del mazzo deve essere un intero senza segno a 32 bit.");
  }
  const ids = new Set(seats.map(({ id }) => id));
  if (ids.size !== count || seats.some(({ id, name }) => id.trim() === "" || name.trim() === "")) {
    throw new RangeError("Ogni giocatore richiede un nome e un identificativo distinto.");
  }

  const rules = PLAYER_COUNT_RULES[count];
  const { balancedGame = false, deluxePrestige = false, recruitmentInTurnOrder = false, botProfiles = [] } =
    typeof setup === "boolean" ? { deluxePrestige: setup } : setup;
  const firstOfficerSeat = seats.findIndex(({ id }) => id === firstOfficerId);
  if (firstOfficerSeat < 0) throw new RangeError("Il Primo Ufficiale deve occupare un posto in partita.");
  const startingSilicon = count === 2 ? 1 : count === 5 ? 3 : 2;
  const supply = count === 2 ? { goods: { ...DUEL_SUPPLY.goods }, sectors: { ...DUEL_SUPPLY.sectors } } : undefined;
  const remaining = { ...(supply?.sectors ?? SECTOR_SUPPLY) };
  const players = seats.map((seat, index): PlayerBoard => {
    const openingOrder = (index - firstOfficerSeat + count) % count;
    const kind = openingOrder < startingSilicon ? "silicon" : "energy";
    remaining[kind]--;
    return {
      id: seat.id, name: seat.name.trim(), isBot: seat.isBot,
      credits: rules.initialCredits - Number(balancedGame && kind === "energy"),
      prestige: 0, parkingDrones: 0, goods: emptyInventory(),
      sectors: [{ slot: 0, kind, drones: 0 }], buildings: [],
    };
  });
  const sectorDeck = RESOURCE_IDS.flatMap((kind) => Array<Resource>(remaining[kind]).fill(kind));
  const sectorShuffleSeed = shuffleSectors(sectorDeck, seed);

  const game: GamePosition = {
    revision: 1, round: 1, phase: "roleSelection", players, playerCount: count, firstOfficerSeat, activeSeat: firstOfficerSeat,
    deluxePrestige: count === 5 && deluxePrestige,
    balancedGame, recruitmentInTurnOrder,
    botProfiles: seats.filter(({ isBot }) => isBot).map(({ id: playerId }) => ({
      playerId, ...resolveBotProfile(botProfiles.find((profile) => profile.playerId === playerId) ?? defaultLobbyBotProfile(playerId)),
    })),
    roleOwnerSeat: null, activeRole: null, pendingRole: null, rolePicks: 0, phaseTurns: 0,
    roles: rules.roles.map((id) => ({ id, credits: 0, chosenBy: null })),
    sectorDeck, sectorShuffleSeed, discardedSectors: [], offer: [], explorerDrewExtra: false, minesRemaining: remaining.mine,
    droneReserve: rules.droneReserve, colonyDrones: count,
    prestigeReserve: count === 5 && deluxePrestige ? DELUXE_PRESTIGE_RESERVE : rules.prestigeReserve,
    buildingStock: Object.assign(
      Object.fromEntries(BUILDING_IDS.map((id) => [id, getBuildingStock(id, count)])) as Record<BuildingId, number>,
      { developmentModule: 0 },
    ),
    market: [], ships: rules.cargoCapacities.map((capacity, id) => ({ id, capacity, resource: null, loaded: 0 })),
    cargoPasses: 0, shippingPrivilegeAvailable: false, privateShipments: [],
    ...(supply ? { supply } : {}),
    productionChoices: [], productionBonuses: [], producerPrivilegeChoices: [],
    endReasons: [], results: [], events: [], motions: [], nextEventId: 1,
  };
  refillOffer(game);
  logEvent(game, `Round 1. Primo Ufficiale: ${players[firstOfficerSeat]!.name}.`);
  return game;
}

function logEvent(
  game: GamePosition, message: string, playerId: string | null = null,
  { role = game.activeRole, ...details }: Pick<GameEvent, "roleChoice" | "roleBenefit"> & { role?: RoleId | null } = {},
): void {
  game.events.push({ id: game.nextEventId++, round: game.round, playerId, message, ...(role ? { role } : {}), ...details });
  if (game.events.length > MAX_EVENTS) game.events.shift();
}

function recordMotion(game: GamePosition, player: PlayerBoard, details: GameMotionDetails): void {
  game.motions.push({ ...details, id: game.revision, playerId: player.id });
  if (game.motions.length > MAX_MOTIONS) game.motions.shift();
}

export function assignSeatToBot(game: GamePosition, playerId: string): GamePosition {
  const seat = game.players.findIndex((player) => player.id === playerId);
  if (seat < 0 || game.players[seat]!.isBot || game.phase === "finished") return game;
  const position = structuredClone(game);
  const player = position.players[seat]!;
  position.revision++;
  player.isBot = true;
  if (position.activeSeat === seat) position.pendingRole = null;
  logEvent(position, `Un bot prende il comando della plancia di ${player.name}.`, player.id, { role: null });
  return position;
}

function activeEffects(player: PlayerBoard): BuildingEffect[] {
  return player.buildings.filter((tile) => tile.drones > 0).map((tile) => BUILDINGS[tile.id].effect);
}

function hasActiveEffect(player: PlayerBoard, kind: BuildingEffect["kind"]): boolean {
  return player.buildings.some((tile) => tile.drones > 0 && BUILDINGS[tile.id].effect.kind === kind);
}

function isRoleOwner(game: GamePosition, player: PlayerBoard): boolean {
  return game.roleOwnerSeat !== null && game.players[game.roleOwnerSeat]!.id === player.id;
}

export function getBuildingCost(game: GamePosition, player: PlayerBoard, id: BuildingId, waiveBonus = false, mines = activeMineCount(player)): number {
  const privilege = !waiveBonus && game.activeRole === "engineer" && isRoleOwner(game, player);
  return buildingPrice(id, Math.min(mines, activeMineCount(player)), privilege, game.balancedGame);
}

export function getProduction(player: PlayerBoard): Inventory {
  const activeSectors = emptyInventory();
  const processors = emptyInventory();
  for (const tile of player.sectors) {
    if (tile.drones > 0 && tile.kind !== "mine") activeSectors[tile.kind]++;
  }
  for (const tile of player.buildings) {
    const effect = BUILDINGS[tile.id].effect;
    if (effect.kind === "production") processors[effect.resource] += tile.drones;
  }
  const output = emptyInventory();
  for (const resource of RESOURCE_IDS) {
    output[resource] = resource === "energy"
      ? activeSectors.energy
      : Math.min(activeSectors[resource], processors[resource]);
  }
  return output;
}

export function getTradeIncome(game: GamePosition, player: PlayerBoard, resource: Resource, waiver?: PayoutWaiver): number {
  const bonuses = payoutBonuses(player, "trade", game.activeRole === "merchant" && isRoleOwner(game, player));
  return MARKET_VALUES[resource] + payoutAmount(bonuses, waiver);
}

export function getShippingBonus(game: GamePosition, player: PlayerBoard, waiver?: PayoutWaiver): number {
  return payoutAmount(payoutBonuses(player, "ship", game.shippingPrivilegeAvailable && isRoleOwner(game, player)), waiver);
}

export function canSellResource(game: GamePosition, player: PlayerBoard, resource: Resource): boolean {
  return game.market.length < MARKET_CAPACITY && player.goods[resource] > 0
    && (!game.market.includes(resource) || hasActiveEffect(player, "tradeDuplicates"));
}

export function getWarehouseCapacity(player: PlayerBoard): number {
  return activeEffects(player).reduce((sum, effect) => sum + (effect.kind === "warehouse" ? effect.types : 0), 0);
}

export function getCargoLoad(game: GamePosition, player: PlayerBoard, resource: Resource, ship: CargoShip): number {
  if (ship.resource !== null && ship.resource !== resource) return 0;
  if (game.ships.some((other) => other.id !== ship.id && other.resource === resource)) return 0;
  return Math.min(player.goods[resource], ship.capacity - ship.loaded);
}

interface DroneSpot {
  location: DroneLocation;
  capacity: number;
  count: number;
  tile?: { drones: number };
}

function getDroneSpots(player: PlayerBoard): DroneSpot[] {
  return [
    { location: "parking", capacity: Infinity, count: player.parkingDrones },
    ...player.sectors.map((tile): DroneSpot => ({ location: `sector:${tile.slot}`, capacity: 1, count: tile.drones, tile })),
    ...player.buildings.map((tile): DroneSpot => ({
      location: `building:${tile.slot}`, capacity: BUILDINGS[tile.id].maxDrones, count: tile.drones, tile,
    })),
  ];
}

function explorationMoves(game: GamePosition, player: PlayerBoard): GameMove[] {
  const moves: GameMove[] = [{ kind: "pass" }];
  const taken = new Set(player.sectors.map((tile) => tile.slot));
  const canMine = game.minesRemaining > 0 && (isRoleOwner(game, player) || hasActiveEffect(player, "exploreMines"));
  const canDraw = !game.explorerDrewExtra && game.sectorDeck.length + game.discardedSectors.length > 0
    && hasActiveEffect(player, "advancedExploration");
  const canStaff = game.droneReserve + game.colonyDrones > 0 && hasActiveEffect(player, "staffExploration");

  for (let slot = 0; slot < BOARD_SLOTS; slot++) {
    if (taken.has(slot)) continue;
    game.offer.forEach((_tile, index) => {
      moves.push({ kind: "exploreOffer", index, slot });
      if (canStaff) moves.push({ kind: "exploreOffer", index, slot, staff: true });
    });
    if (canMine) {
      moves.push({ kind: "exploreMine", slot });
      if (canStaff) moves.push({ kind: "exploreMine", slot, staff: true });
    }
    if (canDraw) moves.push({ kind: "exploreDeck", slot });
  }
  return moves;
}

function constructionMoves(game: GamePosition, player: PlayerBoard): GameMove[] {
  const moves: GameMove[] = [{ kind: "pass" }];
  const taken = getOccupiedBuildingSlots(player);
  const owned = new Set(player.buildings.map((tile) => tile.id));
  const canStaff = game.droneReserve + game.colonyDrones > 0 && hasActiveEffect(player, "staffNewBuilding");
  const activeMines = activeMineCount(player);
  const privilege = isRoleOwner(game, player);
  const rearrangeTargets = taken.size > 0 && taken.size <= BOARD_SLOTS - 2
    ? availableBuildingSlots(new Set<number>(), 2).filter((slot) => planBuildingArrangement(player.buildings, slot) !== undefined)
    : [];

  for (const building of BUILDING_IDS) {
    if (owned.has(building) || game.buildingStock[building] <= 0) continue;
    const { slots: size, mineLevel } = BUILDINGS[building];
    const maxDiscount = Math.min(activeMines, mineLevel);
    if (buildingPrice(building, maxDiscount, privilege, game.balancedGame) > player.credits) continue;
    const sites: Extract<GameMove, { kind: "build" }>[] = availableBuildingSlots(taken, size)
      .map((slot) => ({ kind: "build", building, slot }));
    if (size === 2) {
      sites.unshift(...rearrangeTargets.map((slot): Extract<GameMove, { kind: "build" }> => ({ kind: "build", building, slot, rearrange: true })));
    }
    for (let discount = maxDiscount; discount >= 0; discount--) {
      const cost = buildingPrice(building, discount, privilege, game.balancedGame);
      if (cost > player.credits) break;
      const fullPrice = buildingPrice(building, discount, false, game.balancedGame);
      const canWaive = fullPrice > cost && fullPrice <= player.credits;
      for (const site of sites) {
        const move = discount === maxDiscount ? site : { ...site, mineDiscount: discount };
        moves.push(move);
        if (canStaff) moves.push({ ...move, staff: true });
        if (canWaive) {
          moves.push({ ...move, waiveBonus: true });
          if (canStaff) moves.push({ ...move, waiveBonus: true, staff: true });
        }
      }
    }
  }
  return moves;
}

function recruitmentMoves(player: PlayerBoard): GameMove[] {
  const spots = getDroneSpots(player);
  const moves: GameMove[] = [];
  if (player.parkingDrones === 0 || !spots.some((spot) => spot.tile && spot.count < spot.capacity)) {
    moves.push({ kind: "finishRecruitment" });
  }
  for (const from of spots) {
    if (from.count === 0) continue;
    for (const to of spots) {
      if (from !== to && to.count < to.capacity) {
        moves.push({ kind: "transferDrone", from: from.location, to: to.location });
      }
    }
  }
  return moves;
}

type PayoutMove = Extract<GameMove, { kind: "sell" | "loadCargo" | "shipPrivate" }>;

function payoutMoves(move: PayoutMove, bonuses: readonly PayoutBonusId[]): PayoutMove[] {
  if (bonuses.length === 0) return [move];
  const combinations: PayoutBonusId[][] = [[]];
  for (const bonus of bonuses) combinations.push(...combinations.map((selection) => [...selection, bonus]));
  return [move, ...combinations.slice(1).map((waiveBonuses) => ({ ...move, waiveBonuses })), { ...move, waiveBonus: true }];
}

function cargoMoves(game: GamePosition, player: PlayerBoard): GameMove[] {
  const moves: PayoutMove[] = [];
  const canShipPrivately = hasActiveEffect(player, "privateShipping") && !game.privateShipments.includes(player.id);
  for (const resource of RESOURCE_IDS) {
    if (player.goods[resource] === 0) continue;
    const loads = game.ships.map((ship) => getCargoLoad(game, player, resource, ship));
    const most = Math.max(...loads);
    if (most > 0) game.ships.forEach((ship, index) => {
      if (loads[index] === most) moves.push({ kind: "loadCargo", resource, shipId: ship.id });
    });
    if (canShipPrivately) moves.push({ kind: "shipPrivate", resource });
  }
  const canPass = !moves.some((move) => move.kind === "loadCargo");
  const bonuses = payoutBonuses(player, "ship", game.shippingPrivilegeAvailable && isRoleOwner(game, player));
  const choices: GameMove[] = moves.flatMap((move) => payoutMoves(move, bonuses));
  if (canPass) choices.push({ kind: "pass" });
  return choices;
}

function storageMoves(player: PlayerBoard): GameMove[] {
  const moves: GameMove[] = [];
  const held = RESOURCE_IDS.filter((resource) => player.goods[resource] > 0);
  const capacity = Math.min(getWarehouseCapacity(player), held.length);

  function chooseTypes(keepTypes: Resource[], index: number): void {
    if (keepTypes.length === capacity) {
      const remaining = held.filter((resource) => !keepTypes.includes(resource));
      for (const keepOne of remaining.length ? remaining : [null]) moves.push({ kind: "store", keepTypes, keepOne });
      return;
    }
    const needed = capacity - keepTypes.length;
    for (let next = index; next <= held.length - needed; next++) chooseTypes([...keepTypes, held[next]!], next + 1);
  }

  chooseTypes([], 0);
  return moves;
}

function simultaneousTurns(game: GamePosition): Record<string, number> | undefined {
  return game.recruitmentTurns ?? game.warehouseTurns;
}

export function canAct(game: GamePosition, playerId: string): boolean {
  const turns = simultaneousTurns(game);
  if (turns) return Object.hasOwn(turns, playerId);
  return game.activeSeat !== null && game.players[game.activeSeat]?.id === playerId;
}

export function turnRevision(game: GamePosition, playerId: string): number {
  return simultaneousTurns(game)?.[playerId] ?? game.revision;
}

export function activeBot(game: GamePosition): PlayerBoard | undefined {
  if (simultaneousTurns(game)) return game.players.find(({ id, isBot }) => isBot && canAct(game, id));
  const player = game.activeSeat === null ? undefined : game.players[game.activeSeat];
  return player?.isBot ? player : undefined;
}

export function getLegalMoves(game: GamePosition, playerId: string): GameMove[] {
  if (!canAct(game, playerId)) return [];
  const player = game.players.find(({ id }) => id === playerId)!;

  switch (game.phase) {
    case "roleSelection":
      if (game.pendingRole) {
        const role = game.pendingRole;
        const moves: GameMove[] = [{ kind: "confirmRole" }, { kind: "cancelRole" }];
        if (role.startsWith("researcher-") || (role === "explorer" && hasActiveEffect(player, "explorerIncome"))) {
          moves.push({ kind: "confirmRole", waiveBonus: true });
        }
        return moves;
      }
      return game.roles.filter((role) => role.chosenBy === null).map((role) => ({ kind: "chooseRole", role: role.id }));
    case "explore":
      return explorationMoves(game, player);
    case "build":
      return constructionMoves(game, player);
    case "recruit":
      if (!game.recruitmentPrivilegePending) return recruitmentMoves(player);
      return (game.droneReserve > 0 ? [true, false] : [false]).map((take) => ({ kind: "recruitPrivilege", take }));
    case "produce":
      return [{ kind: "produce" }, { kind: "pass" }];
    case "produceBonus":
      if (game.productionBonuses.includes("laboratory")) {
        return [{ kind: "laboratoryBonus", take: true }, { kind: "laboratoryBonus", take: false }];
      }
      return [...game.productionChoices.map((resource): GameMove => ({ kind: "productionBonus", resource })), { kind: "pass" }];
    case "trade": {
      const moves: GameMove[] = [{ kind: "pass" }];
      const bonuses = payoutBonuses(player, "trade", isRoleOwner(game, player));
      for (const resource of RESOURCE_IDS) {
        if (!canSellResource(game, player, resource)) continue;
        moves.push(...payoutMoves({ kind: "sell", resource }, bonuses));
      }
      return moves;
    }
    case "ship":
      return cargoMoves(game, player);
    case "warehouse":
      return storageMoves(player);
    case "finished":
      return [];
  }
}

function nextSeat(game: GamePosition): number {
  return (game.activeSeat! + 1) % game.players.length;
}

function noteEnding(game: GamePosition, reason: EndReason, message: string): void {
  if (game.endReasons.includes(reason)) return;
  game.endReasons.push(reason);
  logEvent(game, message);
}

function awardPrestige(game: GamePosition, player: PlayerBoard, amount: number): void {
  player.prestige += amount;
  game.prestigeReserve = Math.max(0, game.prestigeReserve - amount);
  if (game.prestigeReserve === 0) {
    noteEnding(game, "prestigeDepleted", "La riserva di Prestigio è esaurita. La partita termina a fine round.");
  }
}

function finishRole(game: GamePosition): void {
  delete game.recruitmentTurns;
  delete game.recruitmentOrderRequested;
  delete game.warehouseTurns;
  game.activeRole = null;
  game.roleOwnerSeat = null;
  game.phaseTurns = 0;
  game.cargoPasses = 0;
  game.shippingPrivilegeAvailable = false;
  game.phase = "roleSelection";
  if (game.rolePicks < game.playerCount * PLAYER_COUNT_RULES[game.playerCount].rolePicksPerPlayer) {
    game.activeSeat = (game.firstOfficerSeat + game.rolePicks) % game.players.length;
    return;
  }
  for (const role of game.roles) {
    if (role.chosenBy === null) role.credits++;
  }
  if (game.endReasons.length > 0) {
    game.phase = "finished";
    game.activeSeat = null;
    game.results = calculateFinalResults(game);
    const winners = game.results.filter(({ rank }) => rank === 1).map(({ playerId }) => (
      game.players.find(({ id }) => id === playerId)!.name
    ));
    logEvent(game, `Partita conclusa. Primo posto: ${winners.join(", ")}.`);
    return;
  }
  for (const role of game.roles) role.chosenBy = null;
  game.firstOfficerSeat = (game.firstOfficerSeat + 1) % game.players.length;
  game.activeSeat = game.firstOfficerSeat;
  game.rolePicks = 0;
  game.round++;
  logEvent(game, `Round ${game.round}. Primo Ufficiale: ${game.players[game.firstOfficerSeat]!.name}.`);
}

function advancePhasePlayer(game: GamePosition): boolean {
  game.phaseTurns++;
  if (game.phaseTurns === game.players.length) return false;
  game.activeSeat = nextSeat(game);
  return true;
}

function refillColonyShip(game: GamePosition): void {
  const needed = colonyRefillSize(game.players);
  game.colonyDrones = Math.min(needed, game.droneReserve);
  game.droneReserve -= game.colonyDrones;
  logEvent(game, `La Nave Coloniale imbarca ${game.colonyDrones} Droni dalla riserva.`);
  if (game.colonyDrones < needed) {
    noteEnding(game, "droneShortage", "La riserva di Droni non può ricaricare la Nave Coloniale. La partita termina a fine round.");
  }
}

function unloadFullShips(game: GamePosition): void {
  const full = game.ships.filter((ship) => ship.loaded === ship.capacity);
  for (const ship of full) {
    ship.loaded = 0;
    ship.resource = null;
  }
  if (full.length) logEvent(game, "I Cargo pieni scaricano le risorse nella riserva comune.");
}

function completeAction(game: GamePosition): void {
  if (game.phase === "explore") game.explorerDrewExtra = false;
  const marketFull = game.phase === "trade" && game.market.length === MARKET_CAPACITY;
  if (!marketFull && advancePhasePlayer(game)) return;
  switch (game.phase) {
    case "explore":
      game.discardedSectors.push(...game.offer);
      game.offer = [];
      refillOffer(game);
      break;
    case "recruit":
      refillColonyShip(game);
      break;
    case "trade":
      if (marketFull) {
        game.market = [];
        logEvent(game, "Il Mercato Galattico si svuota.");
      }
      break;
    case "warehouse":
      unloadFullShips(game);
      break;
  }
  finishRole(game);
}

function distributeDrones(game: GamePosition, takeExtra: boolean): void {
  const seat = game.roleOwnerSeat!;
  const owner = game.players[seat]!;
  if (takeExtra && game.droneReserve > 0) {
    game.droneReserve--;
    owner.parkingDrones++;
    logEvent(game, `${owner.name} riceve un Drone per il privilegio del Reclutatore.`, owner.id, { roleBenefit: "+1 Drone dalla riserva" });
  }
  for (let offset = 0; offset < game.colonyDrones; offset++) {
    game.players[(seat + offset) % game.players.length]!.parkingDrones++;
  }
  logEvent(game, `La Nave Coloniale distribuisce ${game.colonyDrones} Droni.`);
  game.colonyDrones = 0;
}

function confirmSimultaneousAction(game: GamePosition, player: PlayerBoard, conclude: (position: GamePosition) => void): void {
  const turns = simultaneousTurns(game);
  if (!turns) {
    completeAction(game);
    return;
  }
  delete turns[player.id];
  if (Object.keys(turns).length === 0) {
    conclude(game);
    finishRole(game);
  } else if (game.players[game.activeSeat!]?.id === player.id) {
    game.activeSeat = game.players.findIndex(({ id }) => canAct(game, id));
  }
}

function awardProductionBonus(game: GamePosition, player: PlayerBoard, resource: Resource): void {
  player.goods[resource]++;
  logEvent(game, `${player.name} ottiene 1 ${RESOURCE_NAMES[resource]} extra (Privilegio del Produttore).`, player.id, {
    roleBenefit: `+1 ${RESOURCE_NAMES[resource]} extra`,
  });
}

function finishProduction(game: GamePosition): void {
  const available = availableGoods(game.players, game.market, game.ships, game.supply?.goods);
  const choices = game.producerPrivilegeChoices.filter((resource) => available[resource] > 0);
  game.producerPrivilegeChoices = [];
  game.productionChoices = choices;
  if (choices.length > 0) {
    game.phase = "produceBonus";
    game.activeSeat = game.roleOwnerSeat;
    game.productionBonuses = ["privilege"];
    return;
  }
  closeProduction(game);
}

function closeProduction(game: GamePosition): void {
  game.productionChoices = [];
  game.productionBonuses = [];
  finishRole(game);
}

export function getAvailableProduction(game: GamePosition, player: PlayerBoard): Inventory {
  const output = getProduction(player);
  const available = availableGoods(game.players, game.market, game.ships, game.supply?.goods);
  for (const resource of RESOURCE_IDS) output[resource] = Math.min(output[resource], available[resource]);
  return output;
}

function continueProduction(game: GamePosition): void {
  game.phase = "produce";
  game.productionChoices = [];
  game.productionBonuses = [];
  do {
    const player = game.players[game.activeSeat!]!;
    const output = getAvailableProduction(game, player);
    if (RESOURCE_IDS.some((resource) => output[resource] > 0)) return;
  } while (advancePhasePlayer(game));
  finishProduction(game);
}

function finishProductionTurn(game: GamePosition): void {
  if (advancePhasePlayer(game)) continueProduction(game);
  else finishProduction(game);
}

function produceGoods(game: GamePosition, player: PlayerBoard): void {
  const output = getAvailableProduction(game, player);
  const produced = RESOURCE_IDS.filter((resource) => output[resource] > 0);
  for (const resource of produced) player.goods[resource] += output[resource];
  const list = produced.map((resource) => `${output[resource]} ${RESOURCE_NAMES[resource]}`);
  logEvent(game, `${player.name} produce ${list.join(", ")}.`, player.id);
  if (isRoleOwner(game, player)) game.producerPrivilegeChoices = produced;
  if (produced.length >= 2 && hasActiveEffect(player, "productionBonus")) {
    game.phase = "produceBonus";
    game.productionChoices = produced;
    game.productionBonuses = ["laboratory"];
    return;
  }
  finishProductionTurn(game);
}

function beginWarehouse(game: GamePosition): void {
  game.phase = "warehouse";
  game.activeSeat = game.roleOwnerSeat;
  game.phaseTurns = 0;
  game.warehouseTurns = Object.fromEntries(game.players.map(({ id }) => [id, game.revision]));
  game.shippingPrivilegeAvailable = false;
  logEvent(game, "Le gilde sistemano le risorse rimaste. I Cargo pieni scaricheranno alla fine della fase.");
}

function continueCargo(game: GamePosition): void {
  while (game.cargoPasses < game.players.length) {
    const player = game.players[game.activeSeat!]!;
    if (cargoMoves(game, player).some((move) => move.kind !== "pass")) return;
    game.cargoPasses++;
    game.activeSeat = nextSeat(game);
  }
  beginWarehouse(game);
}

export function updateSavedGame(game: GamePosition): boolean {
  const missingBuildings = BUILDING_IDS.filter((id) => !Object.hasOwn(game.buildingStock, id));
  for (const id of missingBuildings) game.buildingStock[id] = getBuildingStock(id, game.playerCount);
  let adjustedStaff = false;
  for (const player of game.players) {
    for (const tile of player.buildings) {
      const capacity = BUILDINGS[tile.id].maxDrones;
      if (tile.drones <= capacity) continue;
      player.parkingDrones += tile.drones - capacity;
      tile.drones = capacity;
      adjustedStaff = true;
    }
  }
  const legacyExploration = game.sectorShuffleSeed === undefined;
  const activeWarehouseSeat = game.phase === "warehouse" && !game.warehouseTurns ? game.activeSeat : null;
  const fullMarket = game.phase === "trade" && game.market.length === MARKET_CAPACITY;
  if (!legacyExploration && missingBuildings.length === 0 && !adjustedStaff && activeWarehouseSeat === null && !fullMarket) return false;
  game.revision++;
  if (fullMarket) completeAction(game);
  if (activeWarehouseSeat !== null) {
    game.warehouseTurns = Object.fromEntries(Array.from({ length: game.players.length - game.phaseTurns }, (_, offset) =>
      [game.players[(activeWarehouseSeat + offset) % game.players.length]!.id, game.revision]));
  }
  if (!legacyExploration) return true;
  game.sectorShuffleSeed = game.revision >>> 0;
  game.explorerDrewExtra = false;
  game.privateShipments = [];
  game.producerPrivilegeChoices = [];
  if (game.phase !== "explore" && game.offer.length === 0 && game.phase !== "finished") refillOffer(game);
  for (const event of game.events) {
    event.message = event.message.replace(/( spedisce .+) e ottiene \d+ VP\.$/, "$1.");
  }
  if (game.phase !== "produceBonus" || game.activeSeat === null || game.productionChoices.length === 0) return true;
  const player = game.players[game.activeSeat]!;
  if (game.productionBonuses.includes("privilege")) game.producerPrivilegeChoices = game.productionChoices;
  if (game.productionBonuses.includes("laboratory")) player.credits += researchCredits(game.productionChoices.length);
  game.productionChoices = [];
  game.productionBonuses = [];
  finishProductionTurn(game);
  return true;
}

function beginRole(game: GamePosition, player: PlayerBoard, id: RoleId, waiveBonus = false): void {
  game.pendingRole = null;
  const card = game.roles.find((role) => role.id === id)!;
  const payout = card.credits;
  player.credits += payout;
  card.credits = 0;
  card.chosenBy = player.id;
  game.rolePicks++;
  game.activeRole = id;
  game.roleOwnerSeat = game.activeSeat;
  const cardReward = `${payout} ${payout === 1 ? "Credito" : "Crediti"} dalla carta`;
  const payoutText = payout > 0 ? ` e incassa ${cardReward}` : "";
  logEvent(game, `${player.name} sceglie ${ROLE_NAMES[id]}${payoutText}.`, player.id, {
    roleChoice: true, ...(payout > 0 ? { roleBenefit: `+${cardReward}` } : {}),
  });

  switch (id) {
    case "explorer":
      game.phase = "explore";
      if (!waiveBonus && hasActiveEffect(player, "explorerIncome")) {
        player.credits++;
        logEvent(game, `${player.name} incassa 1 Credito dal Modulo Sviluppo.`, player.id, { roleBenefit: "+1 Credito · Modulo Sviluppo" });
      }
      game.explorerDrewExtra = false;
      break;
    case "engineer":
      game.phase = "build";
      break;
    case "recruiter":
      game.phase = "recruit";
      game.recruitmentPrivilegePending = true;
      break;
    case "producer":
      game.producerPrivilegeChoices = [];
      continueProduction(game);
      break;
    case "merchant":
      game.phase = "trade";
      break;
    case "commander":
      game.phase = "ship";
      game.shippingPrivilegeAvailable = true;
      game.privateShipments = [];
      continueCargo(game);
      break;
    case "researcher-1":
    case "researcher-2":
      if (!waiveBonus) {
        player.credits++;
        logEvent(game, `${player.name} incassa 1 Credito per il privilegio del Ricercatore.`, player.id, { roleBenefit: "+1 Credito · Ricercatore" });
      }
      finishRole(game);
      break;
  }
}

function takeDrone(game: GamePosition): string {
  if (game.droneReserve > 0) {
    game.droneReserve--;
    return "dalla riserva";
  }
  game.colonyDrones--;
  return "dalla Nave Coloniale";
}

function placeSector(game: GamePosition, player: PlayerBoard, kind: SectorKind, slot: number, staff = false): void {
  player.sectors.push({ kind, slot, drones: staff ? 1 : 0 });
  recordMotion(game, player, { kind: "sectorPlaced", slot });
  const name = kind === "mine" ? "una Miniera" : `un settore ${RESOURCE_NAMES[kind]}`;
  const staffText = staff ? ` e assegna un Drone ${takeDrone(game)}` : "";
  const roleBenefit = kind === "mine" && isRoleOwner(game, player) ? "Miniera al posto del Settore" : undefined;
  logEvent(game, `${player.name} piazza ${name}${staffText}.`, player.id, roleBenefit ? { roleBenefit } : {});
}

function construct(game: GamePosition, player: PlayerBoard, move: Extract<GameMove, { kind: "build" }>): void {
  const cost = getBuildingCost(game, player, move.building, move.waiveBonus, move.mineDiscount);
  const roleDiscount = getBuildingCost(game, player, move.building, true, move.mineDiscount) - cost;
  game.buildingStock[move.building]--;
  player.credits -= cost;
  if (move.positions) {
    const positions = move.positions;
    player.buildings.forEach((tile, index) => { tile.slot = positions[index]!; });
    logEvent(game, `${player.name} riordina le Strutture per liberare due slot adiacenti.`, player.id);
  }
  player.buildings.push({ id: move.building, slot: move.slot, drones: move.staff ? 1 : 0 });
  recordMotion(game, player, { kind: "buildingPlaced", slot: move.slot });
  const staffText = move.staff ? ` e assegna un Drone ${takeDrone(game)}` : "";
  logEvent(game, `${player.name} costruisce ${BUILDINGS[move.building].name} per ${cost} Crediti${staffText}.`, player.id,
    roleDiscount > 0 ? { roleBenefit: `−${roleDiscount} Credito sul costo` } : {});
  if (getOccupiedBuildingSlots(player).size === BOARD_SLOTS) {
    noteEnding(game, "buildingBoardFull", `${player.name} ha occupato tutti gli slot Struttura. La partita termina a fine round.`);
  }
  completeAction(game);
}

function moveDrone(player: PlayerBoard, from: DroneLocation, to: DroneLocation): void {
  const spots = getDroneSpots(player);
  const source = spots.find(({ location }) => location === from)!;
  const destination = spots.find(({ location }) => location === to)!;
  if (source.tile) source.tile.drones--;
  else player.parkingDrones--;
  if (destination.tile) destination.tile.drones++;
  else player.parkingDrones++;
}

/** Proietta un trasferimento già validato senza modificare la plancia corrente. */
function droneLocationLabel(location: DroneLocation): string {
  if (location === "parking") return "Parcheggio";
  const [kind, slot] = location.split(":");
  return `${kind === "sector" ? "Settore" : "Struttura"} ${Number(slot) + 1}`;
}

export function previewDroneTransfer(player: PlayerBoard, move: Extract<GameMove, { kind: "transferDrone" }>): PlayerBoard {
  const projected = structuredClone(player);
  moveDrone(projected, move.from, move.to);
  return projected;
}

function shipGoods(game: GamePosition, player: PlayerBoard, resource: Resource, waiver: PayoutWaiver, ship?: CargoShip): void {
  const amount = ship ? getCargoLoad(game, player, resource, ship) : player.goods[resource];
  player.goods[resource] -= amount;
  const prestige = amount + getShippingBonus(game, player, waiver);
  const roleBonus = game.shippingPrivilegeAvailable && isRoleOwner(game, player) ? payoutAmount(["commander"], waiver) : 0;
  if (ship) {
    ship.resource = resource;
    ship.loaded += amount;
    recordMotion(game, player, { kind: "cargoLoaded", shipId: ship.id, resource, amount, loaded: ship.loaded });
  } else game.privateShipments.push(player.id);
  if (game.shippingPrivilegeAvailable && isRoleOwner(game, player)) game.shippingPrivilegeAvailable = false;
  const destination = ship ? `sulla Nave Cargo ${ship.id + 1}` : "con una spedizione privata";
  logEvent(game, `${player.name} spedisce ${amount} ${RESOURCE_NAMES[resource]} ${destination}.`, player.id,
    roleBonus > 0 ? { roleBenefit: `+${roleBonus} VP · prima spedizione` } : {});
  awardPrestige(game, player, prestige);
  game.cargoPasses = 0;
  game.activeSeat = nextSeat(game);
  continueCargo(game);
}

function storeGoods(game: GamePosition, player: PlayerBoard, keepTypes: readonly Resource[], keepOne: Resource | null): void {
  let discarded = 0;
  for (const resource of RESOURCE_IDS) {
    if (keepTypes.includes(resource)) continue;
    const kept = resource === keepOne ? 1 : 0;
    discarded += player.goods[resource] - kept;
    player.goods[resource] = kept;
  }
  const detail = discarded > 0 ? ` e scarta ${discarded} unità di risorsa` : "";
  logEvent(game, `${player.name} conferma il magazzino${detail}.`, player.id);
  confirmSimultaneousAction(game, player, unloadFullShips);
}

export function finalBuildingBonus(player: PlayerBoard, effect: BuildingEffect): number {
  switch (effect.kind) {
    case "scoreDrones":
      return Math.floor(getDroneSpots(player).reduce((total, spot) => total + spot.count, 0) / 3);
    case "scoreProduction":
      return player.buildings.reduce((total, tile) => {
        const definition = BUILDINGS[tile.id];
        if (definition.effect.kind !== "production") return total;
        return total + (definition.maxDrones > 1 ? 2 : 1);
      }, 0);
    case "scoreMonument":
      return player.buildings.filter(({ id }) => BUILDINGS[id].effect.kind !== "production").length;
    case "scoreShipping":
      return Math.floor(player.prestige / 4);
    case "scoreSectors":
      return customsPrestige(player.sectors.length);
    default:
      return 0;
  }
}

export function calculateFinalResults(game: GamePosition): FinalResult[] {
  const results = game.players.map((player): FinalResult => {
    const buildingPrestige = player.buildings.reduce((sum, tile) => sum + BUILDINGS[tile.id].prestige, 0);
    const bonusPrestige = activeEffects(player).reduce((sum, effect) => sum + finalBuildingBonus(player, effect), 0);
    return {
      playerId: player.id, rank: 0, shippingPrestige: player.prestige, buildingPrestige, bonusPrestige,
      totalPrestige: player.prestige + buildingPrestige + bonusPrestige,
      tiebreaker: player.credits + RESOURCE_IDS.reduce((sum, resource) => sum + player.goods[resource], 0),
    };
  });
  results.sort((left, right) => right.totalPrestige - left.totalPrestige || right.tiebreaker - left.tiebreaker);
  results.forEach((result, index) => {
    const previous = results[index - 1];
    const tied = previous && result.totalPrestige === previous.totalPrestige && result.tiebreaker === previous.tiebreaker;
    result.rank = tied ? previous.rank : index + 1;
  });
  return results;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matchesMove(input: Record<string, unknown>, candidate: GameMove, fieldCount: number): boolean {
  if (input.kind !== candidate.kind) return false;
  const fields: [string, unknown][] = Object.entries(candidate);
  if (fieldCount !== fields.length) return false;
  return fields.every(([key, value]) => {
    if (!Object.hasOwn(input, key)) return false;
    const supplied = input[key];
    if (Array.isArray(value)) {
      // I tipi del magazzino formano un insieme. La UI può inviarli in qualsiasi ordine.
      return Array.isArray(supplied) && supplied.length === value.length && value.every((item) => supplied.includes(item));
    }
    return supplied === value;
  });
}

/** PlayerId viene dalla sessione autenticata della stanza, revision dal client. */
export function applyMove(game: GamePosition, playerId: string, request: unknown): ApplyMoveResult {
  if (game.phase === "finished") return { ok: false, error: "gameFinished" };
  if (!canAct(game, playerId)) return { ok: false, error: "notYourTurn" };
  if (!isRecord(request) || !Object.hasOwn(request, "revision") || !isRecord(request.move) || !Object.hasOwn(request, "move")) {
    return { ok: false, error: "illegalMove" };
  }
  if (request.revision !== turnRevision(game, playerId)) return { ok: false, error: "staleRevision" };
  const { positions, ...requested } = request.move;
  const fieldCount = Object.keys(requested).length;
  let move = getLegalMoves(game, playerId).find((candidate) => matchesMove(requested, candidate, fieldCount));
  if (!move) return { ok: false, error: "illegalMove" };
  if (move.kind === "build" && move.rearrange) {
    const buildings = game.players.find(({ id }) => id === playerId)!.buildings;
    if (!validBuildingArrangement(buildings, positions, move.slot)) return { ok: false, error: "illegalMove" };
    move = { ...move, positions };
  } else if (Object.hasOwn(request.move, "positions")) return { ok: false, error: "illegalMove" };

  const position = structuredClone(game);
  position.revision++;
  applyLegalMove(position, position.players.find(({ id }) => id === playerId)!, move);
  return { ok: true, position };
}

function applyLegalMove(game: GamePosition, player: PlayerBoard, move: GameMove): void {
  switch (move.kind) {
    case "chooseRole":
      if (player.isBot) beginRole(game, player, move.role);
      else game.pendingRole = move.role;
      break;
    case "confirmRole":
      beginRole(game, player, game.pendingRole!, move.waiveBonus);
      break;
    case "cancelRole":
      game.pendingRole = null;
      break;
    case "exploreOffer": {
      const [kind] = game.offer.splice(move.index, 1);
      placeSector(game, player, kind!, move.slot, move.staff);
      completeAction(game);
      break;
    }
    case "exploreMine":
      game.minesRemaining--;
      placeSector(game, player, "mine", move.slot, move.staff);
      completeAction(game);
      break;
    case "exploreDeck":
      recycleSectors(game);
      placeSector(game, player, game.sectorDeck.shift()!, move.slot);
      game.explorerDrewExtra = true;
      if (player.sectors.length === BOARD_SLOTS) completeAction(game);
      break;
    case "build":
      construct(game, player, move);
      break;
    case "recruitPrivilege":
      delete game.recruitmentPrivilegePending;
      distributeDrones(game, move.take);
      if (!game.recruitmentInTurnOrder && !game.recruitmentOrderRequested) {
        game.recruitmentTurns = Object.fromEntries(game.players.map(({ id }) => [id, game.revision]));
      }
      break;
    case "transferDrone":
      moveDrone(player, move.from, move.to);
      if (game.recruitmentTurns) game.recruitmentTurns[player.id] = game.revision;
      recordMotion(game, player, { kind: "droneTransferred", from: move.from, to: move.to });
      logEvent(game, `${player.name} sposta un Drone da ${droneLocationLabel(move.from)} a ${droneLocationLabel(move.to)}.`, player.id);
      break;
    case "finishRecruitment":
      logEvent(game, `${player.name} conferma l’assegnazione dei Droni.`, player.id);
      confirmSimultaneousAction(game, player, refillColonyShip);
      break;
    case "produce":
      produceGoods(game, player);
      break;
    case "productionBonus":
      awardProductionBonus(game, player, move.resource);
      closeProduction(game);
      break;
    case "laboratoryBonus": {
      if (move.take) {
        const credits = researchCredits(game.productionChoices.length);
        player.credits += credits;
        logEvent(game, `${player.name} incassa ${credits} Crediti dal Laboratorio Ricerca.`, player.id);
      }
      game.productionChoices = [];
      game.productionBonuses = [];
      finishProductionTurn(game);
      break;
    }
    case "sell": {
      const income = getTradeIncome(game, player, move.resource, move);
      const roleBonus = isRoleOwner(game, player) ? payoutAmount(["merchant"], move) : 0;
      player.goods[move.resource]--;
      player.credits += income;
      game.market.push(move.resource);
      logEvent(game, `${player.name} vende 1 ${RESOURCE_NAMES[move.resource]} per ${income} Crediti.`, player.id,
        roleBonus > 0 ? { roleBenefit: `+${roleBonus} Credito sulla vendita` } : {});
      completeAction(game);
      break;
    }
    case "loadCargo":
      shipGoods(game, player, move.resource, move, game.ships.find(({ id }) => id === move.shipId)!);
      break;
    case "shipPrivate":
      shipGoods(game, player, move.resource, move);
      break;
    case "store":
      storeGoods(game, player, move.keepTypes, move.keepOne);
      break;
    case "pass":
      if (game.phase === "produce") {
        logEvent(game, `${player.name} rinuncia alla produzione base.`, player.id);
        finishProductionTurn(game);
      } else if (game.phase === "produceBonus") {
        closeProduction(game);
      } else if (game.phase === "ship") {
        logEvent(game, `${player.name} passa il turno di spedizione.`, player.id);
        game.cargoPasses++;
        game.activeSeat = nextSeat(game);
        continueCargo(game);
      } else {
        logEvent(game, `${player.name} passa.`, player.id);
        completeAction(game);
      }
      break;
  }
}
