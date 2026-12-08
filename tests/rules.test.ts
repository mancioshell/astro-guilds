import assert from "node:assert/strict";
import { test } from "node:test";
import { Decoder, Encoder, Reflection } from "@colyseus/schema";
import { getMatchProgress } from "../client/src/gameView.js";
import { BUILDING_IDS, BUILDINGS, getBuildingStock } from "../shared/buildings.js";
import { BOARD_SLOTS, GOODS_SUPPLY, PLAYER_COUNT_RULES, RESOURCE_IDS, SECTOR_SUPPLY, availableGoods, type GameMove, type PlayerCount } from "../shared/types.js";
import { BotAI, rankBotMoves } from "../server/src/ai/BotAI.js";
import { marketDenial } from "../server/src/ai/BotTactics.js";
import { applyMove, assignSeatToBot, calculateFinalResults, createGame, getBuildingCost, getLegalMoves, getOccupiedBuildingSlots, getProduction, turnRevision, updateSavedGame, type GamePosition } from "../server/src/logic/RulesEngine.js";
import { GameState, syncGameState } from "../server/src/schema/GameState.js";

const seats = (count: PlayerCount) => Array.from({ length: count }, (_, n) => ({ id: `p${n}`, name: `Pilota ${n}`, isBot: true }));
const active = (game: GamePosition) => game.players[game.activeSeat!]!;
const options = (game: GamePosition) => getLegalMoves(game, active(game).id);

function play(game: GamePosition, move: GameMove): GamePosition {
  const { id } = active(game);
  const result = applyMove(game, id, { revision: turnRevision(game, id), move });
  assert(result.ok, JSON.stringify({ move, result }));
  return result.position;
}

function settle(game: GamePosition): GamePosition {
  while (game.activeRole !== null) {
    const legal = options(game);
    game = play(game, legal.find(({ kind }) => kind === "pass" || kind === "finishRecruitment")
      ?? legal.find((move) => move.kind === "transferDrone" && move.from === "parking")
      ?? legal[0]!);
  }
  return game;
}

test("Balanced Game sottrae un Credito alle gilde con Energia e applica i costi invertiti in costruzione", () => {
  for (const count of [2, 3, 4, 5] as const) {
    const setup = createGame(seats(count), 21, "p1", { balancedGame: true });
    const classic = createGame(seats(count), 21, "p1");
    assert.equal(setup.players[1]!.sectors[0]!.kind, "silicon");
    assert.equal(setup.players[0]!.sectors[0]!.kind, "energy");
    assert.deepEqual(setup.players.map(({ credits, sectors: [tile] }) => [credits, tile!.kind]),
      classic.players.map(({ credits, sectors: [tile] }) => [credits - Number(tile!.kind === "energy"), tile!.kind]));
  }

  const game = createGame(seats(2), 21, "p0", { balancedGame: true });
  const player = active(game);
  assert.equal(getBuildingCost(game, player, "researchLab"), 8);
  assert.equal(getBuildingCost(game, player, "logisticsCenter"), 7);
  player.credits = 6;
  const engineering = play(game, { kind: "chooseRole", role: "engineer" });
  assert.equal(getBuildingCost(engineering, active(engineering), "researchLab"), 7);
  assert(!options(engineering).some((move) => move.kind === "build" && move.building === "researchLab"));
  const constructed = play(engineering, { kind: "build", building: "logisticsCenter", slot: 0 });
  assert.equal(constructed.players[0]!.credits, 0);
  assert.equal(constructed.players[0]!.buildings[0]!.id, "logisticsCenter");
});

test("la scelta del ruolo si può annullare prima di incassare Crediti o avviare l’azione", () => {
  const players = seats(2);
  players[0]!.isBot = false;
  players[1]!.isBot = false;
  const initial = createGame(players, 41);
  initial.roles.find(({ id }) => id === "explorer")!.credits = 2;
  assert.deepEqual(applyMove(initial, "p0", { revision: initial.revision, move: { kind: "confirmRole" } }), { ok: false, error: "illegalMove" });

  const staged = play(initial, { kind: "chooseRole", role: "explorer" });
  assert.deepEqual({ ...staged, pendingRole: null, revision: initial.revision }, initial);
  assert.equal(staged.pendingRole, "explorer");
  assert.deepEqual(options(staged), [{ kind: "confirmRole" }, { kind: "cancelRole" }]);
  assert.deepEqual(getLegalMoves(staged, "p1"), []);
  assert.deepEqual(applyMove(staged, "p1", { revision: staged.revision, move: { kind: "cancelRole" } }), { ok: false, error: "notYourTurn" });
  assert.equal(assignSeatToBot(staged, "p1").pendingRole, "explorer");
  const takeover = assignSeatToBot(staged, "p0");
  assert.equal(takeover.pendingRole, null);
  assert.equal(play(takeover, { kind: "chooseRole", role: "recruiter" }).phase, "recruit");

  const canceled = play(staged, { kind: "cancelRole" });
  assert.deepEqual({ ...canceled, revision: initial.revision }, initial);
  assert.deepEqual(applyMove(canceled, "p0", { revision: staged.revision, move: { kind: "confirmRole" } }), { ok: false, error: "staleRevision" });

  const confirmed = play(play(canceled, { kind: "chooseRole", role: "explorer" }), { kind: "confirmRole" });
  assert.equal(confirmed.pendingRole, null);
  assert.equal(confirmed.phase, "explore");
  assert.equal(confirmed.rolePicks, 1);
  assert.equal(confirmed.players[0]!.credits, initial.players[0]!.credits + 2);
  assert.equal(confirmed.offer.length, 3);
  assert.deepEqual(confirmed.roles.find(({ id }) => id === "explorer"), { id: "explorer", credits: 0, chosenBy: "p0" });
  assert.deepEqual(applyMove(confirmed, "p0", { revision: confirmed.revision, move: { kind: "cancelRole" } }), { ok: false, error: "illegalMove" });
});

test("la variante a due assegna le dotazioni iniziali e alterna tre scelte a testa", () => {
  let game = createGame(seats(2), 33);
  assert.equal(game.droneReserve, 40);
  assert.equal(game.colonyDrones, 2);
  assert.deepEqual(game.players.map(({ credits, sectors }) => [credits, sectors[0]?.kind]), [[3, "silicon"], [3, "energy"]]);
  assert.deepEqual(createGame(seats(2), 33, "p1").players.map(({ sectors }) => sectors[0]?.kind), ["energy", "silicon"]);
  assert.equal(game.prestigeReserve, 65);
  assert.equal(game.minesRemaining, 5);
  const sectors = [...game.sectorDeck, ...game.offer, ...game.players.map(({ sectors: [tile] }) => tile!.kind)];
  assert.deepEqual(Object.fromEntries(RESOURCE_IDS.map((kind) => [kind, sectors.filter((tile) => tile === kind).length])),
    { energy: 7, silicon: 9, helium3: 8, titanium: 6, crystals: 5 });
  assert.deepEqual(availableGoods(game.players, game.market, game.ships, game.supply?.goods),
    { energy: 8, silicon: 9, helium3: 9, titanium: 7, crystals: 7 });
  assert.deepEqual(game.ships.map(({ capacity }) => capacity), [4, 6]);
  assert.equal(game.roles.length, 7);
  for (const id of BUILDING_IDS) {
    assert.equal(game.buildingStock[id], BUILDINGS[id].effect.kind === "production" ? 2 : 1);
  }
  assert.equal(Object.values(game.buildingStock).reduce((sum, stock) => sum + stock, 0), 29);
  assert.equal(BUILDING_IDS.length, 23);
  for (const count of [3, 4, 5] as const) {
    const stock = createGame(seats(count), 33).buildingStock;
    assert.equal(Object.values(stock).reduce((sum, copies) => sum + copies, 0), 49);
    assert.deepEqual([stock.largeSiliconRefinery, stock.largeHeliumExtractor, stock.titaniumFoundry, stock.crystalSynthesizer, stock.developmentModule], [3, 3, 3, 3, 0]);
  }

  const sequence = ["explorer", "engineer", "recruiter", "producer", "commander", "researcher-1"] as const;
  for (const [index, role] of sequence.entries()) {
    assert.equal(active(game).id, `p${index % 2}`);
    assert.equal(game.round, 1);
    game = settle(play(game, { kind: "chooseRole", role }));
  }
  assert.equal(game.round, 2);
  assert.equal(game.firstOfficerSeat, 1);
  assert.equal(active(game).id, "p1");
  assert.deepEqual(game.roles.filter(({ credits }) => credits > 0), [{ id: "merchant", credits: 1, chosenBy: null }]);
  assert(game.roles.every(({ chosenBy }) => chosenBy === null));
});

test("un Esploratore con 12 tessere può solo passare", () => {
  let game = createGame(seats(3), 34);
  const player = active(game);
  for (let slot = 1; slot < BOARD_SLOTS; slot++) player.sectors.push({ kind: "energy", slot, drones: 0 });
  player.buildings.push({ id: "shipyard", slot: 0, drones: 1 });
  game = play(game, { kind: "chooseRole", role: "explorer" });
  assert.equal(game.offer.length, 4);
  assert.deepEqual(options(game), [{ kind: "pass" }]);
  assert.deepEqual(applyMove(game, player.id, { revision: game.revision, move: { kind: "exploreMine", slot: 12 } }), { ok: false, error: "illegalMove" });
});

test("il Centro Logistico usa prima la riserva e poi la Nave Coloniale", () => {
  for (const reserve of [1, 0]) {
    let game = createGame(seats(3), 31);
    const first = active(game);
    first.buildings.push({ id: "logisticsCenter", slot: 0, drones: 1 });
    game.droneReserve = reserve;
    game = play(game, { kind: "chooseRole", role: "engineer" });
    game = play(game, { kind: "build", building: "tradeModule", slot: 1, staff: true });
    assert.equal(game.players[0]!.buildings.at(-1)?.drones, 1);
    assert.equal(game.droneReserve, 0);
    assert.equal(game.colonyDrones, reserve === 0 ? 2 : 3);
    assert.equal(game.players[0]!.credits, 2);
  }
  let game = createGame(seats(3), 31);
  active(game).buildings.push({ id: "logisticsCenter", slot: 0, drones: 1 });
  game.droneReserve = 0;
  game.colonyDrones = 0;
  game = play(game, { kind: "chooseRole", role: "engineer" });
  assert(!options(game).some((move) => move.kind === "build" && move.staff));
});

test("costo del Centro Logistico, produzione di Cristalli e compatibilità della nuova capacità", () => {
  const game = createGame(seats(2), 21);
  const player = active(game);
  assert.equal(getBuildingCost(game, player, "logisticsCenter"), 8);
  assert.equal(BUILDINGS.logisticsCenter.prestige, 3);
  assert.deepEqual(GOODS_SUPPLY, { energy: 10, silicon: 11, helium3: 11, titanium: 9, crystals: 9 });
  player.sectors.push(...[1, 2, 3].map((slot) => ({ slot, kind: "crystals" as const, drones: 1 })));
  player.buildings.push({ id: "crystalSynthesizer", slot: 0, drones: 3 });
  player.parkingDrones = 1;
  assert.equal(updateSavedGame(game), true);
  assert.equal(player.buildings[0]!.drones, 2);
  assert.equal(player.parkingDrones, 2);
  assert.equal(getProduction(player).crystals, 2);
  assert.equal(updateSavedGame(game), false);
  assert.equal(game.revision, 2);
});

test("ogni impianto produttivo richiede Droni sia nei Settori sia nella Struttura", () => {
  for (const [id, resource, workers] of [
    ["smallSiliconRefinery", "silicon", 1],
    ["largeSiliconRefinery", "silicon", 3],
    ["smallHeliumExtractor", "helium3", 1],
    ["largeHeliumExtractor", "helium3", 3],
    ["titaniumFoundry", "titanium", 3],
    ["crystalSynthesizer", "crystals", 2],
  ] as const) {
    const game = createGame(seats(2), 21);
    const player = active(game);
    player.sectors = Array.from({ length: workers + 1 }, (_, slot) => ({ slot, kind: resource, drones: 1 }));
    player.buildings = [{ id, slot: 0, drones: 0 }];
    assert.equal(getProduction(player)[resource], 0, id);
    player.buildings[0]!.drones = workers;
    assert.equal(getProduction(player)[resource], workers, id);
    player.sectors.slice(1).forEach((tile) => { tile.drones = 0; });
    assert.equal(getProduction(player)[resource], 1, id);
  }
});

test("i Droni occupano i posti disponibili prima della conferma", () => {
  let game = createGame(seats(2), 21);
  game.players[0]!.buildings.push({ id: "tradeModule", slot: 0, drones: 0 });
  game = play(game, { kind: "chooseRole", role: "recruiter" });
  game = play(game, { kind: "recruitPrivilege", take: true });
  assert.equal(active(game).parkingDrones, 2);
  const finish = { kind: "finishRecruitment" } as const;
  assert.deepEqual(applyMove(game, "p0", { revision: game.revision, move: finish }), { ok: false, error: "illegalMove" });
  game = play(game, { kind: "transferDrone", from: "parking", to: "sector:0" });
  assert(!options(game).some(({ kind }) => kind === "finishRecruitment"));
  game = play(game, { kind: "transferDrone", from: "parking", to: "building:0" });
  game = play(game, finish);
  assert(!options(game).some(({ kind }) => kind === "finishRecruitment"));
  game = play(game, { kind: "transferDrone", from: "parking", to: "sector:0" });
  game = play(game, finish);
  assert.equal(game.phase, "roleSelection");
});

test("il Drone extra del Reclutatore è facoltativo e precede la distribuzione", () => {
  for (const take of [true, false]) {
    let game = createGame(seats(2), 21);
    const reserve = game.droneReserve;
    game = play(game, { kind: "chooseRole", role: "recruiter" });
    assert.equal(game.droneReserve, reserve);
    assert.equal(game.colonyDrones, 2);
    assert.equal(active(game).parkingDrones, 0);
    assert.deepEqual(options(game), [
      { kind: "recruitPrivilege", take: true },
      { kind: "recruitPrivilege", take: false },
    ]);
    game = play(game, { kind: "recruitPrivilege", take });
    assert.equal(game.droneReserve, reserve - Number(take));
    assert.equal(game.colonyDrones, 0);
    assert.deepEqual(game.players.map(({ parkingDrones }) => parkingDrones), [1 + Number(take), 1]);
    assert(!options(game).some(({ kind }) => kind === "recruitPrivilege"));
  }
  const game = createGame(seats(2), 21);
  game.droneReserve = 0;
  let empty = play(game, { kind: "chooseRole", role: "recruiter" });
  assert.deepEqual(options(empty), [{ kind: "recruitPrivilege", take: false }]);
  empty = play(empty, { kind: "recruitPrivilege", take: false });
  assert.equal(empty.colonyDrones, 0);
  assert(!options(empty).some(({ kind }) => kind === "recruitPrivilege"));
});

test("l’impostazione iniziale determina l’ordine di assegnazione in tutte le fasi Reclutatore", () => {
  const staged = play(createGame(seats(2), 21), { kind: "chooseRole", role: "recruiter" });
  const transfer = { kind: "transferDrone", from: "parking", to: "sector:0" } as const;
  const finish = { kind: "finishRecruitment" } as const;
  let game = play(staged, { kind: "recruitPrivilege", take: false });
  const guestRevision = turnRevision(game, "p1");
  assert.deepEqual(getLegalMoves(game, "p1"), [transfer]);
  game = play(game, transfer);
  const assigned = applyMove(game, "p1", { revision: guestRevision, move: transfer });
  assert(assigned.ok);
  assert.deepEqual(applyMove(assigned.position, "p1", { revision: guestRevision, move: finish }), { ok: false, error: "staleRevision" });
  const confirmed = applyMove(assigned.position, "p1", { revision: turnRevision(assigned.position, "p1"), move: finish });
  assert(confirmed.ok);
  assert.deepEqual(getLegalMoves(confirmed.position, "p1"), []);
  assert.equal(confirmed.position.colonyDrones, 0);
  assert.equal(confirmed.position.phase, "recruit");
  game = play(confirmed.position, finish);
  assert.equal(game.phase, "roleSelection");
  assert.equal(game.colonyDrones, 2);

  game = createGame(seats(3), 21, "p0", { recruitmentInTurnOrder: true });
  game = play(game, { kind: "chooseRole", role: "recruiter" });
  assert.deepEqual(options(game), [{ kind: "recruitPrivilege", take: true }, { kind: "recruitPrivilege", take: false }]);
  game = play(game, { kind: "recruitPrivilege", take: false });
  assert.deepEqual(getLegalMoves(game, "p1"), []);
  assert.deepEqual(applyMove(game, "p1", { revision: game.revision, move: transfer }), { ok: false, error: "notYourTurn" });
  game = play(play(game, transfer), finish);
  assert.deepEqual(getLegalMoves(game, "p1"), [transfer]);
  assert.deepEqual(getLegalMoves(game, "p2"), []);
  game = settle(game);
  game = settle(play(game, { kind: "chooseRole", role: "merchant" }));
  game = settle(play(game, { kind: "chooseRole", role: "explorer" }));
  assert.equal(game.round, 2);
  game = play(game, { kind: "chooseRole", role: "recruiter" });
  game = play(game, { kind: "recruitPrivilege", take: false });
  assert.equal(active(game).id, "p1");
  assert.deepEqual(getLegalMoves(game, "p0"), []);
  assert.deepEqual(getLegalMoves(game, "p2"), []);
  assert.equal(game.recruitmentTurns, undefined);
});

test("a cinque giocatori il Silicio segue l’ordine del Primo Ufficiale selezionato", () => {
  const game = createGame(seats(5), 21, "p3");
  assert.equal(game.firstOfficerSeat, 3);
  assert.equal(active(game).id, "p3");
  assert.deepEqual(game.players.map(({ sectors }) => sectors[0]?.kind), ["silicon", "energy", "energy", "silicon", "silicon"]);
  assert.throws(() => createGame(seats(5), 21, "posto-inesistente"), RangeError);
  assert.deepEqual(
    [BUILDINGS.shipyard.cost, BUILDINGS.geologicalStation.cost, BUILDINGS.tradeNode.cost],
    [2, 2, 5],
  );
});

test("il Cantiere Navale vale un VP e applica al massimo un Credito di sconto dalle Miniere", () => {
  const game = createGame(seats(3), 21);
  const player = active(game);
  assert.equal(getBuildingCost(game, player, "shipyard"), 2);
  player.sectors.push({ kind: "mine", slot: 1, drones: 1 }, { kind: "mine", slot: 2, drones: 1 });
  assert.equal(getBuildingCost(game, player, "shipyard"), 1);
  player.buildings.push({ id: "shipyard", slot: 0, drones: 0 });
  assert.equal(calculateFinalResults(game).find(({ playerId }) => playerId === player.id)?.buildingPrestige, 1);
});

test("in costruzione si possono scegliere separatamente gli sconti di Miniere e Ingegnere", () => {
  const initial = createGame(seats(3), 21);
  const player = initial.players[0]!;
  player.credits = 7;
  player.sectors.push({ kind: "mine", slot: 1, drones: 1 }, { kind: "mine", slot: 2, drones: 1 },
    { kind: "mine", slot: 3, drones: 0 });
  const game = play(initial, { kind: "chooseRole", role: "engineer" });
  const build = { kind: "build", building: "tradeNode", slot: 0 } as const;
  assert.equal(play(game, build).players[0]!.credits, 5);
  assert.equal(play(game, { ...build, mineDiscount: 1 }).players[0]!.credits, 4);
  assert.equal(play(game, { ...build, mineDiscount: 0, waiveBonus: true }).players[0]!.credits, 2);
  for (const mineDiscount of [-1, 3]) {
    assert.deepEqual(applyMove(game, player.id, { revision: game.revision, move: { ...build, mineDiscount } }),
      { ok: false, error: "illegalMove" });
  }
  game.players[0]!.credits = 2;
  assert(options(game).some((move) => move.kind === "build" && move.building === build.building));
  assert(!options(game).some((move) => move.kind === "build" && move.building === build.building
    && (move.waiveBonus || move.mineDiscount !== undefined)));
});

test("i Moduli Sviluppo dei salvataggi restano validi sulla plancia e fuori dal catalogo", () => {
  const initial = createGame(seats(3), 21);
  initial.buildingStock.developmentModule = 2;
  initial.players[0]!.buildings.push({ id: "developmentModule", slot: 0, drones: 1 });
  const credits = initial.players[0]!.credits;
  const explorer = play(initial, { kind: "chooseRole", role: "explorer" });
  assert.equal(explorer.players[0]!.credits, credits + 1);
  const building = play(initial, { kind: "chooseRole", role: "engineer" });
  assert(!options(building).some((move) => move.kind === "build" && move.building === "developmentModule"));
  const state = new GameState();
  syncGameState(state, building);
  assert.equal(state.buildingStock.has("developmentModule"), false);
  assert.equal(state.players[0]!.buildings[0]!.id, "developmentModule");
});

test("l’avanzamento del Prestigio usa la riserva classica o Deluxe di partenza", () => {
  const game = createGame(seats(5), 21, "p0", { deluxePrestige: true });
  const state = { ...game, capacity: 5 as const, deluxePrestige: true };
  assert.equal(getMatchProgress(state).overall, 0);
  assert.equal(getMatchProgress(state).initialPrestige, 126);
  assert.equal(getMatchProgress({ ...state, prestigeReserve: 63 }).conditions.prestigeDepleted, 50);
  assert.equal(getMatchProgress({ ...state, deluxePrestige: false, prestigeReserve: 61 }).conditions.prestigeDepleted, 50);
});

test("l’avanzamento delle Strutture conta gli slot della plancia più piena", () => {
  const game = createGame(seats(2), 21);
  game.players[0]!.buildings.push({ id: "smallWarehouse", slot: 0, drones: 0 });
  game.players[1]!.buildings.push({ id: "technologyAcademy", slot: 0, drones: 1 }, { id: "tradeModule", slot: 2, drones: 1 });
  const progress = getMatchProgress({ ...game, capacity: 2, deluxePrestige: false });
  assert.equal(progress.occupiedSlots, 3);
  assert.equal(progress.conditions.buildingBoardFull, 25);
  assert.equal(progress.overall, 25);
});

test("l’avanzamento raggiunge il 100% quando scatta una condizione di fine partita", () => {
  const game = createGame(seats(2), 21);
  game.players[0]!.buildings.push({ id: "largeSiliconRefinery", slot: 0, drones: 0 });
  game.players[1]!.buildings.push({ id: "largeHeliumExtractor", slot: 0, drones: 0 });
  const state = { ...game, capacity: 2 as const, deluxePrestige: false, droneReserve: 6 };
  assert.equal(getMatchProgress(state).refillDrones, 6);
  assert.equal(getMatchProgress(state).conditions.droneShortage, 97);
  assert.equal(getMatchProgress({ ...state, droneReserve: 5 }).overall, 99);
  const triggered = getMatchProgress({ ...state, droneReserve: 0, endReasons: ["droneShortage", "buildingBoardFull"] });
  assert.equal(triggered.overall, 100);
  assert.deepEqual(triggered.conditions, { prestigeDepleted: 0, droneShortage: 100, buildingBoardFull: 100 });
});

test("la ricarica conta soltanto i posti Drone sulle strutture e rinvia l’epilogo", () => {
  for (const initialReserve of [10, 4]) {
    let game = createGame(seats(3), 21);
    game.droneReserve = initialReserve;
    game.players[0]!.buildings.push({ id: "largeSiliconRefinery", slot: 0, drones: 0 });
    game.players[1]!.buildings.push({ id: "largeHeliumExtractor", slot: 0, drones: 1 });
    game.players[0]!.sectors.push({ kind: "energy", slot: 1, drones: 0 });
    game = settle(play(game, { kind: "chooseRole", role: "recruiter" }));
    const requested = 5;
    assert.equal(game.colonyDrones, Math.min(requested, initialReserve - 1));
    assert.equal(game.droneReserve, Math.max(0, initialReserve - 1 - requested));
    assert.equal(game.phase, "roleSelection");
    assert.deepEqual(game.endReasons, initialReserve < 6 ? ["droneShortage"] : []);
    if (initialReserve < 6) {
      game = settle(play(game, { kind: "chooseRole", role: "explorer" }));
      assert.equal(game.phase, "roleSelection");
      game = settle(play(game, { kind: "chooseRole", role: "merchant" }));
      assert.equal(game.phase, "finished");
    }
  }
});

test("una plancia Strutture piena chiude la variante a due solo dopo la sesta scelta", () => {
  let game = createGame(seats(2), 8);
  const first = active(game);
  first.credits = 20;
  for (const [index, id] of BUILDING_IDS.slice(0, 10).entries()) first.buildings.push({ id, slot: index + 2, drones: 0 });
  game = play(game, { kind: "chooseRole", role: "engineer" });
  game = play(game, { kind: "build", building: "technologyAcademy", slot: 0 });
  assert.equal(getOccupiedBuildingSlots(game.players[0]!).size, 12);
  assert.deepEqual(game.endReasons, ["buildingBoardFull"]);
  game = play(game, { kind: "pass" });
  for (const role of ["researcher-1", "producer", "merchant", "explorer"] as const) {
    game = settle(play(game, { kind: "chooseRole", role }));
    assert.equal(game.phase, "roleSelection");
  }
  game = settle(play(game, { kind: "chooseRole", role: "recruiter" }));
  assert.equal(game.phase, "finished");
  assert.equal(game.round, 1);
  assert.equal(game.roles.find(({ id }) => id === "commander")?.credits, 1);
});

test("il Laboratorio paga la varietà e il Produttore sceglie dopo tutte le gilde", () => {
  let game = createGame(seats(3), 5);
  const player = active(game);
  player.sectors[0]!.drones = 1;
  player.sectors.push({ kind: "energy", slot: 1, drones: 1 });
  player.buildings.push({ id: "smallSiliconRefinery", slot: 0, drones: 1 }, { id: "researchLab", slot: 1, drones: 1 });
  game.players[2]!.sectors[0]!.drones = 1;
  game = play(game, { kind: "chooseRole", role: "producer" });
  assert.equal(game.phase, "produce");
  assert.deepEqual(options(game), [{ kind: "produce" }, { kind: "pass" }]);
  game = play(game, { kind: "produce" });
  assert.deepEqual(game.productionBonuses, ["laboratory"]);
  const waived = play(game, { kind: "laboratoryBonus", take: false });
  assert.equal(waived.players[0]!.credits, PLAYER_COUNT_RULES[3].initialCredits);
  game = play(game, { kind: "laboratoryBonus", take: true });
  assert.equal(active(game).id, "p2");
  game = play(game, { kind: "produce" });
  assert.deepEqual(game.productionBonuses, ["privilege"]);
  assert.equal(game.players[2]!.goods.energy, 1);
  assert.equal(game.players[0]!.credits, PLAYER_COUNT_RULES[3].initialCredits + 1);
  game = play(game, { kind: "productionBonus", resource: "silicon" });
  assert.equal(game.players[0]!.goods.energy, 1);
  assert.equal(game.players[0]!.goods.silicon, 2);
});

test("si può rinunciare al privilegio del Produttore anche quando resta una sola risorsa", () => {
  const initial = createGame(seats(2), 5);
  initial.players[0]!.sectors.push({ kind: "energy", slot: 1, drones: 1 });
  const game = play(play(initial, { kind: "chooseRole", role: "producer" }), { kind: "produce" });
  assert.deepEqual(options(game), [{ kind: "productionBonus", resource: "energy" }, { kind: "pass" }]);
  const waived = play(game, { kind: "pass" });
  assert.equal(waived.phase, "roleSelection");
  assert.equal(waived.players[0]!.goods.energy, 1);
  assert.equal(play(game, { kind: "productionBonus", resource: "energy" }).players[0]!.goods.energy, 2);
});

test("rinunciare a un bonus lascia validi ruolo, costruzione, vendita e carico", () => {
  const initial = createGame(seats(2), 33);
  initial.players[0]!.isBot = false;
  const card = initial.roles.find(({ id }) => id === "researcher-1")!;
  card.credits = 2;
  const staged = play(initial, { kind: "chooseRole", role: "researcher-1" });
  const waived = play(staged, { kind: "confirmRole", waiveBonus: true });
  const claimed = play(staged, { kind: "confirmRole" });
  assert.equal(waived.players[0]!.credits, 5);
  assert.equal(claimed.players[0]!.credits, 6);
  assert.deepEqual(waived.events.flatMap(({ roleBenefit }) => roleBenefit ? [roleBenefit] : []), ["+2 Crediti dalla carta"]);
  assert.deepEqual(claimed.events.flatMap(({ roleBenefit }) => roleBenefit ? [roleBenefit] : []),
    ["+2 Crediti dalla carta", "+1 Credito · Ricercatore"]);

  const start = createGame(seats(2), 33);
  start.players[0]!.goods.energy = 2;
  const construction = play(start, { kind: "chooseRole", role: "engineer" });
  const build = { kind: "build", building: "tradeModule", slot: 0 } as const;
  const fullPrice = play(construction, { ...build, waiveBonus: true });
  const discounted = play(construction, build);
  assert.equal(fullPrice.players[0]!.credits, 2);
  assert.equal(discounted.players[0]!.credits, 3);
  assert.equal(fullPrice.events.at(-1)?.roleBenefit, undefined);
  assert.equal(discounted.events.at(-1)?.roleBenefit, "−1 Credito sul costo");

  const trade = play(start, { kind: "chooseRole", role: "merchant" });
  const sold = play(trade, { kind: "sell", resource: "energy", waiveBonus: true });
  assert.equal(sold.players[0]!.credits, 3);
  assert.deepEqual(sold.market, ["energy"]);
  assert.equal(sold.events.at(-1)?.roleBenefit, undefined);
  assert.equal(play(trade, { kind: "sell", resource: "energy" }).events.at(-1)?.roleBenefit, "+1 Credito sulla vendita");
  const shipping = play(start, { kind: "chooseRole", role: "commander" });
  const loaded = play(shipping, { kind: "loadCargo", resource: "energy", shipId: 0, waiveBonus: true });
  assert.equal(loaded.players[0]!.prestige, 2);
  assert.equal(loaded.shippingPrivilegeAvailable, false);
  assert.equal(loaded.ships[0]!.loaded, 2);
  assert(!loaded.events.some(({ roleBenefit }) => roleBenefit));
  assert(play(shipping, { kind: "loadCargo", resource: "energy", shipId: 0 }).events
    .some(({ roleBenefit }) => roleBenefit === "+1 VP · prima spedizione"));
});

test("ogni bonus può essere rifiutato separatamente nella vendita e nella spedizione", () => {
  const start = createGame(seats(2), 33);
  const player = start.players[0]!;
  player.goods.energy = 2;
  player.buildings.push({ id: "tradeModule", slot: 0, drones: 1 }, { id: "galacticExchange", slot: 1, drones: 1 },
    { id: "orbitalStation", slot: 2, drones: 1 });
  const trade = play(start, { kind: "chooseRole", role: "merchant" });
  const sale = { kind: "sell", resource: "energy" } as const;
  assert.equal(play(trade, sale).players[0]!.credits, 7);
  assert.equal(play(trade, { ...sale, waiveBonuses: ["merchant"] }).players[0]!.credits, 6);
  assert.equal(play(trade, { ...sale, waiveBonuses: ["galacticExchange", "tradeModule"] }).players[0]!.credits, 4);
  assert.deepEqual(applyMove(trade, "p0", { revision: trade.revision, move: { ...sale, waiveBonuses: ["commander"] } }),
    { ok: false, error: "illegalMove" });
  const shipping = play(start, { kind: "chooseRole", role: "commander" });
  const load = { kind: "loadCargo", resource: "energy", shipId: 0 } as const;
  assert.equal(play(shipping, load).players[0]!.prestige, 4);
  for (const id of ["commander", "orbitalStation"] as const) {
    const loaded = play(shipping, { ...load, waiveBonuses: [id] });
    assert.equal(loaded.players[0]!.prestige, 3);
    assert.equal(loaded.shippingPrivilegeAvailable, false);
  }
});

test("la Borsa paga il bonus e il Nodo Scambi permette i duplicati con uno slot libero", () => {
  let game = createGame(seats(3), 5);
  game = settle(play(game, { kind: "chooseRole", role: "explorer" }));
  game.market = ["silicon", "helium3"];
  Object.assign(game.players[1]!.goods, { energy: 1, titanium: 1, silicon: 1 });
  game.players[2]!.goods.crystals = 1;
  game.players[2]!.goods.silicon = 1;
  game.players[1]!.buildings.push({ id: "galacticExchange", slot: 0, drones: 1 });
  game.players[2]!.buildings.push({ id: "tradeNode", slot: 0, drones: 0 });
  game = play(game, { kind: "chooseRole", role: "merchant" });
  assert.deepEqual(options(game).filter((move) => move.kind === "sell" && !move.waiveBonus && !move.waiveBonuses),
    [{ kind: "sell", resource: "energy" }, { kind: "sell", resource: "titanium" }]);
  game = play(game, { kind: "sell", resource: "energy" });
  assert.equal(game.players[1]!.credits, PLAYER_COUNT_RULES[3].initialCredits + 3);
  assert(!options(game).some((move) => move.kind === "sell" && move.resource === "silicon"));
  game.players[2]!.buildings[0]!.drones = 1;
  game = play(game, { kind: "sell", resource: "silicon" });
  assert.equal(game.players[2]!.credits, PLAYER_COUNT_RULES[3].initialCredits + 1);
  assert.deepEqual(game.market, []);
  assert.equal(game.phase, "roleSelection");
  assert.equal(active(game).id, "p2");
});

test("un Mercato parziale conserva le merci e un salvataggio con il Mercato pieno chiude la fase", () => {
  const initial = createGame(seats(3), 5);
  initial.market = ["silicon", "helium3", "energy"];
  const trading = play(initial, { kind: "chooseRole", role: "merchant" });
  const partial = settle(trading);
  assert.deepEqual(partial.market, initial.market);
  assert.equal(partial.phase, "roleSelection");

  trading.market.push("titanium");
  const revision = trading.revision;
  assert.equal(updateSavedGame(trading), true);
  assert.equal(trading.revision, revision + 1);
  assert.deepEqual(trading.market, []);
  assert.equal(trading.phase, "roleSelection");
  assert.equal(updateSavedGame(trading), false);
});

test("la riserva comune limita la produzione e può esaurire il bonus del Produttore", () => {
  let game = createGame(seats(3), 5);
  game.players[0]!.sectors.push({ kind: "energy", slot: 1, drones: 1 });
  game.players[2]!.sectors[0]!.drones = 1;
  game.players[1]!.goods.energy = GOODS_SUPPLY.energy - 2;
  game = play(game, { kind: "chooseRole", role: "producer" });
  game = play(play(game, { kind: "produce" }), { kind: "produce" });
  assert.equal(game.players[0]!.goods.energy, 1);
  assert.equal(game.players[2]!.goods.energy, 1);
  assert.equal(availableGoods(game.players, game.market, game.ships).energy, 0);
  assert.equal(game.phase, "roleSelection");
});

test("chi passa lascia le merci in riserva e rinuncia al privilegio di produzione del ruolo", () => {
  const initial = createGame(seats(3), 5);
  initial.players[0]!.sectors.push({ kind: "energy", slot: 1, drones: 1 });
  initial.players[2]!.sectors[0]!.drones = 1;
  initial.players[1]!.goods.energy = GOODS_SUPPLY.energy - 1;
  const offered = play(initial, { kind: "chooseRole", role: "producer" });
  const view = new GameState();
  syncGameState(view, offered);
  assert.equal(view.productionOutput.energy, 1);
  const waived = play(offered, { kind: "pass" });
  assert.equal(active(waived).id, "p2");
  const completed = play(waived, { kind: "produce" });
  assert.equal(completed.players[0]!.goods.energy, 0);
  assert.equal(completed.players[2]!.goods.energy, 1);
  assert.equal(completed.phase, "roleSelection");
});

test("il Cargo deve massimizzare il carico della merce scelta e ammette capacità equivalenti", () => {
  for (const [units, allowed] of [[6, [1]], [4, [0, 1]]] as const) {
    let game = createGame(seats(2), 5);
    game.players[0]!.goods.energy = units;
    game = play(game, { kind: "chooseRole", role: "commander" });
    assert.deepEqual(options(game).flatMap((move) => move.kind === "loadCargo" && !move.waiveBonus && !move.waiveBonuses ? [move.shipId] : []), allowed);
  }
});

test("carico obbligatorio, VP virtuali, tipi unici e magazzini attivi", () => {
  let game = createGame(seats(3), 12);
  game.prestigeReserve = 1;
  game.ships[1] = { id: 1, capacity: 5, resource: "silicon", loaded: 2 };
  game.ships[2] = { id: 2, capacity: 6, resource: "crystals", loaded: 6 };
  const [pilot, other] = game.players;
  Object.assign(pilot!.goods, { energy: 7, crystals: 4, titanium: 2 });
  pilot!.buildings.push({ id: "orbitalStation", slot: 0, drones: 1 }, { id: "spaceport", slot: 1, drones: 1 });
  Object.assign(other!.goods, { energy: 3, silicon: 1, crystals: 4 });
  other!.buildings.push({ id: "smallWarehouse", slot: 0, drones: 1 }, { id: "largeWarehouse", slot: 1, drones: 1 });

  game = play(game, { kind: "chooseRole", role: "commander" });
  assert(!options(game).some((move) => move.kind === "pass"));
  game = play(game, { kind: "loadCargo", resource: "energy", shipId: 0 });
  assert.equal(game.players[0]!.prestige, 6);
  assert.equal(game.prestigeReserve, 0);
  assert.deepEqual(game.endReasons, ["prestigeDepleted"]);
  assert(!options(game).some((move) => move.kind === "loadCargo" && move.resource === "energy"));
  game = play(game, { kind: "loadCargo", resource: "silicon", shipId: 1 });
  game = play(game, { kind: "shipPrivate", resource: "titanium" });
  assert.equal(game.players[0]!.prestige, 9);
  assert.equal(game.phase, "warehouse");
  assert.deepEqual(game.ships.map(({ loaded }) => loaded), [4, 3, 6]);
  assert.deepEqual(applyMove(game, "p0", {
    revision: game.revision, move: { kind: "store", keepTypes: [], keepOne: null },
  }), { ok: false, error: "illegalMove" });
  game = play(game, { kind: "store", keepTypes: [], keepOne: "crystals" });
  assert.deepEqual(applyMove(game, "p1", { revision: turnRevision(game, "p1"), move: { kind: "store", keepTypes: ["energy", "energy"], keepOne: null } }), { ok: false, error: "illegalMove" });
  game = play(game, { kind: "store", keepTypes: ["crystals", "energy"], keepOne: null });
  assert.equal(game.players[1]!.goods.crystals, 4);
  assert.equal(game.players[1]!.goods.energy, 3);
  assert.deepEqual(game.ships.map(({ loaded }) => loaded), [4, 3, 6]);
  game = play(game, { kind: "store", keepTypes: [], keepOne: null });
  assert.deepEqual(game.ships.map(({ loaded, resource }) => [loaded, resource]), [[0, null], [3, "silicon"], [0, null]]);
});

test("il magazzino usa i posti disponibili lasciando scegliere quali tipi conservare", () => {
  const game = createGame(seats(2), 20);
  game.phase = "warehouse";
  active(game).buildings.push({ id: "smallWarehouse", slot: 0, drones: 1 });
  Object.assign(active(game).goods, { energy: 2, silicon: 1, crystals: 4 });
  const legal = options(game);
  assert.equal(legal.length, 6);
  assert(legal.every((move) => move.kind === "store" && move.keepTypes.length === 1 && move.keepOne !== null));
  assert(legal.some((move) => move.kind === "store" && move.keepTypes[0] === "silicon" && move.keepOne === "energy"));
});

test("il Cantiere permette una sola tessera coperta e l’offerta è visibile fra le esplorazioni", () => {
  let game = createGame(seats(2), 7);
  const firstLook = [...game.offer];
  assert.equal(firstLook.length, 3);
  game.players[0]!.buildings.push({ id: "shipyard", slot: 0, drones: 1 });
  game = play(game, { kind: "chooseRole", role: "explorer" });
  assert.deepEqual(game.offer, firstLook);
  game = play(game, { kind: "exploreDeck", slot: 1 });
  assert.equal(active(game).id, "p0");
  assert(!options(game).some(({ kind }) => kind === "exploreDeck"));
  game = play(game, { kind: "exploreOffer", index: 0, slot: 2 });
  assert.equal(active(game).id, "p1");
  game = play(game, { kind: "pass" });
  assert.equal(game.offer.length, 3);
});

test("Cantiere, Stazione Geologica e Avamposto offrono azioni indipendenti", () => {
  let game = createGame(seats(3), 7);
  game.players[0]!.buildings.push({ id: "scoutingOutpost", slot: 0, drones: 0 });
  game.players[1]!.buildings.push({ id: "shipyard", slot: 0, drones: 1 }, { id: "scoutingOutpost", slot: 1, drones: 1 });
  game.players[2]!.buildings.push({ id: "geologicalStation", slot: 0, drones: 1 }, { id: "scoutingOutpost", slot: 1, drones: 1 });
  game = play(game, { kind: "chooseRole", role: "explorer" });
  assert(!options(game).some((move) => "staff" in move && move.staff));
  game = play(game, { kind: "pass" });
  assert.equal(active(game).id, "p1");
  assert(!options(game).some(({ kind }) => kind === "exploreMine"));
  assert.deepEqual(applyMove(game, "p1", {
    revision: game.revision, move: { kind: "exploreDeck", slot: 1, staff: true },
  }), { ok: false, error: "illegalMove" });
  game = play(game, { kind: "exploreDeck", slot: 1 });
  assert.equal(active(game).sectors.at(-1)?.drones, 0);

  const reserve = game.droneReserve;
  const ship = game.colonyDrones;
  const declined = play(game, { kind: "exploreOffer", index: 0, slot: 2 });
  assert.equal(declined.players[1]!.sectors.at(-1)?.drones, 0);
  assert.equal(declined.droneReserve, reserve);
  assert.equal(declined.colonyDrones, ship);
  game = play(game, { kind: "exploreOffer", index: 0, slot: 2, staff: true });
  assert.equal(game.players[1]!.sectors.at(-1)?.drones, 1);
  assert.equal(game.droneReserve, reserve - 1);
  assert.equal(game.colonyDrones, ship);
  assert.equal(active(game).id, "p2");
  assert(!options(game).some(({ kind }) => kind === "exploreDeck"));

  game.droneReserve = 0;
  const depleted = { ...game, colonyDrones: 0 };
  assert(!options(depleted).some((move) => move.kind === "exploreMine" && move.staff));
  assert(options(depleted).some((move) => move.kind === "exploreMine" && !move.staff));
  game = play(game, { kind: "exploreMine", slot: 1, staff: true });
  assert.deepEqual(game.players[2]!.sectors.at(-1), { slot: 1, kind: "mine", drones: 1 });
  assert.equal(game.colonyDrones, ship - 1);
});

test("il riordino manuale convalida ogni slot e applica insieme la disposizione scelta e la costruzione", () => {
  let game = createGame(seats(2), 11);
  const used = [0, 1, 2, 4, 5, 6, 8, 9, 10, 11];
  const buildings = BUILDING_IDS.filter((id) => BUILDINGS[id].slots === 1).slice(0, used.length);
  game.players[0]!.buildings = buildings.map((id, index) => ({ id, slot: used[index]!, drones: index % 2 }));
  game.players[0]!.credits = 20;
  game = play(game, { kind: "chooseRole", role: "engineer" });
  const build = { kind: "build", building: "technologyAcademy", slot: 10, rearrange: true } as const;
  assert(options(game).some((option) => option.kind === "build" && option.rearrange && option.building === build.building));
  const positions = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  for (const move of [build, { ...build, positions: used }, { ...build, positions: [8, ...positions.slice(1)] }]) {
    assert.deepEqual(applyMove(game, "p0", { revision: game.revision, move }), { ok: false, error: "illegalMove" });
  }
  assert.deepEqual(game.players[0]!.buildings.map(({ slot }) => slot), used);
  game = play(game, { ...build, positions });
  assert.equal(getOccupiedBuildingSlots(game.players[0]!).size, 12);
  assert.deepEqual(game.players[0]!.buildings.map(({ slot }) => slot), [...positions, 10]);
  assert.deepEqual(game.players[0]!.buildings.slice(0, used.length).map(({ id, drones }) => [id, drones]), buildings.map((id, index) => [id, index % 2]));
});

test("il carico confermato e lo svuotamento dopo il magazzino si replicano separatamente", () => {
  let game = createGame(seats(2), 14);
  game.players[0]!.goods.silicon = 1;
  game.ships[0]!.resource = "silicon";
  game.ships[0]!.loaded = 3;
  game = play(game, { kind: "chooseRole", role: "commander" });
  const state = new GameState();
  syncGameState(state, game);
  const encoder = new Encoder(state);
  const mirror = new Decoder(new GameState());
  mirror.decode(encoder.encodeAll());
  encoder.discardChanges();

  game = play(game, { kind: "loadCargo", resource: "silicon", shipId: 0 });
  syncGameState(state, game);
  mirror.decode(encoder.encode());
  assert.equal(mirror.state.phase, "warehouse");
  assert.equal(mirror.state.ships[0]!.loaded, 4);
  const { id, kind, playerId, resource, amount, loaded, shipId } = mirror.state.motions[0]!;
  assert.deepEqual({ id, kind, playerId, resource, amount, loaded, shipId }, {
    id: game.revision, kind: "cargoLoaded", playerId: "p0", resource: "silicon", amount: 1, loaded: 4, shipId: 0,
  });
  encoder.discardChanges();
  for (let index = 0; index < 2; index++) game = play(game, { kind: "store", keepTypes: [], keepOne: null });
  syncGameState(state, game);
  mirror.decode(encoder.encode());
  assert.equal(mirror.state.ships[0]!.loaded, 0);
  assert.equal(mirror.state.ships[0]!.resource, "");
});

test("una fase Magazzino salvata mantiene le conferme già ricevute", () => {
  const game = createGame(seats(3), 14);
  Object.assign(game, { phase: "warehouse", activeRole: "commander", roleOwnerSeat: 2, activeSeat: 0, phaseTurns: 1 });
  assert.equal(updateSavedGame(game), true);
  assert.deepEqual(Object.keys(game.warehouseTurns ?? {}), ["p0", "p1"]);
  assert.equal(updateSavedGame(game), false);
  assert.deepEqual(getLegalMoves(game, "p2"), []);
  assert.deepEqual(getLegalMoves(game, "p1"), [{ kind: "store", keepTypes: [], keepOne: null }]);
});

test("le tessere e i trasferimenti legali registrano un solo effetto per revisione", () => {
  let game = createGame(seats(2), 19);
  assert.deepEqual(game.motions, []);
  game = play(game, { kind: "chooseRole", role: "explorer" });
  const stale = applyMove(game, "p0", { revision: game.revision - 1, move: { kind: "exploreMine", slot: 1 } });
  assert.deepEqual(stale, { ok: false, error: "staleRevision" });
  assert.deepEqual(game.motions, []);
  game = play(game, { kind: "exploreMine", slot: 1 });
  assert.deepEqual(game.motions.at(-1), { id: game.revision, kind: "sectorPlaced", slot: 1, playerId: "p0" });
  game = play(game, { kind: "pass" });
  game = play(game, { kind: "chooseRole", role: "engineer" });
  game = play(game, { kind: "build", building: "tradeModule", slot: 0 });
  assert.deepEqual(game.motions.at(-1), { id: game.revision, kind: "buildingPlaced", slot: 0, playerId: "p1" });
  game = play(game, { kind: "pass" });
  game = play(game, { kind: "chooseRole", role: "recruiter" });
  game = play(game, { kind: "recruitPrivilege", take: true });
  for (let turn = 0; turn < 30; turn++) {
    const [from, to] = turn % 2 === 0 ? ["parking", "sector:0"] as const : ["sector:0", "parking"] as const;
    game = play(game, { kind: "transferDrone", from, to });
    assert.deepEqual(game.motions.at(-1), { id: game.revision, kind: "droneTransferred", from, to, playerId: "p0" });
  }
  assert.equal(game.motions.length, 24);
  assert.deepEqual(game.motions.map(({ id }) => id), Array.from({ length: 24 }, (_, index) => game.revision - 23 + index));
});

test("punteggio: VP base anche inattivi, bonus attivi e spareggio", () => {
  const game = createGame(seats(3), 17);
  const [first, second, third] = game.players;
  first!.buildings.push({ id: "galacticMonument", slot: 0, drones: 1 }, { id: "technologyAcademy", slot: 2, drones: 0 });
  first!.prestige = 5;
  second!.goods.energy = 1;
  assert.deepEqual(calculateFinalResults(game).map((score) => [score.playerId, score.totalPrestige, score.rank]), [[first!.id, 15, 1], [second!.id, 0, 2], [third!.id, 0, 3]]);
  third!.goods.energy = 1;
  assert.deepEqual(calculateFinalResults(game).map(({ rank }) => rank), [1, 2, 2]);
});

test("il Monumento conta le Strutture non produttive e il Consiglio conta anche gli impianti vuoti", () => {
  const game = createGame(seats(2), 17);
  const player = active(game);
  player.buildings.push(
    { id: "galacticMonument", slot: 0, drones: 1 },
    { id: "guildCouncil", slot: 2, drones: 1 },
    { id: "tradeNode", slot: 4, drones: 0 },
    { id: "smallSiliconRefinery", slot: 5, drones: 0 },
    { id: "crystalSynthesizer", slot: 6, drones: 0 },
  );
  assert.equal(calculateFinalResults(game)[0]!.bonusPrestige, 6);
  player.buildings[0]!.drones = 0;
  assert.equal(calculateFinalResults(game)[0]!.bonusPrestige, 3);
});

test("Accademia e Fortezza applicano i bonus finali solo quando sono attive", () => {
  const game = createGame(seats(2), 17);
  const player = active(game);
  player.prestige = 11;
  player.parkingDrones = 4;
  player.buildings.push({ id: "technologyAcademy", slot: 0, drones: 1 }, { id: "mercenaryFortress", slot: 2, drones: 1 });
  assert.equal(calculateFinalResults(game)[0]!.bonusPrestige, 4);
  player.parkingDrones++;
  player.buildings[1]!.drones = 0;
  assert.equal(calculateFinalResults(game)[0]!.bonusPrestige, 2);
  player.buildings[0]!.drones = 0;
  player.buildings[1]!.drones = 1;
  assert.equal(calculateFinalResults(game)[0]!.bonusPrestige, 2);
});
test("la Dogana Centrale attiva assegna da quattro a sette VP e lo stato pubblico oscura i totali", () => {
  const game = createGame(seats(2), 17);
  const player = game.players[0]!;
  player.prestige = 9;
  player.buildings.push({ id: "centralCustoms", slot: 0, drones: 1 });
  for (const [sectors, expected] of [[1, 4], [9, 4], [10, 5], [11, 6], [12, 7]] as const) {
    player.sectors = Array.from({ length: sectors }, (_, slot) => ({ kind: "mine", slot, drones: 0 }));
    assert.equal(calculateFinalResults(game)[0]!.bonusPrestige, expected);
  }
  const state = new GameState();
  syncGameState(state, game);
  assert.deepEqual(state.players.map(({ prestige }) => prestige), [-1, -1]);
  game.phase = "finished";
  syncGameState(state, game);
  assert.equal(state.players[0]!.prestige, 9);
});

test("una partita persistita prima delle nuove regole conserva plance e rifornisce l’offerta", () => {
  const original = createGame(seats(2), 5);
  original.sectorDeck.unshift(...original.offer.splice(0));
  const { sectorShuffleSeed, explorerDrewExtra, privateShipments, producerPrivilegeChoices, ...old } = original;
  void [sectorShuffleSeed, explorerDrewExtra, privateShipments, producerPrivilegeChoices];
  const restored = old as GamePosition;
  updateSavedGame(restored);
  updateSavedGame(restored);
  assert.equal(restored.revision, 2);
  assert.equal(restored.offer.length, 3);
  assert.deepEqual(restored.players, original.players);
});
function checkPieces(game: GamePosition): void {
  const sectors = { ...(game.supply?.sectors ?? SECTOR_SUPPLY) };
  const stock = { ...game.buildingStock };
  let drones = game.droneReserve + game.colonyDrones;
  for (const kind of [...game.sectorDeck, ...game.discardedSectors, ...game.offer]) sectors[kind]--;
  sectors.mine -= game.minesRemaining;
  for (const player of game.players) {
    drones += player.parkingDrones;
    assert.equal(new Set(player.sectors.map(({ slot }) => slot)).size, player.sectors.length);
    assert(player.sectors.length <= BOARD_SLOTS);
    assert.equal(getOccupiedBuildingSlots(player).size, player.buildings.reduce((n, tile) => n + BUILDINGS[tile.id].slots, 0));
    assert(player.credits >= 0 && RESOURCE_IDS.every((resource) => player.goods[resource] >= 0));
    for (const tile of player.sectors) {
      sectors[tile.kind]--;
      drones += tile.drones;
      assert(tile.drones >= 0 && tile.drones <= 1);
    }
    for (const tile of player.buildings) {
      stock[tile.id]++;
      drones += tile.drones;
      assert(tile.drones >= 0 && tile.drones <= BUILDINGS[tile.id].maxDrones);
    }
  }
  assert(Object.values(sectors).every((count) => count === 0));
  assert(BUILDING_IDS.every((id) => stock[id] === getBuildingStock(id, game.playerCount) && game.buildingStock[id] >= 0));
  assert.equal(drones, PLAYER_COUNT_RULES[game.playerCount].droneReserve + game.playerCount);
}

test("il registro associa la gilda e il ruolo alla scelta e alle azioni successive", () => {
  let game = play(createGame(seats(2), 21), { kind: "chooseRole", role: "explorer" });
  assert.equal(game.events[0]!.role, undefined);
  assert.deepEqual(game.events.at(-1), {
    id: 2, round: 1, playerId: "p0", role: "explorer", roleChoice: true, message: "Pilota 0 sceglie Esploratore.",
  });
  game = play(game, { kind: "exploreMine", slot: 1 });
  game = play(game, { kind: "exploreOffer", index: 0, slot: 1 });
  assert.deepEqual(game.events.slice(-2).map(({ playerId, role }) => [playerId, role]), [["p0", "explorer"], ["p1", "explorer"]]);
  const state = new GameState();
  syncGameState(state, game);
  assert.equal(state.events[1]?.roleChoice, true);
  assert.equal(state.events[2]?.roleBenefit, "Miniera al posto del Settore");
  assert.equal(state.events.at(-1)?.role, "explorer");
  assert.equal(state.events.at(-1)?.roleBenefit, "");
});

test("i bot valutano lo spazio che resta al Produttore secondo l’ordine delle prossime scelte", () => {
  const game = createGame(seats(3), 21);
  game.activeSeat = 1;
  game.players[1]!.sectors.push({ kind: "energy", slot: 1, drones: 1 }, { kind: "energy", slot: 2, drones: 1 });
  game.players[2]!.sectors = [0, 1, 2, 3].map((slot) => ({ kind: "energy", slot, drones: 1 }));
  Object.assign(game.ships[1]!, { resource: "silicon", loaded: 5 });
  Object.assign(game.ships[2]!, { resource: "helium3", loaded: 6 });
  game.market = ["silicon", "helium3", "titanium"];
  const penultimate = { ...game, firstOfficerSeat: 0, rolePicks: 1 };
  const last = { ...game, firstOfficerSeat: 2, rolePicks: 2 };
  for (const quick of [false, true]) {
    const producer = (position: GamePosition) => rankBotMoves(position, "p1", "balanced", quick)
      .find(({ move }) => move.kind === "chooseRole" && move.role === "producer")!.score;
    assert(producer(last) > producer(penultimate));
  }
});

test("una vendita che blocca la merce di un rivale ha un vantaggio misurabile", () => {
  const game = createGame(seats(3), 21);
  game.players[1]!.goods.crystals = 1;
  game.players[2]!.goods.energy = 1;
  const trade = play(game, { kind: "chooseRole", role: "merchant" });
  assert.equal(marketDenial(trade, "crystals"), 4);
  assert.equal(marketDenial(trade, "energy"), 0);
});

test("le personalità danno priorità diverse ai Settori utili in apertura", () => {
  const game = play(createGame(seats(2), 21), { kind: "chooseRole", role: "explorer" });
  game.offer = ["energy", "crystals"];
  const score = (personality: Parameters<typeof rankBotMoves>[2], index: number) =>
    rankBotMoves(game, "p0", personality).find(({ move }) => move.kind === "exploreOffer" && move.slot === 1 && move.index === index)!.score;
  assert(score("shipping", 0) > score("trade", 0));
  assert(score("trade", 1) > score("shipping", 1));
  assert(rankBotMoves(game, "p0", "building").find(({ move }) => move.kind === "exploreMine")!.score
    > rankBotMoves(game, "p0").find(({ move }) => move.kind === "exploreMine")!.score);
});

test("l’Esperto simula mosse legali senza dipendere dall’ordine reale del mazzo o dal Prestigio rivale", () => {
  const game = createGame(seats(2), 21, "p0", { botProfiles: [{ playerId: "p0", difficulty: "expert", personality: "balanced" }] });
  const snapshot = structuredClone(game);
  const move = new BotAI().chooseMove(game, "p0");
  assert(move);
  assert.deepEqual(game, snapshot);
  assert(applyMove(game, "p0", { revision: game.revision, move }).ok);
  game.sectorDeck.reverse();
  game.sectorShuffleSeed++;
  game.players[1]!.prestige = 40;
  assert.deepEqual(new BotAI().chooseMove(game, "p0"), move);
});

test("il bot sceglie il Cargo che limita la spedizione avversaria a parità di carico proprio", () => {
  let game = createGame(seats(2), 21);
  game.players[0]!.goods.energy = 2;
  game.players[1]!.goods.titanium = 6;
  game = play(game, { kind: "chooseRole", role: "commander" });
  const snapshot = structuredClone(game);
  const bot = new BotAI();
  assert.deepEqual(bot.chooseMove(game, "p0"), { kind: "loadCargo", resource: "energy", shipId: 1 });
  assert.deepEqual(game, snapshot);

  game.players[1]!.prestige = 12;
  game.sectorDeck.reverse();
  assert.deepEqual(rankBotMoves(game, "p0"), rankBotMoves(snapshot, "p0"));
});

test("i bot completano 16 partite da due a cinque e Colyseus replica gli aggiornamenti", () => {
  for (const count of [2, 3, 4, 5] as const) {
    for (let seed = 0; seed < 4; seed++) {
      let game = createGame(seats(count), seed);
      const bot = new BotAI();
      const publicState = new GameState();
      syncGameState(publicState, game);
      const encoder = new Encoder(publicState);
      const mirror = Reflection.decode(Reflection.encode(encoder)) as Decoder<GameState>;
      mirror.decode(encoder.encodeAll());
      encoder.discardChanges();

      assert.equal(rankBotMoves(game, "p0").length, options(game).length);
      assert.deepEqual(applyMove(game, "p1", { revision: game.revision, move: options(game)[0] }), { ok: false, error: "notYourTurn" });
      assert.deepEqual(applyMove(game, "p0", { revision: 0, move: options(game)[0] }), { ok: false, error: "staleRevision" });
      for (let turns = 0; game.phase !== "finished" && turns < 2000; turns++) {
        const move = bot.chooseMove(game, active(game).id);
        assert(move);
        game = play(game, move);
        checkPieces(game);
        if (seed === 0) {
          syncGameState(publicState, game);
          mirror.decode(encoder.encode());
          encoder.discardChanges();
          assert.deepEqual(mirror.state.toJSON(), publicState.toJSON());
          assert.equal(mirror.state.sectorDeckSize, game.sectorDeck.length);
          assert(!Object.hasOwn(mirror.state.toJSON(), "sectorDeck"));
        }
      }
      assert.equal(game.phase, "finished", `partita ${count}p, seme ${seed}`);
      assert.equal(game.results.length, count);
    }
  }
});
