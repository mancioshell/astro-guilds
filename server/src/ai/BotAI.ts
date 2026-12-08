import { BUILDING_IDS, BUILDINGS, planBuildingArrangement, researchCredits } from "../../../shared/buildings.js";
import {
  BOARD_COLUMNS, BOARD_ROWS, BOARD_SLOTS, MARKET_VALUES, PLAYER_COUNT_RULES, RESOURCE_IDS, SECTOR_SUPPLY, availableGoods,
  type GameMove, type PlayerBoard, type Resource, type RoleId, type SectorKind,
} from "../../../shared/types.js";
import {
  applyMove, finalBuildingBonus, getBuildingCost, getCargoLoad, getLegalMoves, getOccupiedBuildingSlots,
  getProduction, getShippingBonus, getTradeIncome, previewDroneTransfer, turnRevision, type GamePosition,
} from "../logic/RulesEngine.js";

type Transfer = Extract<GameMove, { kind: "transferDrone" }>;
type BuildMove = Extract<GameMove, { kind: "build" }>;
type StorageMove = Extract<GameMove, { kind: "store" }>;
type ShippingMove = Extract<GameMove, { kind: "loadCargo" | "shipPrivate" | "pass" }>;

interface Evaluation {
  game: GamePosition;
  player: PlayerBoard;
  progress: number;
  credit: number;
  baseline: number;
}

const EPSILON = 0.0001;

function progressOf(game: GamePosition): number {
  if (game.endReasons.length > 0) return 1;
  const scale = PLAYER_COUNT_RULES[game.playerCount];
  return Math.max(
    1 - game.prestigeReserve / scale.prestigeReserve,
    1 - game.droneReserve / scale.droneReserve,
    ...game.players.map((player) => getOccupiedBuildingSlots(player).size / BOARD_SLOTS),
  );
}

function goodsValue(game: GamePosition, resource: Resource): number {
  const matching = game.ships.find((ship) => ship.resource === resource);
  const shippable = matching ? matching.loaded < matching.capacity : game.ships.some((ship) => ship.resource === null);
  return 0.68 + (shippable ? 0.42 : 0) + MARKET_VALUES[resource] * 0.11;
}

function staffedValue(game: GamePosition, player: PlayerBoard, progress: number): number {
  const production = getProduction(player);
  const types = RESOURCE_IDS.filter((resource) => production[resource] > 0).length;
  let longTerm = types * 0.3;
  for (const resource of RESOURCE_IDS) longTerm += production[resource] * goodsValue(game, resource) * 1.65;

  const activeMines = player.sectors.filter((tile) => tile.kind === "mine" && tile.drones > 0).length;
  longTerm += Math.min(activeMines, 4) * (player.buildings.length >= 8 ? 0.62 : 0.89);

  // Premia anche una coppia quasi attiva: un Drone può completarla al prossimo trasferimento.
  for (const resource of RESOURCE_IDS) {
    if (resource === "energy") continue;
    const sectors = player.sectors.filter((tile) => tile.kind === resource);
    const factories = player.buildings.filter((tile) => {
      const effect = BUILDINGS[tile.id].effect;
      return effect.kind === "production" && effect.resource === resource;
    });
    const activeSectors = sectors.filter((tile) => tile.drones > 0).length;
    const activeProcessors = factories.reduce((sum, tile) => sum + tile.drones, 0);
    const maxProcessors = factories.reduce((sum, tile) => sum + BUILDINGS[tile.id].maxDrones, 0);
    longTerm += Math.min(sectors.length, maxProcessors) * goodsValue(game, resource) * 0.36;
    longTerm += Math.max(0, Math.min(activeSectors, maxProcessors) - production[resource]) * 0.24;
    longTerm += Math.max(0, Math.min(sectors.length, activeProcessors) - production[resource]) * 0.26;
  }

  let bonusPoints = 0;
  let points = 0;
  for (const tile of player.buildings) {
    const { effect, prestige } = BUILDINGS[tile.id];
    points += prestige;
    if (tile.drones === 0) continue;
    switch (effect.kind) {
      case "tradeBonus": longTerm += effect.credits * (0.32 + types * 0.19); break;
      case "tradeDuplicates": longTerm += 0.32 + types * 0.15; break;
      case "staffNewBuilding": longTerm += Math.max(0.25, 1.32 - player.buildings.length * 0.13); break;
      case "staffExploration": longTerm += Math.max(0, 0.95 - player.sectors.length * 0.07); break;
      case "explorerIncome": longTerm += Math.max(0.15, 0.85 - player.sectors.length * 0.055); break;
      case "advancedExploration": longTerm += Math.max(0.12, 0.68 - player.sectors.length * 0.045); break;
      case "exploreMines": longTerm += game.minesRemaining > 0 ? 0.45 : 0; break;
      case "warehouse": longTerm += effect.types * (0.37 + types * 0.10); break;
      case "productionBonus": longTerm += types >= 2 ? 1.45 : 0.20; break;
      case "shippingBonus": longTerm += 0.55 + types * 0.35; break;
      case "privateShipping": longTerm += 0.48 + types * 0.49; break;
      case "scoreDrones":
      case "scoreProduction":
      case "scoreMonument":
      case "scoreShipping":
      case "scoreSectors":
        bonusPoints += finalBuildingBonus(player, effect);
        break;
    }
  }

  return (points + bonusPoints) * (0.5 + 0.65 * progress) + longTerm * (1.38 - progress * 1.25);
}

function wideSites(occupied: Set<number>): number {
  let pairs = 0;
  for (let row = 0; row < BOARD_ROWS; row++) {
    let remaining = 0;
    for (let col = 0; col < BOARD_COLUMNS; col++) {
      if (occupied.has(row * BOARD_COLUMNS + col)) remaining = 0;
      else if (++remaining === 2) {
        pairs++;
        remaining = 0;
      }
    }
  }
  return pairs;
}

function canPickLater(game: GamePosition, role: RoleId): boolean {
  const picks = game.rolePicks + Number(game.phase === "roleSelection");
  return picks < game.playerCount * PLAYER_COUNT_RULES[game.playerCount].rolePicksPerPlayer
    && game.roles.some(({ id, chosenBy }) => id === role && chosenBy === null);
}

function scoreBuild(context: Evaluation, move: BuildMove, basePairs: number): number {
  const { game, player, credit, progress, baseline } = context;
  const cost = getBuildingCost(game, player, move.building, move.waiveBonus, move.mineDiscount);
  const projected = {
    ...player,
    buildings: [...player.buildings.map((tile, index) => ({ ...tile, slot: move.positions?.[index] ?? tile.slot })),
      { id: move.building, slot: move.slot, drones: move.staff ? 1 : 0 }],
  };
  const occupied = getOccupiedBuildingSlots(projected);
  let gain = staffedValue(game, projected, progress) - baseline;
  const canStaffLater = game.endReasons.length === 0 || canPickLater(game, "recruiter");
  if (!move.staff && canStaffLater) {
    const tile = projected.buildings.at(-1)!;
    tile.drones = 1;
    const staffed = staffedValue(game, projected, progress) - baseline;
    gain += Math.max(0, staffed - gain) * (player.parkingDrones > 0 ? 0.74 : 0.55);
  }
  const keepsOptions = (wideSites(occupied) - basePairs) * 0.18;
  const liquidity = player.credits - cost <= 1 && cost >= 1 ? (1 - progress) * 0.47 : 0;
  const closeOut = occupied.size === BOARD_SLOTS ? 1.0 : 0;
  return gain + keepsOptions + closeOut - cost * credit - liquidity + (move.staff ? 0.3 : 0);
}

function recruitmentValue(game: GamePosition, board: PlayerBoard, owner: boolean, progress: number): number {
  const guilds = game.players.length;
  const roleOwner = game.activeSeat!;
  const distance = (game.players.findIndex(({ id }) => id === board.id) - roleOwner + guilds) % guilds;
  const arrivals = Math.floor(game.colonyDrones / guilds) + Number(distance < game.colonyDrones % guilds)
    + Number(owner && game.droneReserve > 0);
  const visibleBoard = { ...board, prestige: owner ? board.prestige : 0 };
  const baseline = staffedValue(game, visibleBoard, progress);
  let projected = { ...visibleBoard, parkingDrones: board.parkingDrones + arrivals };
  let current = staffedValue(game, projected, progress);
  while (projected.parkingDrones > 0) {
    let best: PlayerBoard | undefined;
    let bestValue = -Infinity;
    const vacancies = [
      ...projected.sectors.filter(({ drones }) => drones === 0).map(({ slot }) => `sector:${slot}` as const),
      ...projected.buildings.filter(({ id, drones }) => drones < BUILDINGS[id].maxDrones).map(({ slot }) => `building:${slot}` as const),
    ];
    for (const to of vacancies) {
      const next = previewDroneTransfer(projected, { kind: "transferDrone", from: "parking", to });
      const score = staffedValue(game, next, progress);
      if (score <= bestValue) continue;
      best = next;
      bestValue = score;
    }
    if (!best) break;
    projected = best;
    current = bestValue;
  }
  const assigned = board.parkingDrones + arrivals - projected.parkingDrones;
  return Math.max(0, current - baseline) * 0.72 + assigned * (0.32 - progress * 0.23);
}

function sectorValue(game: GamePosition, player: PlayerBoard, kind: SectorKind): number {
  if (kind === "mine") {
    const mines = player.sectors.filter((tile) => tile.kind === "mine").length;
    return Math.max(0.22, 1.9 - mines * 0.6) * (1.2 - progressOf(game) * 0.64);
  }
  const existing = player.sectors.filter((tile) => tile.kind === kind).length;
  const capacity = player.buildings.reduce((sum, { id }) => {
    const { effect, maxDrones } = BUILDINGS[id];
    return sum + (effect.kind === "production" && effect.resource === kind ? maxDrones : 0);
  }, 0);
  if (kind === "energy") return 1.55 / (1 + existing * 0.42);
  const processingReady = capacity > existing ? 1.6 : 0;
  return 0.35 + (processingReady + goodsValue(game, kind) * 0.59) / (1 + existing * 0.5);
}

/** Usa solo le quantità deducibili dalle tessere pubbliche, senza leggere l'ordine del mazzo. */
function expectedSectorValue(game: GamePosition, player: PlayerBoard): number {
  if (game.sectorDeck.length === 0) {
    const discards = game.discardedSectors;
    return discards.length > 0 ? discards.reduce((sum, resource) => sum + sectorValue(game, player, resource), 0) / discards.length : 0;
  }
  const remaining = { ...(game.supply?.sectors ?? SECTOR_SUPPLY) };
  for (const tile of [...game.offer, ...game.discardedSectors]) remaining[tile]--;
  for (const board of game.players) {
    for (const tile of board.sectors) remaining[tile.kind]--;
  }
  return RESOURCE_IDS.reduce((sum, resource) => sum + remaining[resource] * sectorValue(game, player, resource), 0)
    / game.sectorDeck.length;
}

function cargoAmount(game: GamePosition, player: PlayerBoard, move: ShippingMove): number {
  if (move.kind === "pass") return 0;
  if (move.kind === "shipPrivate") return player.goods[move.resource];
  return getCargoLoad(game, player, move.resource, game.ships.find(({ id }) => id === move.shipId)!);
}

function cargoPriority(game: GamePosition, player: PlayerBoard, move: ShippingMove): number {
  if (move.kind === "pass") return 0;
  const amount = cargoAmount(game, player, move);
  const bonus = getShippingBonus(game, player, move);
  if (move.kind === "shipPrivate") return amount + bonus + 0.04;
  const ship = game.ships.find(({ id }) => id === move.shipId)!;
  const contested = game.players.reduce((sum, board) => sum + (board.id === player.id ? 0 : board.goods[move.resource]), 0);
  return amount + bonus + Math.min(contested, amount) * 0.22 - Math.min(contested, ship.capacity - ship.loaded - amount) * 0.12;
}

function projectMove(game: GamePosition, playerId: string, move: GameMove): GamePosition {
  const result = applyMove(game, playerId, { revision: turnRevision(game, playerId), move });
  return result.ok ? result.position : game;
}

function projectRole(game: GamePosition, playerId: string, role: RoleId): GamePosition {
  const next = projectMove({ ...game, events: [], motions: [] }, playerId, { kind: "chooseRole", role });
  return next.pendingRole === role ? projectMove(next, playerId, { kind: "confirmRole" }) : next;
}

function projectShipping(game: GamePosition): GamePosition {
  while (game.phase === "ship") {
    const actor = game.players[game.activeSeat!]!;
    let best: ShippingMove = { kind: "pass" };
    let priority = -Infinity;
    for (const move of getLegalMoves(game, actor.id)) {
      if (move.kind !== "pass" && move.kind !== "loadCargo" && move.kind !== "shipPrivate") continue;
      if (move.kind !== "pass" && (move.waiveBonus || move.waiveBonuses)) continue;
      const score = cargoPriority(game, actor, move);
      if (score <= priority) continue;
      best = move;
      priority = score;
    }
    const next = projectMove(game, actor.id, best);
    if (next === game) break;
    game = next;
  }
  return game;
}

function shippingGain(initial: GamePosition, projected: GamePosition, playerId: string): number {
  let own = 0;
  let rival = 0;
  for (const [seat, player] of initial.players.entries()) {
    // Only the change from these public shipments matters, not anyone's hidden score.
    const gain = projected.players[seat]!.prestige - player.prestige;
    if (player.id === playerId) own = gain;
    else rival = Math.max(rival, gain);
  }
  return own - rival * (initial.playerCount === 2 ? 0.72 : 0.48);
}

function commanderValue(game: GamePosition, player: PlayerBoard): number {
  return shippingGain(game, projectShipping(projectRole(game, player.id, "commander")), player.id);
}

function saleValue(game: GamePosition, player: PlayerBoard, move: Extract<GameMove, { kind: "sell" }>, credit: number): number {
  const inventoryCost = player.goods[move.resource] > 1 ? 0.35 : 0.55;
  return getTradeIncome(game, player, move.resource, move) * credit - goodsValue(game, move.resource) * inventoryCost;
}

function merchantValue(context: Evaluation, rivalry: number): number {
  const { player, credit, progress } = context;
  let projected = projectRole(context.game, player.id, "merchant");
  let own = 0;
  let rival = 0;
  while (projected.phase === "trade") {
    const actor = projected.players[projected.activeSeat!]!;
    const actorCredit = actor.id === player.id ? credit : creditValue(projected, actor, progress);
    let best: GameMove = { kind: "pass" };
    let value = 0;
    for (const move of getLegalMoves(projected, actor.id)) {
      if (move.kind !== "sell" || move.waiveBonus || move.waiveBonuses) continue;
      const score = saleValue(projected, actor, move, actorCredit);
      if (score <= value) continue;
      value = score;
      best = move;
    }
    if (actor.id === player.id) own = value;
    else rival = Math.max(rival, value);
    const next = projectMove(projected, actor.id, best);
    if (next === projected) break;
    projected = next;
  }
  return own - rival * rivalry;
}

function roleUtility(context: Evaluation, candidate: RoleId): number {
  const { game, player, credit, progress } = context;
  const treasure = game.roles.find(({ id }) => id === candidate)!.credits;
  const rivalry = (game.playerCount === 2 ? 0.58 : 0.31) + progress * 0.17;
  if (candidate === "commander") return commanderValue(game, player) + treasure * credit;
  if (candidate === "merchant") return merchantValue(context, rivalry) + treasure * credit;
  const supplies = candidate === "producer" ? availableGoods(game.players, game.market, game.ships, game.supply?.goods) : null;
  const value = (board: PlayerBoard, owner: boolean): number => {
    switch (candidate) {
      case "explorer": {
        if (board.sectors.length === BOARD_SLOTS) return 0;
        const shipyard = board.buildings.some((tile) => tile.drones > 0 && BUILDINGS[tile.id].effect.kind === "advancedExploration");
        const canMine = owner || board.buildings.some((tile) => tile.drones > 0 && BUILDINGS[tile.id].effect.kind === "exploreMines");
        const mine = canMine && game.minesRemaining > 0 ? sectorValue(game, board, "mine") : 0;
        const offered = Math.max(0, ...game.offer.map((resource) => sectorValue(game, board, resource)));
        const extra = shipyard && board.sectors.length < BOARD_SLOTS - 1 ? expectedSectorValue(game, board) : 0;
        return (Math.max(offered, mine) + extra) * (1.12 - 0.70 * progress);
      }
      case "engineer": {
        const seat = game.players.findIndex(({ id }) => id === board.id);
        const bidder = { ...board, credits: board.credits + (owner ? treasure : 0), prestige: owner ? board.prestige : 0 };
        const engineering = { ...game, activeRole: "engineer" as const, roleOwnerSeat: owner ? seat : null };
        const owned = new Set(board.buildings.map(({ id }) => id));
        const occupied = getOccupiedBuildingSlots(board);
        const pairs = wideSites(occupied);
        const next = { ...context, game: engineering, player: bidder, baseline: staffedValue(game, bidder, progress) };
        let best = 0;
        for (const building of BUILDING_IDS) {
          if (owned.has(building) || game.buildingStock[building] <= 0 || getBuildingCost(engineering, bidder, building) > bidder.credits) continue;
          const wide = BUILDINGS[building].slots === 2;
          if (wide && pairs === 0 && occupied.size <= BOARD_SLOTS - 2) {
            const slot = BOARD_SLOTS - 2;
            const positions = planBuildingArrangement(board.buildings, slot);
            if (positions) best = Math.max(best, scoreBuild(next, { kind: "build", building, slot, rearrange: true, positions }, pairs));
          }
          for (let slot = 0; slot < BOARD_SLOTS; slot++) {
            if (occupied.has(slot) || (wide && ((slot + 1) % BOARD_COLUMNS === 0 || occupied.has(slot + 1)))) continue;
            best = Math.max(best, scoreBuild(next, { kind: "build", building, slot }, pairs));
          }
        }
        return best;
      }
      case "recruiter": return recruitmentValue(game, board, owner, progress);
      case "producer": {
        const output = getProduction(board);
        for (const resource of RESOURCE_IDS) output[resource] = Math.min(output[resource], supplies![resource]);
        const types = RESOURCE_IDS.filter((resource) => output[resource] > 0);
        const extra = Number(owner && types.some((resource) => supplies![resource] > output[resource]))
          + (board.buildings.some((tile) => tile.drones > 0 && BUILDINGS[tile.id].effect.kind === "productionBonus") ? researchCredits(types.length) * credit : 0);
        const goods = types.reduce((sum, resource) => {
          const stocked = { ...board, goods: { ...board.goods, [resource]: board.goods[resource] + output[resource] } };
          const room = Math.max(...game.ships.map((ship) => getCargoLoad(game, stocked, resource, ship)));
          const shippable = Math.min(output[resource], Math.max(0, room - board.goods[resource]));
          return sum + (shippable + (output[resource] - shippable) * 0.45) * goodsValue(game, resource);
        }, 0);
        const timeToShip = game.endReasons.length === 0 || canPickLater(game, "commander");
        return (goods + extra) * (timeToShip ? 1 : canPickLater(game, "merchant") ? 0.30 : 0.10);
      }
      default: return owner ? credit : 0;
    }
  };

  const others = game.players.filter(({ id }) => id !== player.id);
  const rival = Math.max(0, ...others.map((board) => value(board, false)));
  return value(player, true) - rival * rivalry + treasure * credit;
}

function creditValue(game: GamePosition, player: PlayerBoard, progress: number): number {
  return game.endReasons.length > 0 ? 0.10
    : Math.max(0.18, 0.85 - progress * 0.58 - Math.max(0, player.credits - 4) * 0.045);
}

function storageValue(game: GamePosition, player: PlayerBoard, move: StorageMove): number {
  return move.keepTypes.reduce((sum, resource) => sum + player.goods[resource] * goodsValue(game, resource), 0)
    + (move.keepOne ? goodsValue(game, move.keepOne) : 0);
}

export interface RankedMove {
  move: GameMove;
  score: number;
}

export function rankBotMoves(game: GamePosition, playerId: string): RankedMove[] {
  const legal = getLegalMoves(game, playerId);
  if (legal.length === 0) return [];
  const player = game.players.find(({ id }) => id === playerId)!;
  const progress = progressOf(game);
  const credit = creditValue(game, player, progress);
  const baseline = staffedValue(game, player, progress);
  const context = { game, player, progress, credit, baseline };
  const remainingPairs = wideSites(getOccupiedBuildingSlots(player));
  const mine = sectorValue(game, player, "mine");
  const expectedSector = game.phase === "explore" ? expectedSectorValue(game, player) : 0;
  const buildScores = new Map<string, number>();
  const arrangements = new Map<number, number[]>();
  const shippingScores = new Map<string, number>();

  function scoreShipping(move: ShippingMove): number {
    const fullPayout = move.kind === "loadCargo" ? { kind: move.kind, resource: move.resource, shipId: move.shipId } as const
      : move.kind === "shipPrivate" ? { kind: move.kind, resource: move.resource } as const : move;
    const key = move.kind === "loadCargo" ? `${move.resource}/${move.shipId}` : move.kind === "shipPrivate" ? move.resource : move.kind;
    let value = shippingScores.get(key);
    if (value === undefined) {
      const projected = projectMove({ ...game, events: [], motions: [] }, player.id, fullPayout);
      value = shippingGain(game, projectShipping(projected), player.id) + cargoPriority(game, player, fullPayout) * 0.12;
      shippingScores.set(key, value);
    }
    return move.kind === "pass" ? value : value - (getShippingBonus(game, player) - getShippingBonus(game, player, move));
  }

  function score(move: GameMove): number {
    switch (move.kind) {
      case "chooseRole": return roleUtility(context, move.role);
      case "confirmRole": return move.waiveBonus ? 0 : 1;
      case "exploreMine": return mine + (move.staff ? 0.8 : 0) - move.slot * 0.001;
      case "exploreDeck": return expectedSector + (player.sectors.length < BOARD_SLOTS - 1 ? 2 : 0) - move.slot * 0.001;
      case "exploreOffer": return sectorValue(game, player, game.offer[move.index]!) + (move.staff ? 0.8 : 0) - move.slot * 0.001;
      case "build": {
        // A parità di struttura, personale e coppie libere il valore strategico è identico.
        const layout = player.buildings.map((tile, index) => ({ ...tile, slot: move.positions?.[index] ?? tile.slot }));
        const occupied = getOccupiedBuildingSlots({ buildings: layout });
        occupied.add(move.slot);
        if (BUILDINGS[move.building].slots === 2) occupied.add(move.slot + 1);
        const key = `${move.building}/${Boolean(move.staff)}/${Boolean(move.waiveBonus)}/${move.mineDiscount ?? ""}/${wideSites(occupied)}`;
        const value = buildScores.get(key) ?? scoreBuild(context, move, remainingPairs);
        buildScores.set(key, value);
        return value - move.slot * 0.001 - (move.rearrange ? 0.04 : 0);
      }
      case "transferDrone": return staffedValue(game, previewDroneTransfer(player, move), progress) - baseline;
      case "recruitPrivilege": return Number(move.take);
      case "productionBonus": return goodsValue(game, move.resource) + (player.goods[move.resource] === 1 ? 0.16 : 0);
      case "produce": return 1;
      case "laboratoryBonus": return Number(move.take);
      case "sell": return saleValue(game, player, move, credit);
      case "loadCargo":
      case "shipPrivate": return scoreShipping(move);
      case "store": return storageValue(game, player, move) - move.keepTypes.filter((resource) => player.goods[resource] === 1).length * 0.001;
      case "finishRecruitment":
      case "cancelRole": return 0;
      case "pass": return game.phase === "ship" ? scoreShipping(move) : 0;
    }
  }

  return legal.map((choice) => {
    let move = choice;
    if (choice.kind === "build" && choice.rearrange) {
      const positions = arrangements.get(choice.slot) ?? planBuildingArrangement(player.buildings, choice.slot)!;
      arrangements.set(choice.slot, positions);
      move = { ...choice, positions };
    }
    return { move, score: score(move) };
  }).sort((left, right) => right.score - left.score);
}

export type BotPlan = { playerId: string; revision: number; move: Transfer };

export class BotAI {
  constructor(private nextTransfer: BotPlan | undefined = undefined) {}

  get plan(): BotPlan | undefined { return this.nextTransfer; }

  chooseMove(game: GamePosition, playerId: string): GameMove | undefined {
    const ranked = rankBotMoves(game, playerId);
    const previous = this.nextTransfer;
    this.nextTransfer = undefined;
    if (ranked[0]?.move.kind === "recruitPrivilege") return ranked[0].move;
    if (game.phase === "recruit" && !ranked.some(({ move }) => move.kind === "finishRecruitment")) {
      return ranked.find(({ move }) => move.kind === "transferDrone" && move.from === "parking")?.move;
    }
    if (previous?.playerId === playerId && previous.revision === turnRevision(game, playerId)) {
      const step = ranked.find(({ move }) => move.kind === "transferDrone" && move.from === previous.move.from && move.to === previous.move.to);
      if (step) return step.move;
    }

    const best = ranked[0];
    if (game.phase !== "recruit" || !best || best.score > EPSILON) return best?.move;

    // Cerca una coppia di trasferimenti che migliori il risultato, poi completa il piano.
    const seat = game.players.findIndex(({ id }) => id === playerId);
    const player = game.players[seat]!;
    let bestGain = EPSILON;
    let first: Transfer | undefined;
    for (const { move, score } of ranked.slice(0, 9)) {
      if (move.kind !== "transferDrone") continue;
      const players = [...game.players];
      players[seat] = previewDroneTransfer(player, move);
      const probe = rankBotMoves({ ...game, players }, playerId)[0];
      if (probe?.move.kind === "transferDrone" && score + probe.score > bestGain) {
        bestGain = score + probe.score;
        first = move;
        this.nextTransfer = { playerId, revision: game.revision + 1, move: probe.move };
      }
    }
    return first ?? { kind: "finishRecruitment" };
  }
}
