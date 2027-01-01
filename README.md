# HexConquest

[![CI](https://github.com/thesamuraisteve/hexconquest/actions/workflows/ci.yml/badge.svg)](https://github.com/thesamuraisteve/hexconquest/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/thesamuraisteve/hexconquest/actions/workflows/pages.yml/badge.svg)](https://thesamuraisteve.github.io/hexconquest/)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)](./LICENSE)

**Play in your browser:** [https://thesamuraisteve.github.io/hexconquest/](https://thesamuraisteve.github.io/hexconquest/)

![HexConquest tactical hex-grid gameplay preview](docs/preview.png)

HexConquest is a turn-based hex-grid strategy game built for quick, readable tactical matches against an AI opponent. Expand from your Fortress Capital, hold Gold Mines to fund your army, protect your supply lines, and push through choke points to capture the enemy Capital.

It runs completely client-side in TypeScript and HTML5 Canvas with zero runtime dependencies and synthesized Web Audio sound effects.

---

## How It Plays

- **Capture the enemy Capital to win.** Both sides start on opposite ends of a seeded procedural hex map with a Fortress Capital and a small foothold.
- **Keep your supply lines intact.** Every owned hex must trace a passable land route back to your Capital. If an enemy flanks a narrow bridge and cuts a pocket off, those hexes switch to dashed amber borders, stop producing gold, suffer a -2 combat penalty, and take 2 HP attrition each turn.
- **Know the math before you commit.** Hovering any valid attack target shows exact damage dealt, counter-attack damage, remaining HP, terrain/flanking/Bastion bonuses, and whether capturing that hex will sever enemy supply.
- **Merge Militia on the front line.** Move one friendly Militia (`MLT`) onto another to combine them into a fresh, full-HP Knight (`KNT`).
- **Share exact maps.** Every match has a shareable URL seed (such as `?seed=IRON-4821&size=standard&diff=tactical`) across **Skirmish**, **Standard**, and **Continental** board sizes, plus optional **Fog of War** and single-turn **Undo**.

---

## Units

| Key | Badge | Unit | Cost | Upkeep | HP | ATK | DEF | MOV | RNG | Role |
| :-: | :-: | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| `1` | `MLT` | **Militia** | 10g | 1g | 10 | 5 | 3 | 1 | 1 | Cheap capture infantry. Two Militia can merge into a Knight. |
| `2` | `SHD` | **Shield Wall** | 18g | 2g | 18 | 5 | 8 | 1 | 1 | Heavy frontline anchor for Gold Mines and mountain passes. |
| `3` | `KNT` | **Knight** | 22g | 3g | 14 | 9 | 5 | 2 | 1 | Fast shock cavalry for flanking, raids, and breaking bottlenecks. |
| `4` | `ART` | **Artillery** | 26g | 4g | 9 | 8 | 2 | 1 | 2 | Fires from 2 hexes away with zero counter-attack damage. |
| `5` | `BST` | **Bastion Tower** | 20g | 2g | 20 | 6 | 9 | 0 | 1 | Immobile fort that grants +2 DEF to adjacent allies and 3-hex vision. |

## Terrain

| Terrain | Passable | Move Cost | Defense | Gold / Turn | Notes |
| :--- | :-: | :-: | :-: | :-: | :--- |
| **Plains** | Yes | 1 | +0 | +1g | Open ground for fast advances. |
| **Forest** | Yes | 2 | +2 | +1g | Slows movement but gives strong defensive cover. |
| **Gold Mine** | Yes | 1 | +1 | +5g | Primary economic objective on the map. |
| **Fortress Capital** | Yes | 1 | +3 | +6g | Anchors supply lines and heals garrisoned units +2 HP/turn. |
| **Mountain** | No | — | — | 0g | Impassable choke point. |
| **Deep Water** | No | — | — | 0g | Impassable sea barrier. |

---

## Controls

- **Left-click** a friendly unit to see valid moves, captures, merges, melee strikes, and ranged bombardments.
- **Click** a unit in **Recruit Units** (or press `1`–`5`) to highlight every open supplied spawn hex on the map, then click any highlighted green hex to deploy.
- **Drag** to pan the map; **Mouse Wheel** to zoom toward the cursor.
- **`E`** — End Turn
- **`Z` / `Ctrl+Z`** — Undo last move (within your current turn)
- **`F`** — Toggle Fog of War
- **`M`** — Mute / unmute sound effects
- **`R`** — Open New Map dialog
- **`Esc`** — Cancel recruitment, clear selection, or close a dialog

---

## Running Locally

Requires **Node.js 20+** and **npm**.

```bash
git clone https://github.com/thesamuraisteve/hexconquest.git
cd hexconquest
npm install
npm run dev
```

Visit [http://localhost:4173](http://localhost:4173). Edits under `src/` rebuild `assets/app.js` automatically.

### Useful Scripts

```bash
npm run typecheck   # Strict TypeScript check (tsc --noEmit)
npm run build       # Minified production bundle -> assets/app.js
npm test            # Run Vitest unit test suite
```

---

## Project Layout

Game rules, map generation, supply BFS, combat math, and AI live in pure TypeScript modules separated from Canvas rendering and DOM controls:

```text
hexconquest/
├── index.html              # Static entry page
├── assets/
│   ├── style.css           # Tactical HUD layout and styling
│   └── app.js              # Bundled client output (zero runtime deps)
├── src/
│   ├── types.ts            # Shared domain interfaces
│   ├── constants.ts        # Unit stats, terrain rules, AI presets
│   ├── hex.ts              # Axial hex coordinates and hit-testing
│   ├── rng.ts              # Deterministic seeded PRNG (FNV-1a + Mulberry32)
│   ├── mapgen.ts           # Symmetrical procedural maps + connectivity checks
│   ├── supply.ts           # BFS supply network, economy, Fog of War
│   ├── combat.ts           # Reachability, combat preview, flanking, merges
│   ├── engine.ts           # Turn loop, recruitment, actions, undo stack
│   ├── ai.ts               # Easy / Tactical / Commander AI opponent
│   ├── audio.ts            # Procedural Web Audio synthesizer
│   ├── renderer.ts         # High-DPI Canvas board, units, overlays, popups
│   ├── url.ts              # Shareable seed URL parsing and serialization
│   └── main.ts             # App controller, HUD wiring, shortcuts
└── tests/                  # Vitest suite covering hex math, mapgen, supply, combat, AI
```

---

## Contributing & License

- Contributions and bug reports are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md).
- Security reporting instructions are in [SECURITY.md](./SECURITY.md).
- Release history is tracked in [CHANGELOG.md](./CHANGELOG.md).
- Released under the [MIT License](./LICENSE).
