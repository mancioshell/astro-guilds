# Astro Guilds

<img src="./docs/astro-guilds-logo.svg" alt="Astro Guilds orbital logo" width="640">

Astro Guilds is a turn-based space strategy game for 2–5 players. Lead a guild, settle new sectors, build production facilities, and earn Prestige by shipping goods. You can play with friends, bots, or both.

[Game rules](#game-rules) · [Run locally](#run-locally) · [Deploy to Vercel](#deploy-to-vercel)

## Game rules

### Setup

Create a room, choose the number of seats, and share the invite link. Any empty seats become bots at launch. Choose the first **First Officer** by agreement, drawing lots, or voting. In a vote, seating order breaks ties and decides who starts if nobody votes.

Open **Bot della partita** in the lobby to set each bot's difficulty and personality. Each setting can also be drawn at random when the match starts. **Cadet** uses a less precise evaluation, **Veteran** uses the full heuristic strategy, and **Expert** adds bounded Monte Carlo Tree Search to strategic choices. Expert simulations sample possible hidden Sector decks and estimate opponents' Prestige from public information. Balanced, Shipper, Trader, and Builder personalities emphasize different sources of income and Prestige as the game moves from opening to endgame. Every difficulty weighs its advantage against the opportunities a move creates for rivals.

Each guild has 12 spaces for Sectors and Mines and another 12 for Structures. Each guild starts with one Sector. The table shows starting Sectors in order from the First Officer. The Colony Ship starts with one Drone per player, in addition to the Drone reserve below.

| Guilds | Credits per guild | Starting Sectors | Drone reserve | Prestige pool | Cargo capacities |
| --- | ---: | --- | ---: | ---: | --- |
| 2 | 3 | 1 Silicon, 1 Energy | 40 | 65 | 4, 6 |
| 3 | 2 | 2 Silicon, 1 Energy | 55 | 75 | 4, 5, 6 |
| 4 | 3 | 2 Silicon, 2 Energy | 75 | 100 | 5, 6, 7 |
| 5 | 4 | 3 Silicon, 2 Energy | 95 | 122 | 6, 7, 8 |

When creating a five-player room, you can select the Deluxe Prestige reserve of 126 points. The classic reserve of 122 points is the default.

Enable **Balanced Game** when creating a room to use a base price of 8 Credits for the Research Lab and 7 Credits for the Logistics Center. Each guild whose starting Sector is Energy receives one fewer Credit than the amount in the table. The option is available for any player count and can be combined with the Deluxe Prestige reserve.

| Resource | Sectors at 2 | Goods at 2 | Sectors at 3–5 | Goods at 3–5 | Market price |
| --- | ---: | ---: | ---: | ---: | ---: |
| Energy | 7 | 8 | 10 | 10 | 0 |
| Silicon | 9 | 9 | 12 | 11 | 1 |
| Helium-3 | 8 | 9 | 11 | 11 | 2 |
| Titanium | 6 | 7 | 9 | 9 | 3 |
| Crystals | 5 | 7 | 8 | 9 | 4 |

Sector totals include the starting tiles. There are also 5 Mines at two players and 8 Mines at three to five players. The Structure supply contains 29 tiles at two players and 49 at three to five players. Each guild can build at most one copy of any Structure.

### Round sequence

1. Starting with the First Officer, the active guild selects an available role. Confirming the selection claims any Credits on that role and starts its phase.
2. The guild that selected the role receives its privilege. Each guild then gets the role's action, starting with the choosing guild and proceeding clockwise unless the phase is simultaneous. The Researcher has no shared action.
3. At three to five players, each guild selects one role per round. At two players, the two guilds alternate selections until each has chosen three roles.
4. After the last phase, place one Credit on each unselected role. The First Officer moves to the next seat and all roles become available again.

There are six shared-action roles. One Researcher is added in games with two or four players. Five-player games use both Researchers.

### Roles

| Role | Shared action | Privilege for choosing the role |
| --- | --- | --- |
| **Explorer** | Place one face-up Sector on a free space or pass. | You may take a Mine instead of a Sector. |
| **Engineer** | Buy one Structure and place it on your board, or pass. | You may take a 1 Credit discount on this build. |
| **Recruiter** | Receive Drones from the Colony Ship and assign or move Drones on your board. | You may take one extra Drone from the general reserve before distribution. |
| **Producer** | Take all the goods your guild can produce from the available supply, or pass. | After the other guilds have acted, you may take one extra unit of a resource you produced and that is still in supply. |
| **Merchant** | Sell one good to the Galactic Market or pass. | You may collect one extra Credit if you sell. |
| **Commander** | Load Cargo ships, then store the goods left in your inventory. | You may collect one extra Prestige on your first shipment in this phase. |
| **Researcher** | — | You may take one Credit. |

### Exploring and building

The face-up offer contains one more Sector than the number of players whenever enough tiles are available. At the end of Exploration, discard the unclaimed tiles and reveal a fresh offer. Reshuffle the discards when the deck runs out. Filling all 12 Sector spaces prevents further tile placement.

To build, pay the Structure's cost. Each staffed Mine can reduce the cost by 1 Credit up to the Structure's limit. You can choose how many Mines to use, independently of the Engineer's privilege. Large Structures take two side-by-side spaces in one row. The rearrangement control lets you move existing Structures to make room and keeps their assigned Drones in place.

### Recruiting and producing

The Colony Ship distributes its Drones one at a time, beginning with the Recruiter and proceeding clockwise. Each guild can reassign its existing Drones as well as newly received ones. Any Drone in reserve parking must be assigned while a job is still open on that guild's board.

When creating the room, choose simultaneous or turn-order Drone assignment. Simultaneous assignment is the default. The choice applies to every Recruiter phase of that game. In turn order, the Recruiter assigns and confirms first, followed by the other guilds clockwise.

After all confirmations, refill the Colony Ship with one Drone per empty slot on Structures across all guilds, with a minimum of the player count. If the general reserve falls short, load what remains and finish the game at the end of the round.

A staffed Energy Sector produces one unit directly. Other goods require both a staffed Sector and an available Drone in a matching production facility. The common supply limits how much a guild can take when it acts. Each guild can accept its full available output or pass. Passing leaves those goods in the supply for subsequent guilds.

An active Research Lab can award Credits for variety. Producing two, three, four, or five different goods offers one, two, three, or five Credits respectively. The Producer's extra good is resolved after the production round.

The Producer is a delicate choice because it supplies the other guilds too. If the next guild chooses Merchant or Commander, it gets first access to the Market or Cargo holds and can leave the Producer near the end of the action order. After the last role pick of a round, check who becomes First Officer and which roles reopen.

### Trading, shipping, and storage

- **Market.** Sell up to one unit on your turn. The market has four slots and normally accepts only distinct resource types. An active Trading Node permits duplicate types while a slot is open. The fourth sale closes the phase immediately and returns all four goods to the supply. If each guild has had a turn and the market still has space, it keeps its contents. The price table shows base prices, and any extra Credits from the role or Structures can be accepted or waived separately.
- **Shipping.** You must load if you can. Choose a resource type, then use a compatible Cargo ship that can load the most units of that type. Each ship carries a single type, and each type can occupy only one public ship. You earn 1 Prestige per unit shipped, plus any accepted bonuses. An active Spaceport Base can ship all your units of a chosen type privately once per Shipping phase. Turns continue until nobody can load anything else.
- **Storage.** Keep as many complete resource types as your active Warehouses allow. You can keep one additional unit in basic storage when a different type remains. Excess goods return to the supply. Every guild can confirm storage as soon as it is ready. Full Cargo ships unload only after the last confirmation, and partial ships keep their cargo.

### Final round and scoring

The current round becomes the final round when a guild fills its 12 Structure spaces, the Colony Ship cannot be refilled as required, or the shared Prestige pool runs out. Finish every remaining role in that round. Shipments continue to award Prestige after the pool has been exhausted.

Your final score combines Prestige earned during play, base VP from every Structure you own, and bonuses from active Large Structures. Your personal Prestige is hidden from the other guilds until final scoring.

| Active Large Structure | Bonus at game end |
| --- | --- |
| Technology Academy | 1 VP per three Drones you own, including those in parking |
| Guild Council | 1 VP per small production facility and 2 VP per other production facility, even if unstaffed |
| Galactic Monument | 1 VP per non-production Structure you own, including the Monument |
| Mercenary Fortress | 1 VP per four Prestige earned during play |
| Central Customs | 4 VP for up to nine Sectors and Mines, then 5, 6, or 7 VP for ten, eleven, or twelve |

The highest score wins. Ties are broken by the sum of remaining Credits and individual units of goods. If those totals also tie, the guilds share the same position.

## Run locally

Use Node.js 22.13 or later.

```bash
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Create a room and copy its invitation link. The in-game Structure catalog is available in every phase. The help button next to the Market explains sale prices and bonuses.

In the default Next.js mode, local rooms are stored in SQLite at `.astro-data/rooms.sqlite`. Suspend a match to find it under your ongoing games in the same browser. To play on the same local network, run `npm run dev -- --hostname 0.0.0.0` and share the host computer's local IP address.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Check server and client TypeScript. |
| `npm test` | Run rule scenarios, bot simulations, and SQLite and Colyseus integration tests. |
| `npm run build` and `npm start` | Build and serve the production app. |

### Optional Colyseus server

Run `npm run dev:colyseus` to start the standalone server for local play. Set `NEXT_PUBLIC_ASTRO_ENDPOINT=http://127.0.0.1:2567` in `.env.local` before starting or building Next.js. Standalone rooms are held in memory. To try the persistent Vercel transport locally, set `NEXT_PUBLIC_ASTRO_TRANSPORT=colyseus` and start the app with `vercel dev`.

## Deploy to Vercel

Use the **Next.js** preset and enable **Fluid Compute** and **System Environment Variables** in your Vercel project settings. Run `vercel link` from your checkout to obtain `orgId` and `projectId` in the local `.vercel/project.json` file.

Link **Upstash for Redis** to the Vercel project in **Production**. Verify that Vercel shows either both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or both `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Use a read/write token and keep the same Redis database across deployments so saved games remain available.

In GitHub, open **Settings → Secrets and variables → Actions**. Use repository secrets or secrets in the `production` environment. The two IDs can also be stored as Actions variables.

| Name | Where it comes from |
| --- | --- |
| `VERCEL_TOKEN` | An access token for the account or team that can deploy the project and read its environment variable configuration. |
| `VERCEL_ORG_ID` | The `orgId` from `.vercel/project.json`. |
| `VERCEL_PROJECT_ID` | The `projectId` from `.vercel/project.json`. |

The [deployment workflow](./.github/workflows/deploy-vercel.yml) runs on every push to `main`. You can also run it from **Actions → Deploy to Vercel → Run workflow**. It checks the linked Redis configuration, deploys Next.js and Colyseus to the same Vercel project, then tests a production match and reconnection. GitHub's `production` environment and the workflow summary both show the production URL.

The browser uses `/api/game` for room creation, joining, and restoring a saved seat. It uses Colyseus over WebSocket at `/api/colyseus` for moves and state updates. When Vercel closes a connection, the browser opens a new one and uses its seat token to recover the match from Redis. Each started match keeps its human seats until they are explicitly abandoned. Ending a connection or suspending a match leaves its saved state available under **Ongoing games** in the same browser.

[Vercel's GitHub Actions guide](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel) · [WebSockets on Vercel](https://vercel.com/docs/functions/websockets) · [Connect Upstash Redis](https://upstash.com/docs/redis/howto/vercelintegration)

## Project layout

- [app/](./app) contains the Next.js pages and game API. [client/src/](./client/src) contains the React interface.
- [shared/](./shared) contains the Structure catalog, setup rules, and game protocol.
- [server/src/logic/RulesEngine.ts](./server/src/logic/RulesEngine.ts) validates moves and applies game rules. [server/src/ai/](./server/src/ai) contains the bots.
- [server/src/hosted/](./server/src/hosted) manages persistent rooms. [server/src/rooms/](./server/src/rooms) contains the standalone Colyseus room.

The interface uses Tailwind CSS and [Lucide icons](https://lucide.dev/license).
