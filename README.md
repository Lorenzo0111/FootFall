# Footfall

**One maze. Everyone walks it. The crowd wears it down.**

Footfall is a daily maze for a whole subreddit, built on Devvit Web for Reddit's Game of the Day Hackathon 2026.

Every day there is a single maze for the whole community. Each walk leaves footprints on the stone floor. When enough people have stepped on the same tile, it **collapses into a wall**, signed with the name of the person who took the last step. The obvious routes close during the day, so late players have to find new ones, and the game pays them more for it. At midnight UTC the maze **fossilizes**: a pinned comment keeps the map of what the community did that day.

---

## How to play

1. **Open today's post.** The feed card shows today's maze with a heatmap of footprints and the walls the crowd has sealed so far.
2. **Walk it once.** Tap _Walk today's maze_ and go from the green sun (entrance, bottom left) to the stairs (exit, top right).
   - **Swipe** to run along a corridor until the next junction.
   - **Tap** a tile to walk there along the best route.
   - **Arrow keys / WASD** or the on-screen pad move one step (Shift + arrow runs).
3. **Your footprints stay.** If your walk pushes a tile over the limit, it collapses and **bears your name**. Tap any wall to see who sealed it and when.
4. **Come back tomorrow.** A new maze is generated every day. Keep your streak going (you get one free missed day per week).

After your official walk you can practice on the same maze as often as you like. Practice walks don't count and leave no footprints. Every past maze can also be replayed in practice from the **Fossils** tab.

### Wear, collapses and cracks

- Every tile counts how many official walks crossed it today (once per walk).
- A tile collapses when its wear reaches `max(minThreshold, ceil(k · √explorers today))`. The limit grows with the crowd, so collapses come at a similar pace in a 50-person subreddit and in a 50,000-person one.
- Before a tile becomes a wall, the server checks that the maze can still be solved. If the collapse would cut the maze in two, the tile **cracks** instead: you can still walk on it, but it costs 2 steps. **The maze can always be solved.**
- The entrance, the exit, the tiles right next to them, the relics and special tiles never collapse.
- **Erosion:** walls older than 6 hours crumble back into cracked floor, so the maze keeps opening up during the day.
- Your walk uses the maze **as it was when you started**. A collapse that happens while you're walking won't trap you.

### Scoring

```
score = (1000 + efficiency + rarity + relics) × era
```

| Part           | How it works                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Efficiency** | Up to +300, for staying close to the shortest route that existed when you started.                                      |
| **Rarity**     | Each tile you cross adds `20 / (1 + wear)`. Tiles nobody has walked yet are worth the most.                             |
| **Relics**     | +100 for each of the 3 golden amphoras hidden away from the main paths.                                                 |
| **Era**        | ×1.0 to ×1.5, depending on how much of the maze had already collapsed when you started. This makes up for playing late. |

Each walk has a step limit of 3× the shortest route, which keeps a single player from wearing down the whole maze.

### Weekly modifiers (UTC)

| Day      | Modifier                                                                |
| -------- | ----------------------------------------------------------------------- |
| Mon, Fri | **Classic**                                                             |
| Tue, Sat | **Dust Storm**: you can only see about 3 tiles around you               |
| Wed      | **Turnstiles**: carved arrows can only be crossed in their direction    |
| Thu      | **Key & Gate**: the exit is behind a bronze gate, so find the key first |
| Sun      | **Grand Sunday**: a bigger 19×19 maze                                   |

### Leaderboards, titles and Reddit integration

- Leaderboards for **Today**, **This week** (sum of daily scores) and **Longest streaks**.
- **User flair** shows your title and streak: _Pathfinder_ (3-day streak), _Relic Hunter_ (10 relics), _Wallmaker_ (10 walls sealed).
- **Share in comments** posts your result as a Wordle-style emoji map. It only posts when you press the button.
- **Daily post**: the scheduler creates a new post at midnight UTC.
- **Fossil comment**: also at midnight, yesterday's post gets a pinned comment with the final heatmap, the top score, the rarest path and the _Wallmaker of the day_.
- **Live updates**: collapses show up on everyone's board in realtime, with an animation and sound, while you watch.
- Your **Snoovatar** is your token on the board.

---

## For moderators

Install the app on your subreddit. On install it creates today's post. After that, the scheduler posts a new maze every day at 00:00 UTC.

**Subreddit menu (moderators only):**

- _Footfall: open today's maze_: creates today's post if it is missing and opens it.
- _Footfall: summon demo ghosts_: bots walk today's maze and wear it down. They are labelled as ghosts everywhere (the counter shows "+N ghosts") and never appear on leaderboards.
- _Footfall: build demo archive_: simulates up to 14 past days with ghosts so the Fossils tab isn't empty.

**App settings:**

| Setting                       | Default | Meaning                                                          |
| ----------------------------- | ------- | ---------------------------------------------------------------- |
| Wear factor k                 | 1.5     | Higher means slower collapses                                    |
| Minimum collapse threshold    | 3       | Wear needed to collapse a tile in small communities              |
| Wall erosion (hours)          | 6       | 0 disables erosion                                               |
| Demo ghosts per hour          | 0       | For demo communities only: adds labelled ghosts every 15 minutes |
| Give players a Footfall flair | on      | Title + streak flair                                             |

Ghosts exist because the mechanic needs a crowd. A brand-new test community of fewer than 200 members would otherwise never see a collapse. They are always clearly labelled.

---

## Architecture

```
src/
  shared/core/   pure game logic, used by both client and server (unit-tested)
    maze.ts        seeded generator: recursive backtracker + braiding (~60% of dead ends removed) + modifiers
    path.ts        Dijkstra over (tile, has-key) states, BFS flood fill
    rules.ts       wear, collapse threshold, collapse/crack resolution, erosion, era
    run.ts         move replay and validation, scoring
    bots.ts        noisy shortest-path walkers (ghosts, simulation)
    simulate.ts    plays a whole day with bots (tuning, demo archive)
    emoji.ts       share / fossil emoji maps
    players.ts     ghost name and display names
  server/        Devvit Web server (Hono), state in Redis
    core/runs.ts   start/submit, with the WATCH/MULTI/EXEC transaction for wear & collapses
    core/rollover.ts  daily post, fossil, archive
    routes/api.ts  /api/state, /api/splash, /api/run/start, /api/run/submit,
                   /api/leaderboard, /api/fossil/:day, /api/archive, /api/share
    routes/internal.ts  triggers, scheduler, moderator menu & forms
  client/        React + Canvas 2D
    splash.tsx     inline feed card (animated heatmap with ghost footprints)
    game.tsx       expanded game
    render/board.ts  canvas renderer: 2.5D stone, heat, footprints, collapse FX, fog
    walk.ts        input queue and movement
    audio.ts       all sound synthesized with WebAudio (no audio files)
```

**Trust model.** The client only sends the list of moves (`UDLR…`). The server replays them on the grid snapshot it locked when the walk started. It checks walls, gates, one-way arrows, the step limit, that the walk ends at the exit, and a minimum plausible time. Then it computes the score itself. You get one official walk per user per day.

**Concurrency.** A submit reads the grid, the wear and the meta inside an optimistic Redis transaction (`WATCH` → `MULTI` → `EXEC`). In that transaction it applies erosion, adds the new wear and resolves collapses (with a solvability check for each tile), then writes everything at once. If the transaction conflicts, it retries with exponential backoff. The changes are broadcast on a realtime channel for that day.

**Rollover.** The midnight job is idempotent. An `INCR` lock makes sure there is only ever one post and one fossil comment per day, even if the job runs twice.

### Redis keys

| Key                                           | Type   | Content                                                                                            |
| --------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------- |
| `day:{d}:meta`                                | hash   | layout, status, version, players, ghosts, postId                                                   |
| `day:{d}:grid`                                | string | one char per tile (`#` stone, `.` floor, `~` cracked, `X` sealed, `K`/`L` key/gate, `^v<>` arrows) |
| `day:{d}:wear`                                | string | wear per tile                                                                                      |
| `day:{d}:sealed`                              | hash   | tile → who sealed it and when                                                                      |
| `day:{d}:start` / `:runs`                     | hash   | user → locked snapshot / validated run                                                             |
| `day:{d}:lb`, `week:{w}:lb`, `lb:best-streak` | zset   | leaderboards                                                                                       |
| `day:{d}:sealers`                             | zset   | walls sealed per user (fossil stats)                                                               |
| `user:{name}`                                 | hash   | streak, shield, totals                                                                             |
| `days`                                        | zset   | archive index                                                                                      |

### Tuning (bot simulation)

`pnpm simulate` plays 7 days with bots for different crowd sizes and values of `k`. With the defaults (k = 1.5, minimum threshold 3, erosion 6 h):

| Explorers/day | Peak sealed | Sealed at midnight | Shortest route at midnight vs. morning |
| ------------- | ----------- | ------------------ | -------------------------------------- |
| 15            | 20%         | 14%                | 1.8×                                   |
| 50            | 36%         | 21%                | 1.9×                                   |
| 200           | 50%         | 32%                | 2.5×                                   |
| 1000          | 52%         | 36%                | 2.3×                                   |

The maze closes noticeably during the day, stays solvable, and keeps a similar feel from tiny to large communities.

---

## Development

Requires Node 24 and pnpm.

```bash
pnpm install
pnpm test             # unit tests + typecheck + lint + format check
pnpm format           # apply Prettier
pnpm simulate         # balance simulation
pnpm preview          # offline preview at http://localhost:5174/game.html (no Reddit login)
pnpm dev              # devvit playtest on your test subreddit
pnpm run deploy       # tests, then devvit upload
```

`pnpm preview` runs the real API routes inside Vite. It replaces Devvit's Redis, Reddit and realtime services with in-memory stand-ins (`tools/preview/`). Helpers:

- `/game.html?user=alice`: play as a different user
- `/__preview/ghosts?n=20`: make ghosts walk, and watch the collapses arrive live
- `/__preview/archive`: fill the Fossils tab
- `/__preview/post?day=2026-11-14`: view a post from a past day

All graphics are drawn in code (Canvas 2D and CSS) and all sounds are synthesized. The project contains no image or audio assets.

## License

[MIT](LICENSE). Parts derived from the Devvit template keep their original BSD-3-Clause notice, see [NOTICE](NOTICE).
