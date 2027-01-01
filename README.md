# â¬¡ HexConquest

[![CI](https://github.com/thesamuraisteve/hexconquest/actions/workflows/ci.yml/badge.svg)](https://github.com/thesamuraisteve/hexconquest/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/thesamuraisteve/hexconquest/actions/workflows/pages.yml/badge.svg)](https://thesamuraisteve.github.io/hexconquest/)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-4ade80.svg)](#architecture)

A crisp, fast, deeply replayable **turn-based hex-grid territory & supply strategy game vs AI** â€” inspired by *Slay*, *The Battle of Polytopia*, and *Into the Breach* â€” built with strict TypeScript, high-DPI HTML5 Canvas, synthesized Web Audio, and **zero runtime dependencies**.

> **Play live in your browser:** [https://thesamuraisteve.github.io/hexconquest/](https://thesamuraisteve.github.io/hexconquest/)

---

## Key Features

- **Seeded Procedural Hex Maps**: Shareable seed codes (`?seed=IRON-4821&size=standard&diff=tactical`) across **Skirmish**, **Standard**, and **Continental** board sizes with guaranteed land connectivity, symmetrical starting footholds, Mountain choke points, defensive Forests, and contested Gold Mines.
- **Connected Supply Lines & Encirclement**: Territory must remain connected to your **Fortress Capital** via friendly passable hexes. Flanking an enemy bottleneck severs their supply line â€” cut-off hexes display dashed amber borders, produce **0 gold**, suffer a **-2 combat penalty**, and inflict **-2 HP attrition** per turn!
- **Deterministic Tactical Combat Preview**: Hover any valid target before clicking to inspect exact damage dealt, counter-attack damage, remaining HP, terrain/flanking/Bastion aura modifiers, and **Supply-Cut alerts** (`âš¡ Severs N enemy hexes`).
- **Tactical Unit Roster & Merging**: Recruit 5 distinct unit types or **merge 2 Militia into a fresh full-HP Knight**.
- **3-Tier Smart Tactical AI** (*Easy*, *Tactical*, *Commander*): Evaluates threat gradients, rushes Gold Mines, defends threatened Capitals, focuses fire on wounded troops, uses Artillery safely at range 2, and actively flanks supply bottlenecks.
- **Polished War-Room UX**: High-DPI elevation-shaded Canvas renderer with pan & zoom, animated unit movement & artillery arcs, **Undo Move** stack (`Z` / `Ctrl+Z`), optional **Fog of War** toggle (`F`), battle log, victory/defeat stats summary, and mutable Web Audio SFX (`M`).

---

## Unit Roster

| Hotkey | Unit | Cost | Upkeep | HP | ATK | DEF | MOV | RNG | Tactical Role |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `1` | **Militia** | 10g | 1g | 10 | 5 | 3 | 1 | 1 | Cheap frontline capture. **Merge 2 Militia â†’ Knight**. |
| `2` | **Shield Wall** | 18g | 2g | 18 | 5 | 8 | 1 | 1 | Fortified heavy infantry to lock down choke points & Gold Mines. |
| `3` | **Knight** | 22g | 3g | 14 | 9 | 5 | 2 | 1 | Fast heavy cavalry for breakthroughs, flanking, and mine raids. |
| `4` | **Artillery** | 26g | 4g | 9 | 8 | 2 | 1 | 2 | 2-hex ranged bombardment with **0 counter-attack damage**. |
| `5` | **Bastion Tower** | 20g | 2g | 20 | 6 | 9 | 0 | 1 | Static fortress granting **+2 DEF aura** to adjacent allies & 3-hex vision. |

## Terrain Modifiers

| Terrain | Passable | Move Cost | Defense Bonus | Gold / Turn |
| :--- | :---: | :---: | :---: | :---: |
| **Plains** | Yes | 1 | +0 | +1g |
| **Forest** | Yes | 2 | +2 | +1g |
| **Gold Mine** | Yes | 1 | +1 | +5g |
| **Fortress Capital** | Yes | 1 | +3 | +6g (+2 HP/turn heal) |
| **Mountain** | No | â€” | â€” | 0g (choke point) |
| **Deep Water** | No | â€” | â€” | 0g |

---

## Controls & Keyboard Shortcuts

- **Click** a friendly unit to see valid moves (emerald), captures (mint), merges (cyan), melee attacks (crimson), and ranged bombardments (orange).
- **Drag** to pan the map; **Mouse Wheel** to zoom toward cursor.
- **`E`** â€” End Turn
- **`Z` / `Ctrl+Z`** â€” Undo Last Move (within current turn)
- **`1`â€“`5`** â€” Quick-select unit from recruitment bar
- **`F`** â€” Toggle Fog of War
- **`M`** â€” Mute / Unmute synthesized SFX
- **`R`** â€” Open New Map / Seed dialog
- **`Esc`** â€” Clear selection / close modal

---

## Quick Start (Local Development)

Requires **Node.js 20+** and **npm**.

```bash
git clone https://github.com/thesamuraisteve/hexconquest.git
cd hexconquest
npm install
npm run dev
```

Open [http://localhost:4173](http://localhost:4173) in your browser. Changes to `src/**/*.ts` automatically rebuild `assets/app.js`.

### Commands

```bash
npm run typecheck   # Strict TypeScript check (tsc --noEmit)
npm run build       # Production minified bundle -> assets/app.js
npm test            # Run Vitest unit test suite (20 tests)
```

---

## Architecture

HexConquest separates pure deterministic game rules from rendering and DOM wiring, enabling fast headless testing and a 100% static GitHub Pages bundle:

```text
hexconquest/
â”œâ”€â”€ index.html              # Static entry point
â”œâ”€â”€ assets/
â”‚   â”œâ”€â”€ style.css           # War-room tactical HUD & responsive layout
â”‚   â””â”€â”€ app.js              # Minified esbuild bundle (zero runtime deps)
â”œâ”€â”€ src/
â”‚   â”œâ”€â”€ types.ts            # Core domain interfaces & snapshots
â”‚   â”œâ”€â”€ constants.ts        # Unit stats, terrain rules, AI difficulty presets
â”‚   â”œâ”€â”€ hex.ts              # Axial hex math, polygon & zoomed hit-testing
â”‚   â”œâ”€â”€ rng.ts              # Deterministic FNV-1a + Mulberry32 seeded PRNG
â”‚   â”œâ”€â”€ mapgen.ts           # Balanced procedural map generator + connectivity checks
â”‚   â”œâ”€â”€ supply.ts           # BFS supply network, economy breakdown, Fog of War
â”‚   â”œâ”€â”€ combat.ts           # Reachability, flanking/terrain combat preview, merging
â”‚   â”œâ”€â”€ engine.ts           # Turn loop, recruitment, action resolution, undo stack
â”‚   â”œâ”€â”€ ai.ts               # Multi-difficulty tactical AI & threat gradient evaluator
â”‚   â”œâ”€â”€ audio.ts            # Procedural Web Audio SFX synthesizer
â”‚   â”œâ”€â”€ renderer.ts         # High-DPI Canvas renderer, borders, animations
â”‚   â”œâ”€â”€ url.ts              # Shareable seed URL parser & serializer
â”‚   â””â”€â”€ main.ts             # App controller, HUD, tooltips, keyboard shortcuts
â””â”€â”€ tests/
    â”œâ”€â”€ hex.test.ts
    â”œâ”€â”€ mapgen-supply.test.ts
    â”œâ”€â”€ combat-engine.test.ts
    â””â”€â”€ ai.test.ts
```

---

## Contributing & Security

- Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines.
- To report a security issue, see [SECURITY.md](./SECURITY.md).
- Release history is tracked in [CHANGELOG.md](./CHANGELOG.md).

## License

MIT Â© 2025 HexConquest Contributors â€” see [LICENSE](./LICENSE).
