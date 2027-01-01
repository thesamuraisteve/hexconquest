# Changelog

All notable changes to **HexConquest** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2025-01-01

### Added
- **Procedural Seeded Hex Map Generator**: Shareable seeds with **Skirmish**, **Standard**, and **Continental** map presets, Mountain choke points, defensive Forests, Gold Mines, Water tiles, and guaranteed Capital-to-Capital passable connectivity.
- **Connected Supply Economy & Encirclement**: BFS supply line validation from Fortress Capitals; severed hexes show dashed amber borders + caution hatches, yield 0 gold, incur -2 combat penalty, and suffer -2 HP/turn attrition.
- **5-Unit Tactical Roster & Merging**: Militia, Shield Wall, Knight, Artillery (2-hex safe bombardment), and Bastion Tower (+2 DEF adjacent aura & 3-hex vision), plus Militia + Militia → Knight merging.
- **Deterministic Hover Combat Preview**: Live tooltip displaying exact damage dealt/counter-attack, remaining HP, outcome badges (`LETHAL`, `SAFE`, `FAVORABLE`, `DANGER`), tactical modifiers, and supply-cut alerts before clicking.
- **3-Tier Tactical AI** (*Easy*, *Tactical*, *Commander*): Threat gradient mapping, Gold Mine expansion, emergency Capital defense, supply-bottleneck flanking, and focus fire.
- **High-DPI Canvas Renderer & War-Room UX**: Elevation-aware polygon hit-testing at any zoom/DPR, dual-stroke territory borders, unit move/projectile/capture animations, Undo Move stack (`Z` / `Ctrl+Z`), optional Fog of War toggle (`F`), shareable seed URLs, keyboard shortcuts (`E`, `Z`, `R`, `F`, `M`, `1`–`5`, `Esc`), battle log, victory/defeat stats modal, and mutable Web Audio SFX.
- **Automated Testing & CI/CD**: 20 Vitest unit tests covering axial math, map generation, supply BFS, combat previews, undo stack, and AI tactics, plus GitHub Actions CI and GitHub Pages deployment workflows.
