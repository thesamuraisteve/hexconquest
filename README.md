# HexConquest

Turn-based tactical hex-grid strategy game against an adaptive AI commander.

**[Launch Live App](https://thesamuraisteve.github.io/hexconquest/)** · [Report a Bug](https://github.com/thesamuraisteve/hexconquest/issues) · [MIT License](LICENSE) · Zero Runtime Dependencies

![HexConquest UI Preview](docs/preview.png)

## Quick Start

Play directly in your browser (zero install), or run locally:

- **Browser (no install):** Open **[https://thesamuraisteve.github.io/hexconquest/](https://thesamuraisteve.github.io/hexconquest/)**
- **Run locally:**

```bash
git clone https://github.com/thesamuraisteve/hexconquest.git
cd hexconquest
npm install
npm run dev
```

<details>
<summary><strong>Installation Help &amp; Troubleshooting (Windows, PowerShell, <code>npm.cmd</code>)</strong></summary>

### Prerequisites
- **Node.js 18+** (includes `npm`) — download LTS from [nodejs.org](https://nodejs.org/)
- **Git** — download from [git-scm.com](https://git-scm.com/)

### If `npm` fails on Windows PowerShell
Windows PowerShell often blocks `npm.ps1` with:
> `npm.ps1 cannot be loaded because running scripts is disabled on this system.`

You have **three easy ways** to fix this:
1. **Use `npm.cmd` instead of `npm`** (fastest, no system changes):
   ```powershell
   npm.cmd install
   npm.cmd run build
   npm.cmd run dev
   ```
2. **Or run the commands in Command Prompt (`cmd`)** or Git Bash instead of PowerShell.
3. **Or allow local scripts for your user account** once in PowerShell, then use normal `npm`:
   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```

### Other common issues
- **`node` or `npm` is not recognized:** Install Node.js LTS from [nodejs.org](https://nodejs.org/) and close/reopen your terminal so `PATH` refreshes.
- **`npm.cmd` still not found:** Add `C:\Program Files\nodejs\` to your Windows System `PATH` or run the Node.js installer's Repair option.
- **No Node.js installed?** You do not need Node.js to use HexConquest — just open the live link at [https://thesamuraisteve.github.io/hexconquest/](https://thesamuraisteve.github.io/hexconquest/) in any modern browser.

</details>

<details>
<summary><strong>Key Features</strong></summary>

- Procedural axial hex maps with forests, hills, mountains, water chokepoints, and capturable resource cities.
- Distinct unit classes (Infantry, Cavalry, Artillery, Siege) with terrain defense modifiers, attack ranges, and supply economy.
- Tactical AI opponent that expands territory, defends threatened cities, and focuses damaged units.
- Clean high-contrast HUD, unit recruitment spawn rings, battle log, and zero runtime dependencies.

</details>

<details>
<summary><strong>How to Play & Development Scripts</strong></summary>

- Select your units to view green movement hexes and red attack targets.
- Capture neutral and enemy cities to increase gold income per turn, then recruit reinforcements on open tiles around your cities.
- Press **End Turn** when your moves are complete.

```bash
npm run build      # Compile and bundle assets/app.js
npm test           # Run hex-grid math, combat, and AI tests
```

</details>

---

Built by **[Steve (@thesamuraisteve)](https://github.com/thesamuraisteve)** · Copyright (c) 2026 Steve (@thesamuraisteve) · Released under the [MIT License](LICENSE).
