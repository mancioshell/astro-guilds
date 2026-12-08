# Astro Guilds

<img src="./docs/astro-guilds-logo.svg" alt="Astro Guilds orbital logo" width="640">

Astro Guilds is a turn-based space strategy game for 2–5 players. Lead a guild, settle new sectors, build production facilities, and earn Prestige by shipping goods. You can play with friends, bots, or both.

[Game rules](#game-rules) · [Run locally](#run-locally) · [Deploy to Vercel](#deploy-to-vercel)

## Game rules

### Setup

Create a room, choose the number of seats, and share the invite link. Any empty seats become bots at launch. Choose the first **First Officer** by agreement, drawing lots, or voting. In a vote, seating order breaks ties and decides who starts if nobody votes.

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

Assignment is simultaneous by default. Any guild can request turn order before the last confirmation. In that case, the Recruiter confirms first, followed by the other guilds in order. Any Drones already placed stay where they are and can be reassigned before reconfirming.

After all confirmations, refill the Colony Ship with one Drone per empty slot on Structures across all guilds, with a minimum of the player count. If the general reserve falls short, load what remains and finish the game at the end of the round.

A staffed Energy Sector produces one unit directly. Other goods require both a staffed Sector and an available Drone in a matching production facility. The common supply limits how much a guild can take when it acts. Each guild can accept its full available output or pass. Passing leaves those goods in the supply for subsequent guilds.

An active Research Lab can award Credits for variety. Producing two, three, four, or five different goods offers one, two, three, or five Credits respectively. The Producer's extra good is resolved after the production round.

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

Run `npm run dev:colyseus` to start the separate game server. Set `NEXT_PUBLIC_ASTRO_ENDPOINT=http://127.0.0.1:2567` in `.env.local` before starting or building Next.js. The standalone Colyseus server holds rooms in memory. The Vercel workflow uses the persistent Next.js API mode.

## Deploy to Vercel

Create or link a Vercel project using the **Next.js** preset and **Node.js 22.x**. Run `vercel link` from your checkout to obtain `orgId` and `projectId` in the local `.vercel/project.json` file.

In GitHub, open **Settings → Secrets and variables → Actions**. Add the configuration below as repository secrets or in the `production` environment. The two IDs can also be stored as Actions variables.

| Name | Where it comes from |
| --- | --- |
| `VERCEL_TOKEN` | An access token for the account or team that can deploy the project and manage its environment variables. |
| `VERCEL_ORG_ID` | The `orgId` from `.vercel/project.json`. |
| `VERCEL_PROJECT_ID` | The `projectId` from `.vercel/project.json`. |

On the default branch, open **Actions → Deploy to Vercel → Run workflow** and choose a Redis mode.

| Redis mode | Additional configuration |
| --- | --- |
| `linked` | Default. Use Redis already configured in the Vercel project's Production environment. The app accepts `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` or the `KV_REST_API_URL` and `KV_REST_API_TOKEN` pair. |
| `existing` | Add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` as GitHub secrets. Use the read/write REST token from the database's Upstash console. The workflow verifies access and saves the values in Vercel Production. |
| `provision` | Add `UPSTASH_EMAIL` and `UPSTASH_API_KEY` as GitHub secrets. The workflow reuses a matching Upstash database or creates one on the free plan, verifies access, and saves the credentials in Vercel Production. The optional Actions variable `UPSTASH_REDIS_REGION` sets the AWS primary region for new databases and defaults to `us-east-1`. |

Reuse the same Redis database for later deployments so saved rooms remain available. The [deployment workflow](./.github/workflows/deploy-vercel.yml) runs the test suite, checks Redis configuration, builds the full app and API, and publishes them to Vercel. The workflow summary shows the deployment URL.

[Vercel's GitHub Actions guide](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel) · [Vercel access tokens](https://vercel.com/account/tokens) · [Upstash REST credentials](https://upstash.com/docs/redis/features/restapi) · [Upstash database provisioning](https://upstash.com/docs/devops/developer-api/redis/create_database_global)

## Project layout

- [app/](./app) contains the Next.js pages and game API. [client/src/](./client/src) contains the React interface.
- [shared/](./shared) contains the Structure catalog, setup rules, and game protocol.
- [server/src/logic/RulesEngine.ts](./server/src/logic/RulesEngine.ts) validates moves and applies game rules. [server/src/ai/](./server/src/ai) contains the bots.
- [server/src/hosted/](./server/src/hosted) manages persistent rooms. [server/src/rooms/](./server/src/rooms) contains the standalone Colyseus room.

The interface uses Tailwind CSS and [Lucide icons](https://lucide.dev/license).
