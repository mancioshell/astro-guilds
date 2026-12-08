import { DELUXE_PRESTIGE_RESERVE, PLAYER_COUNT_RULES, RESOURCE_IDS, SECTOR_SUPPLY, type GameMove, type Resource } from "../../../shared/types.js";
import { applyMove, turnRevision, type GamePosition } from "../logic/RulesEngine.js";
import type { RankedMove } from "./BotAI.js";

type RankMoves = (game: GamePosition, playerId: string) => RankedMove[];
type Evaluate = (game: GamePosition) => number[];

const SIMULATIONS = 24;
const MAX_PLIES = 12;

interface SearchNode {
  visits: number;
  rewards: number[];
  children: Map<string, SearchNode>;
}

function node(seats: number): SearchNode {
  return { visits: 0, rewards: Array<number>(seats).fill(0), children: new Map() };
}

export function botRandom(game: GamePosition, playerId: string): () => number {
  let seed = game.revision ^ Math.imul(game.round, 2654435761);
  for (const char of playerId) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function actionKey(move: GameMove): string {
  switch (move.kind) {
    case "build": return `build:${move.building}:${Boolean(move.staff)}`;
    case "exploreOffer": return `offer:${move.index}:${Boolean(move.staff)}`;
    case "exploreMine": return `mine:${Boolean(move.staff)}`;
    case "exploreDeck": return "deck";
    case "sell": return `sell:${move.resource}`;
    case "loadCargo": return `cargo:${move.shipId}:${move.resource}`;
    case "shipPrivate": return `private:${move.resource}`;
    default: return JSON.stringify(move);
  }
}

export function distinctMoves(ranked: readonly RankedMove[], limit: number): RankedMove[] {
  const choices = new Map<string, RankedMove>();
  for (const choice of ranked) {
    const key = actionKey(choice.move);
    if (choices.has(key)) continue;
    choices.set(key, choice);
    if (choices.size >= limit) break;
  }
  return [...choices.values()];
}

function samplePosition(game: GamePosition, playerId: string, draw: () => number): GamePosition {
  // Reconstruct the visible composition, then shuffle a possible deck from scratch.
  const remaining = { ...(game.supply?.sectors ?? SECTOR_SUPPLY) };
  for (const kind of [...game.offer, ...game.discardedSectors]) remaining[kind]--;
  for (const board of game.players) for (const tile of board.sectors) remaining[tile.kind]--;
  const sectorDeck = RESOURCE_IDS.flatMap((kind) => Array<Resource>(Math.max(0, remaining[kind])).fill(kind));
  for (let index = sectorDeck.length - 1; index > 0; index--) {
    const swap = Math.floor(draw() * (index + 1));
    [sectorDeck[index], sectorDeck[swap]] = [sectorDeck[swap]!, sectorDeck[index]!];
  }
  sectorDeck.length = Math.min(sectorDeck.length, game.sectorDeck.length);

  const initialPrestige = game.playerCount === 5 && game.deluxePrestige
    ? DELUXE_PRESTIGE_RESERVE : PLAYER_COUNT_RULES[game.playerCount].prestigeReserve;
  const ownPrestige = game.players.find(({ id }) => id === playerId)!.prestige;
  const rivalPrestige = Math.max(0, initialPrestige - game.prestigeReserve - ownPrestige);
  const weights = game.players.map(({ id }) => id === playerId ? 0 : (0.8 + draw() * 0.4) * (
    1 + game.motions.reduce((sum, move) => sum + (move.kind === "cargoLoaded" && move.playerId === id ? move.amount * 0.1 : 0), 0)
  ));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const players = game.players.map((board, index) => ({
    ...board, isBot: true,
    prestige: board.id === playerId ? ownPrestige : Math.round(rivalPrestige * weights[index]! / weightTotal),
  }));
  return { ...game, players, sectorDeck, sectorShuffleSeed: Math.floor(draw() * 0x100000000), events: [], motions: [] };
}

function simulatedChoices(game: GamePosition, index: number, rankMoves: RankMoves): RankedMove[] {
  const ranked = rankMoves(game, game.players[index]!.id);
  if (game.phase === "recruit" && !game.recruitmentPrivilegePending) {
    const staffed = ranked.find(({ move }) => move.kind === "transferDrone" && move.from === "parking");
    const confirm = ranked.find(({ move }) => move.kind === "finishRecruitment");
    // Close the phase after filling jobs instead of spending the playout on reversals.
    return staffed && !confirm ? [staffed] : confirm ? [confirm] : [];
  }
  return distinctMoves(ranked, 3);
}

export function searchBotMove(
  game: GamePosition, playerId: string, ranked: readonly RankedMove[], rankMoves: RankMoves, evaluate: Evaluate,
): GameMove | undefined {
  const rootChoices = distinctMoves(ranked, 4);
  if (rootChoices.length < 2) return rootChoices[0]?.move;
  const seats = game.players.length;
  const root = node(seats);
  const own = game.players.findIndex(({ id }) => id === playerId);
  const draw = botRandom(game, playerId);
  const samples = Array.from({ length: 4 }, () => samplePosition(game, playerId, draw));

  for (let sample = 0; sample < SIMULATIONS; sample++) {
    let position = samples[sample % samples.length]!;
    let branch = root;
    const visited = [root];
    let rollout = false;
    for (let depth = 0; depth < MAX_PLIES && position.activeSeat !== null; depth++) {
      const actor = depth === 0 ? own : position.activeSeat;
      const choices = depth === 0 ? rootChoices : simulatedChoices(position, actor, rankMoves);
      if (choices.length === 0) break;
      let move = choices[0]!.move;
      if (rollout) {
        if (choices[1] && choices[0]!.score - choices[1].score < 1 && draw() < 0.2) move = choices[1].move;
      } else {
        let best = -Infinity;
        let next: SearchNode | undefined;
        for (const choice of choices) {
          const child = branch.children.get(actionKey(choice.move));
          const prior = Math.min(1, (choices[0]!.score - choice.score) / 5);
          const priority = child?.visits
            ? child.rewards[actor]! / child.visits + 0.68 * Math.sqrt(Math.log(branch.visits + 1) / child.visits) - 0.12 * prior
            : 2 - prior * 0.1;
          if (priority <= best) continue;
          best = priority;
          move = choice.move;
          next = child;
        }
        if (!next) {
          next = node(seats);
          branch.children.set(actionKey(move), next);
          rollout = true;
        }
        branch = next;
        visited.push(branch);
      }
      const id = position.players[actor]!.id;
      const result = applyMove(position, id, { revision: turnRevision(position, id), move });
      if (!result.ok) break;
      position = result.position;
    }

    const scores = evaluate(position);
    const rewards = scores.map((score, actor) => {
      const rival = Math.max(...scores.filter((_, index) => actor !== index));
      return Math.tanh((score - rival) / 12);
    });
    for (const current of visited) {
      current.visits++;
      rewards.forEach((value, seat) => { current.rewards[seat] = current.rewards[seat]! + value; });
    }
  }

  let best = rootChoices[0]!;
  let bestScore = -Infinity;
  for (const choice of rootChoices) {
    const child = root.children.get(actionKey(choice.move));
    if (!child?.visits) continue;
    const prior = rootChoices[0]!.score - choice.score;
    const score = child.rewards[own]! / child.visits - Math.min(0.35, prior * 0.075);
    if (score <= bestScore) continue;
    best = choice;
    bestScore = score;
  }
  return best.move;
}
