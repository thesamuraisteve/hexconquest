# Contributing to HexConquest

Thank you for your interest in contributing to **HexConquest**!

## Development Workflow

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the local dev server with live esbuild bundling:
   ```bash
   npm run dev
   ```
4. Ensure all checks pass before opening a pull request:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```

## Coding Guidelines

- **Zero Runtime Dependencies**: Keep `dependencies` empty in `package.json`. Browser code must remain 100% self-contained.
- **Pure Simulation Modules**: Keep game mechanics in `src/hex.ts`, `src/mapgen.ts`, `src/supply.ts`, `src/combat.ts`, `src/engine.ts`, and `src/ai.ts` free of DOM/Canvas references so they stay fast and unit-testable in Node.
- **Strict TypeScript**: Avoid `any` and ensure `npm run typecheck` passes with zero errors.
- **Tests Required**: Add or update Vitest tests in `tests/` for gameplay rules, AI improvements, or bug fixes.

## Pull Requests

- Use the provided Pull Request template and summarize your changes clearly.
- Keep PRs focused on a single feature, balance tweak, or bug fix.
