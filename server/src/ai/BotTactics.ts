import { BUILDINGS, researchCredits } from "../../../shared/buildings.js";
import {
  MARKET_CAPACITY, MARKET_VALUES, PLAYER_COUNT_RULES, RESOURCE_IDS, availableGoods,
  type GameMove, type PlayerBoard, type Resource,
} from "../../../shared/types.js";
import { canSellResource, getCargoLoad, getLegalMoves, getProduction, getShippingBonus, getTradeIncome, type GamePosition } from "../logic/RulesEngine.js";

type ConversionRole = "merchant" | "commander";
type CargoMove = Extract<GameMove, { kind: "loadCargo" | "shipPrivate" }>;

function tradeReceipts(game: GamePosition, start: number, turns: number): number[] {
  const { players } = game;
  const trade = { ...game, market: [...game.market] };
  const revenue = players.map(() => 0);
  for (let turn = 0; turn < turns && trade.market.length < MARKET_CAPACITY; turn++) {
    const seat = (start + turn) % players.length;
    const player = players[seat]!;
    let best: Resource | undefined;
    for (const resource of RESOURCE_IDS) {
      if (!canSellResource(trade, player, resource)) continue;
      const income = getTradeIncome(trade, player, resource);
      if (income <= revenue[seat]!) continue;
      revenue[seat] = income;
      best = resource;
    }
    if (best) trade.market.push(best);
  }
  return revenue;
}

export function marketDenial(game: GamePosition, resource: Resource): number {
  const turns = game.players.length - game.phaseTurns - 1;
  if (turns <= 0) return 0;
  const next = (game.activeSeat! + 1) % game.players.length;
  const before = tradeReceipts(game, next, turns);
  const after = tradeReceipts({ ...game, market: [...game.market, resource] }, next, turns);
  return Math.max(...before) - Math.max(...after);
}

function firstCargoLoads(game: GamePosition, start: number): number[] {
  const shipping: GamePosition = {
    ...game, phase: "ship", roleOwnerSeat: start, activeSeat: start, activeRole: "commander",
    ships: game.ships.map((ship) => ({ ...ship })), privateShipments: [], shippingPrivilegeAvailable: true,
  };
  const points = game.players.map(() => 0);
  // Only the first pass determines who can claim scarce space before the producer.
  for (let turn = 0; turn < game.players.length; turn++) {
    const seat = (start + turn) % game.players.length;
    const player = game.players[seat]!;
    shipping.activeSeat = seat;
    let best: CargoMove | undefined;
    let units = 0;
    for (const move of getLegalMoves(shipping, player.id)) {
      if (move.kind !== "loadCargo" && move.kind !== "shipPrivate") continue;
      if (move.waiveBonus || move.waiveBonuses) continue;
      const ship = move.kind === "loadCargo" ? shipping.ships.find(({ id }) => id === move.shipId) : undefined;
      const amount = ship ? getCargoLoad(shipping, player, move.resource, ship) : player.goods[move.resource];
      if (amount <= units) continue;
      units = amount;
      best = move;
    }
    if (!best) continue;
    points[seat] = units + getShippingBonus(shipping, player);
    if (best.kind === "loadCargo") {
      const ship = shipping.ships.find(({ id }) => id === best.shipId)!;
      ship.loaded += units;
      ship.resource = best.resource;
    }
  }
  return points;
}

function conversionSeats(game: GamePosition, producer: number, role: ConversionRole): number[] {
  const available = game.roles.some(({ id, chosenBy }) => id === role && chosenBy === null);
  const roundLength = game.playerCount * PLAYER_COUNT_RULES[game.playerCount].rolePicksPerPlayer;
  let firstOfficer = game.firstOfficerSeat;
  let picks = game.rolePicks + 1;
  let nextRound = false;
  const seats: number[] = [];
  for (let step = 0; step < roundLength && seats.length < 2; step++) {
    if (picks === roundLength) {
      if (game.endReasons.length > 0) break;
      firstOfficer = (firstOfficer + 1) % game.playerCount;
      picks = 0;
      nextRound = true;
    }
    const seat = (firstOfficer + picks++) % game.playerCount;
    if (available || nextRound) seats.push(seat);
    if (seat === producer) break;
  }
  return seats;
}

function producedPosition(game: GamePosition, producer: number): { position: GamePosition; income: number[] } {
  const reserves = availableGoods(game.players, game.market, game.ships, game.supply?.goods);
  const players = game.players.map((board): PlayerBoard => ({ ...board, goods: { ...board.goods } }));
  const income = players.map(() => 0);
  const eligible: Resource[] = [];
  for (let step = 0; step < players.length; step++) {
    const seat = (producer + step) % players.length;
    const player = players[seat]!;
    const output = getProduction(player);
    let types = 0;
    for (const resource of RESOURCE_IDS) {
      const amount = Math.min(output[resource], reserves[resource]);
      if (amount === 0) continue;
      player.goods[resource] += amount;
      reserves[resource] -= amount;
      types++;
      if (seat === producer) eligible.push(resource);
    }
    if (player.buildings.some(({ id, drones }) => drones > 0 && BUILDINGS[id].effect.kind === "productionBonus")) {
      income[seat] = researchCredits(types);
    }
  }
  const extra = eligible.filter((resource) => reserves[resource] > 0)
    .sort((left, right) => MARKET_VALUES[right] - MARKET_VALUES[left])[0];
  if (extra) players[producer]!.goods[extra]++;
  return { position: { ...game, players }, income };
}

export function producerAdvantage(game: GamePosition, credit: number, rivalry: number): number {
  const producer = game.activeSeat!;
  const { position, income } = producedPosition(game, producer);
  const outcomes = [
    ...conversionSeats(game, producer, "merchant").map((seat) => {
      const trade = { ...game, activeRole: "merchant" as const, roleOwnerSeat: seat };
      return {
        before: tradeReceipts(trade, seat, game.playerCount),
        after: tradeReceipts({ ...trade, players: position.players }, seat, game.playerCount),
        scale: credit,
      };
    }),
    ...conversionSeats(game, producer, "commander").map((seat) => ({
      before: firstCargoLoads(game, seat),
      after: firstCargoLoads(position, seat),
      scale: 1,
    })),
  ];
  const inventoryWeight = game.endReasons.length > 0 ? 0.08 : 0.36;
  const values = position.players.map((player, seat) => {
    const added = RESOURCE_IDS.reduce((sum, resource) => sum + (player.goods[resource] - game.players[seat]!.goods[resource])
      * (1 + MARKET_VALUES[resource] * 0.1), 0);
    const conversion = outcomes.map(({ before, after, scale }) => (after[seat]! - before[seat]!) * scale);
    const opportunity = conversion.length === 0 ? 0 : conversion.reduce((sum, value) => sum + value, 0) / conversion.length;
    return added * inventoryWeight + opportunity * 0.9 + income[seat]! * credit;
  });
  return values[producer]! - Math.max(0, ...values.filter((_, seat) => seat !== producer)) * rivalry;
}
