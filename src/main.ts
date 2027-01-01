import { applyAIAction, chooseNextAIAction } from './ai';
import { SoundEngine } from './audio';
import { calculateCombatPreview, getValidTargets, type ValidTargets } from './combat';
import {
  DIFFICULTY_CONFIG,
  FACTION_META,
  TERRAIN_DEFS,
  UNIT_DEFS,
  UNIT_ROSTER_ORDER,
} from './constants';
import {
  canRecruitAt,
  createGame,
  endTurn,
  executeUnitAction,
  recruitUnit,
  undoLastMove,
} from './engine';
import { HexRenderer } from './renderer';
import { generateSeedCode } from './rng';
import { computeEconomy } from './supply';
import { parseConfigFromSearch, sanitizeSeed, serializeConfigToSearch } from './url';
import type {
  CombatPreview,
  Difficulty,
  GameConfig,
  GameState,
  HexKey,
  MapSize,
  UnitType,
} from './types';

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element #${id}`);
  return el;
}

class HexConquestApp {
  private state: GameState;
  private renderer: HexRenderer;
  private sound = new SoundEngine();

  private selectedKey: HexKey | null = null;
  private hoveredKey: HexKey | null = null;
  private recruitUnitType: UnitType | null = null;
  private validTargets: ValidTargets | null = null;
  private recruitableKeys = new Set<HexKey>();

  private aiBusy = false;
  private isDragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastClientX = 0;
  private lastClientY = 0;
  private toastTimer: number | null = null;

  private canvas: HTMLCanvasElement;
  private tooltipEl: HTMLElement;

  constructor() {
    this.canvas = $('game-canvas') as HTMLCanvasElement;
    this.tooltipEl = $('combat-tooltip');
    this.renderer = new HexRenderer(this.canvas);

    const initialConfig = this.readConfigFromUrl();
    this.state = createGame(initialConfig);
    this.renderer.fitBoard(this.state.radius);

    this.bindUI();
    this.bindCanvasEvents();
    this.bindKeyboard();
    this.syncControlsToConfig();
    this.renderHUD();
    this.startLoop();
  }

  private readConfigFromUrl(): GameConfig {
    return parseConfigFromSearch(window.location.search);
  }

  private updateUrlParams(): void {
    const search = serializeConfigToSearch(this.state.config);
    const nextUrl = `${window.location.pathname}${search}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }

  private startNewGame(config: GameConfig): void {
    this.aiBusy = false;
    this.selectedKey = null;
    this.recruitUnitType = null;
    this.validTargets = null;
    this.recruitableKeys.clear();
    this.state = createGame(config);
    this.renderer.fitBoard(this.state.radius);
    this.updateUrlParams();
    this.syncControlsToConfig();
    this.hideModal('victory-modal');
    this.hideModal('newgame-modal');
    this.sound.play('turn');
    this.renderHUD();
  }

  private syncControlsToConfig(): void {
    ($('seed-input') as HTMLInputElement).value = this.state.config.seed;
    ($('size-select') as HTMLSelectElement).value = this.state.config.mapSize;
    ($('diff-select') as HTMLSelectElement).value = this.state.config.difficulty;
    $('seed-badge').textContent = this.state.config.seed;
    $('diff-badge').textContent = DIFFICULTY_CONFIG[this.state.config.difficulty].label;

    const fogBtn = $('btn-fog');
    fogBtn.classList.toggle('active', this.state.config.fogOfWar);
    fogBtn.textContent = this.state.config.fogOfWar ? 'Fog: ON' : 'Fog: OFF';
  }

  private bindUI(): void {
    $('btn-end-turn').addEventListener('click', () => this.handleEndTurn());
    $('btn-undo').addEventListener('click', () => this.handleUndo());
    $('btn-new-game').addEventListener('click', () => this.showModal('newgame-modal'));
    $('btn-close-newgame').addEventListener('click', () => this.hideModal('newgame-modal'));
    $('btn-help').addEventListener('click', () => this.showModal('help-modal'));
    $('btn-close-help').addEventListener('click', () => this.hideModal('help-modal'));
    $('btn-center').addEventListener('click', () => this.renderer.fitBoard(this.state.radius));

    $('btn-cancel-recruit').addEventListener('click', () => {
      this.clearSelection();
      this.renderHUD();
    });

    $('btn-fog').addEventListener('click', () => {
      this.state.config.fogOfWar = !this.state.config.fogOfWar;
      this.updateUrlParams();
      this.syncControlsToConfig();
      this.renderHUD();
    });

    $('btn-mute').addEventListener('click', () => {
      const muted = this.sound.toggleMute();
      const btn = $('btn-mute');
      btn.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
      btn.classList.toggle('active', !muted);
    });

    $('btn-share-seed').addEventListener('click', async () => {
      this.updateUrlParams();
      try {
        await navigator.clipboard.writeText(window.location.href);
        this.flashToast(`Copied seed link (${this.state.config.seed})`);
      } catch {
        this.flashToast(`Seed: ${this.state.config.seed}`);
      }
    });

    $('btn-random-seed').addEventListener('click', () => {
      ($('seed-input') as HTMLInputElement).value = generateSeedCode();
    });

    $('btn-start-match').addEventListener('click', () => {
      const seedRaw = ($('seed-input') as HTMLInputElement).value.trim();
      const mapSize = ($('size-select') as HTMLSelectElement).value as MapSize;
      const difficulty = ($('diff-select') as HTMLSelectElement).value as Difficulty;
      this.startNewGame({
        seed: sanitizeSeed(seedRaw),
        mapSize,
        difficulty,
        fogOfWar: this.state.config.fogOfWar,
      });
    });

    $('btn-rematch').addEventListener('click', () => {
      this.startNewGame({
        ...this.state.config,
        seed: generateSeedCode(),
      });
    });

    $('btn-replay-seed').addEventListener('click', () => {
      this.startNewGame({ ...this.state.config });
    });

    // Build unit recruitment buttons with 1-5 quick-recruit hotkeys & matching board type badges
    const rosterEl = $('unit-roster');
    rosterEl.innerHTML = '';
    UNIT_ROSTER_ORDER.forEach((uType, idx) => {
      const def = UNIT_DEFS[uType];
      const btn = document.createElement('button');
      btn.className = 'unit-card';
      btn.dataset.unit = uType;
      btn.title = `${def.description} (Press ${idx + 1})`;
      btn.innerHTML = `
        <div class="unit-card-top">
          <span class="unit-name">
            <kbd>${idx + 1}</kbd>
            <span>${def.name}</span>
            <span class="unit-code">${def.shortName}</span>
          </span>
          <span class="unit-cost-wrap">
            <span class="unit-cost">${def.cost}g</span>
            <span class="unit-upkeep">-${def.upkeep}/t</span>
          </span>
        </div>
        <div class="unit-stats">
          <span>HP <strong>${def.maxHp}</strong></span>
          <span>ATK <strong>${def.attack}</strong></span>
          <span>DEF <strong>${def.defense}</strong></span>
          ${
            def.range > 1
              ? `<span>RNG <strong>${def.range}</strong></span>`
              : `<span>MOV <strong>${def.movement}</strong></span>`
          }
        </div>
      `;
      btn.addEventListener('click', () => this.toggleRecruitMode(uType));
      rosterEl.appendChild(btn);
    });

    window.addEventListener('resize', () => {
      this.renderer.resize();
    });
  }

  private bindCanvasEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.dragMoved = false;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;

      if (this.isDragging) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        if (Math.hypot(dx, dy) > 4) {
          this.dragMoved = true;
        }
        if (this.dragMoved) {
          this.renderer.panBy(dx, dy);
        }
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }

      const hit = this.renderer.hitTest(e.clientX, e.clientY, this.state);
      if (hit !== this.hoveredKey) {
        this.hoveredKey = hit;
        this.updateCanvasCursor();
        this.updateInspectorAndTooltip();
      } else if (this.hoveredKey) {
        this.positionTooltip(e.clientX, e.clientY);
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      if (!this.dragMoved) {
        const hit = this.renderer.hitTest(e.clientX, e.clientY, this.state);
        this.handleHexClick(hit);
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoveredKey = null;
      this.canvas.classList.remove('cursor-pointer');
      this.updateInspectorAndTooltip();
      this.hideTooltip();
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        this.renderer.zoomAt(e.clientX, e.clientY, factor);
      },
      { passive: false },
    );
  }

  private updateCanvasCursor(): void {
    if (!this.hoveredKey || this.aiBusy || this.state.winner !== null) {
      this.canvas.classList.remove('cursor-pointer');
      return;
    }

    if (this.recruitUnitType && this.recruitableKeys.has(this.hoveredKey)) {
      this.canvas.classList.add('cursor-pointer');
      return;
    }

    if (
      this.validTargets &&
      (this.validTargets.moveKeys.has(this.hoveredKey) ||
        this.validTargets.captureKeys.has(this.hoveredKey) ||
        this.validTargets.attackKeys.has(this.hoveredKey) ||
        this.validTargets.bombardKeys.has(this.hoveredKey) ||
        this.validTargets.mergeKeys.has(this.hoveredKey))
    ) {
      this.canvas.classList.add('cursor-pointer');
      return;
    }

    const tile = this.state.tiles.get(this.hoveredKey);
    const isSelectableUnit = Boolean(
      tile?.unit && tile.unit.owner === 1 && !tile.unit.hasActed,
    );
    this.canvas.classList.toggle('cursor-pointer', isSelectableUnit);
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) return;

      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        this.handleUndo();
        return;
      }
      if (key === 'e') {
        this.handleEndTurn();
      } else if (key === 'z') {
        this.handleUndo();
      } else if (key === 'r') {
        this.showModal('newgame-modal');
      } else if (key === 'f') {
        this.state.config.fogOfWar = !this.state.config.fogOfWar;
        this.updateUrlParams();
        this.syncControlsToConfig();
        this.renderHUD();
      } else if (key === 'm') {
        const muted = this.sound.toggleMute();
        const btn = $('btn-mute');
        btn.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
        btn.classList.toggle('active', !muted);
      } else if (key >= '1' && key <= '5') {
        const uType = UNIT_ROSTER_ORDER[Number(key) - 1];
        if (uType) this.toggleRecruitMode(uType);
      } else if (key === 'escape') {
        this.clearSelection();
        this.hideModal('newgame-modal');
        this.hideModal('help-modal');
        this.renderHUD();
      }
    });
  }

  private clearSelection(): void {
    this.selectedKey = null;
    this.recruitUnitType = null;
    this.validTargets = null;
    this.recruitableKeys.clear();
    this.hideTooltip();
    this.updateCanvasCursor();
  }

  private toggleRecruitMode(uType: UnitType): void {
    if (this.aiBusy || this.state.winner !== null || this.state.activeFaction !== 1) return;

    if (this.recruitUnitType === uType) {
      this.clearSelection();
      this.renderHUD();
      return;
    }

    if (this.state.gold[1] < UNIT_DEFS[uType].cost) {
      this.flashToast(`Need ${UNIT_DEFS[uType].cost} gold for ${UNIT_DEFS[uType].name}`);
      return;
    }

    this.selectedKey = null;
    this.validTargets = null;
    this.recruitUnitType = uType;
    this.recruitableKeys.clear();

    for (const tile of this.state.tiles.values()) {
      if (canRecruitAt(this.state, tile.key, uType, 1).ok) {
        this.recruitableKeys.add(tile.key);
      }
    }

    if (this.recruitableKeys.size === 0) {
      this.flashToast('No open supplied hexes available to recruit.');
      this.recruitUnitType = null;
    } else {
      this.sound.play('select');
    }

    this.updateCanvasCursor();
    this.renderHUD();
  }

  private handleHexClick(hitKey: HexKey | null): void {
    if (this.aiBusy || this.state.winner !== null || this.state.activeFaction !== 1) return;

    if (!hitKey) {
      this.clearSelection();
      this.renderHUD();
      return;
    }

    // 1. Recruit placement mode
    if (this.recruitUnitType) {
      if (this.recruitableKeys.has(hitKey)) {
        const uType = this.recruitUnitType;
        const res = recruitUnit(this.state, hitKey, uType, true);
        if (res.ok) {
          const tile = this.state.tiles.get(hitKey)!;
          this.sound.play('recruit');
          this.renderer.addRingPulse(tile, '#34d399');
          this.renderer.addFloatingText(tile, `+${UNIT_DEFS[uType].shortName}`, '#38bdf8');
          this.clearSelection();
          // Auto-select newly recruited mobile unit so player can move it right away
          if (res.unit && !res.unit.hasActed) {
            this.selectHex(hitKey);
          }
          this.renderHUD();
          return;
        }
      }
      this.clearSelection();
      this.renderHUD();
      return;
    }

    // 2. If a unit is already selected and clicked hex is a valid target -> execute action
    if (this.selectedKey && this.validTargets) {
      const isTarget =
        this.validTargets.moveKeys.has(hitKey) ||
        this.validTargets.captureKeys.has(hitKey) ||
        this.validTargets.attackKeys.has(hitKey) ||
        this.validTargets.bombardKeys.has(hitKey) ||
        this.validTargets.mergeKeys.has(hitKey);

      if (isTarget) {
        const fromTile = this.state.tiles.get(this.selectedKey)!;
        const toTile = this.state.tiles.get(hitKey)!;
        const movingUnitId = fromTile.unit?.id;
        const res = executeUnitAction(this.state, this.selectedKey, hitKey, true);
        if (res.ok && res.preview) {
          this.playActionFeedback(res.preview, fromTile, toTile, movingUnitId);
          this.clearSelection();
          // Keep unit selected if it moved onto a friendly tile and still has adjacent attacks
          const postUnit = toTile.unit;
          if (
            res.preview.actionType === 'move' &&
            postUnit &&
            postUnit.owner === 1 &&
            !postUnit.hasActed
          ) {
            const nextTargets = getValidTargets(this.state, hitKey);
            if (nextTargets.attackKeys.size > 0 || nextTargets.bombardKeys.size > 0) {
              this.selectHex(hitKey);
            }
          }
          this.checkVictoryModal();
          this.renderHUD();
          return;
        }
      }
    }

    // 3. Otherwise select clicked friendly unit
    const clickedTile = this.state.tiles.get(hitKey);
    if (clickedTile?.unit && clickedTile.unit.owner === 1 && !clickedTile.unit.hasActed) {
      this.selectHex(hitKey);
      this.sound.play('select');
    } else {
      this.clearSelection();
    }
    this.renderHUD();
  }

  private selectHex(key: HexKey): void {
    this.selectedKey = key;
    this.recruitUnitType = null;
    this.recruitableKeys.clear();
    this.validTargets = getValidTargets(this.state, key);
    this.updateCanvasCursor();
  }

  private playActionFeedback(
    preview: CombatPreview,
    fromTile: GameState['tiles'] extends Map<string, infer T> ? T : never,
    toTile: GameState['tiles'] extends Map<string, infer T> ? T : never,
    movingUnitId?: string,
  ): void {
    if (preview.actionType === 'move') {
      if (movingUnitId) this.renderer.addUnitMove(movingUnitId, fromTile, toTile);
      this.sound.play('move');
    } else if (preview.actionType === 'capture') {
      if (movingUnitId) this.renderer.addUnitMove(movingUnitId, fromTile, toTile);
      this.renderer.addRingPulse(toTile, '#34d399');
      this.renderer.addFloatingText(toTile, 'CAPTURED!', '#4ade80');
      this.sound.play('capture');
    } else if (preview.actionType === 'merge') {
      if (movingUnitId) this.renderer.addUnitMove(movingUnitId, fromTile, toTile);
      this.renderer.addRingPulse(toTile, '#22d3ee');
      this.renderer.addFloatingText(toTile, '+KNT MERGE!', '#22d3ee');
      this.sound.play('merge');
    } else if (preview.actionType === 'bombard') {
      this.renderer.addProjectile(fromTile, toTile);
      this.renderer.addRingPulse(toTile, '#fb923c');
      this.renderer.addFloatingText(toTile, `-${preview.defenderDamage} HP`, '#fb923c');
      this.sound.play('bombard');
    } else if (preview.actionType === 'attack') {
      if (preview.willCapture && movingUnitId) {
        this.renderer.addUnitMove(movingUnitId, fromTile, toTile);
      }
      this.renderer.addRingPulse(toTile, '#f87171');
      this.renderer.addFloatingText(
        toTile,
        preview.defenderKilled ? `KO -${preview.defenderDamage} HP` : `-${preview.defenderDamage} HP`,
        '#f87171',
      );
      if (preview.attackerDamage > 0) {
        this.renderer.addFloatingText(fromTile, `-${preview.attackerDamage} HP`, '#fbbf24');
      }
      this.sound.play('attack');
    }
  }

  private handleUndo(): void {
    if (this.aiBusy || this.state.activeFaction !== 1) return;
    if (undoLastMove(this.state)) {
      this.clearSelection();
      this.sound.play('undo');
      this.flashToast('Undid last action');
      this.renderHUD();
    }
  }

  private handleEndTurn(): void {
    if (this.aiBusy || this.state.winner !== null || this.state.activeFaction !== 1) return;
    this.clearSelection();
    endTurn(this.state);
    this.sound.play('turn');
    this.renderHUD();

    if (this.state.winner !== null) {
      this.checkVictoryModal();
      return;
    }

    this.runAnimatedAITurn();
  }

  private async runAnimatedAITurn(): Promise<void> {
    this.aiBusy = true;
    this.renderHUD();

    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    await delay(260);

    for (let step = 0; step < 24; step++) {
      if (this.state.winner !== null || this.state.activeFaction !== 2) break;
      const action = chooseNextAIAction(this.state);
      if (!action) break;

      const fromTile = this.state.tiles.get(action.hexKey);
      const targetTile = action.targetKey ? this.state.tiles.get(action.targetKey) : undefined;
      const preview =
        action.kind === 'unitAction' && action.targetKey
          ? calculateCombatPreview(this.state, action.hexKey, action.targetKey)
          : null;
      const movingId = fromTile?.unit?.id;

      const ok = applyAIAction(this.state, action);
      if (!ok) break;

      const visibleToPlayer =
        !this.state.config.fogOfWar ||
        this.state.visibleToPlayer.has(action.hexKey) ||
        (action.targetKey ? this.state.visibleToPlayer.has(action.targetKey) : false);

      if (visibleToPlayer) {
        if (action.kind === 'recruit' && fromTile && action.unitType) {
          this.renderer.addRingPulse(fromTile, '#fb7185');
          this.renderer.addFloatingText(
            fromTile,
            `+${UNIT_DEFS[action.unitType].shortName}`,
            '#fb7185',
          );
        } else if (preview && fromTile && targetTile) {
          this.playActionFeedback(preview, fromTile, targetTile, movingId);
        }
        this.renderHUD();
        await delay(290);
      } else {
        this.renderHUD();
        await delay(60);
      }
    }

    if (this.state.winner === null && this.state.activeFaction === 2) {
      endTurn(this.state);
      this.sound.play('turn');
    }

    this.aiBusy = false;
    this.renderHUD();
    this.checkVictoryModal();
  }

  private renderIdleTacticalGuide(): string {
    return `
      <div class="tactical-guide">
        <div class="guide-row guide-emerald">
          <span class="guide-tag">MERGE</span>
          <span>Move <strong>MLT</strong> onto friendly <strong>MLT</strong> → fresh full-HP <strong>KNT</strong>.</span>
        </div>
        <div class="guide-row">
          <span class="guide-tag">ROLES</span>
          <span><strong>SHD</strong> anchors mines · <strong>KNT</strong> flanks 2 hexes · <strong>ART</strong> fires at range 2 (0 counter) · <strong>BST</strong> +2 DEF aura.</span>
        </div>
        <div class="guide-row guide-amber">
          <span class="guide-tag">SUPPLY</span>
          <span>Sever enemy bridges to cut gold to <strong>0g</strong> &amp; inflict <strong>-2 HP/turn</strong> attrition.</span>
        </div>
      </div>
    `;
  }

  private updateInspectorAndTooltip(): void {
    const infoEl = $('tile-inspector');
    const modeEl = $('inspector-mode');

    const inspectKey = this.hoveredKey ?? this.selectedKey;
    if (!inspectKey) {
      modeEl.textContent = 'Tactical Guide';
      infoEl.innerHTML = this.renderIdleTacticalGuide();
      this.hideTooltip();
      return;
    }

    const tile = this.state.tiles.get(inspectKey);
    if (!tile) {
      modeEl.textContent = 'Tactical Guide';
      infoEl.innerHTML = this.renderIdleTacticalGuide();
      this.hideTooltip();
      return;
    }

    modeEl.textContent = this.hoveredKey ? `Hex (${tile.q}, ${tile.r})` : 'Selected Unit';

    const fogged = this.state.config.fogOfWar && !this.state.exploredByPlayer.has(tile.key);
    const inSight = !this.state.config.fogOfWar || this.state.visibleToPlayer.has(tile.key);
    if (fogged) {
      infoEl.innerHTML = `<div class="muted">Unexplored frontier (${tile.q}, ${tile.r}). Advance units or build a Bastion Tower to scout ahead.</div>`;
      this.hideTooltip();
      return;
    }

    const tDef = TERRAIN_DEFS[tile.terrain];
    const ownerLabel = tile.owner === 0 ? 'Neutral' : FACTION_META[tile.owner].name;
    const supplyBadge =
      tile.owner === 0
        ? `<span class="pill pill-muted">${tDef.passable ? `Move ${tDef.moveCost}` : 'Impassable'}</span>`
        : tile.supplied
          ? `<span class="pill pill-ok">Supplied</span>`
          : `<span class="pill pill-warn">Cut Off (0g)</span>`;

    let unitHtml = '';
    if (tile.unit && (inSight || tile.unit.owner === 1)) {
      const uDef = UNIT_DEFS[tile.unit.type];
      const statusPill =
        tile.unit.owner === 1
          ? tile.unit.hasActed
            ? `<span class="pill pill-muted">Acted</span>`
            : `<span class="pill pill-ok">Ready</span>`
          : `<span class="pill pill-warn">Enemy</span>`;
      unitHtml = `
        <div class="inspector-unit">
          <div class="inspector-unit-head">
            <span><strong>${uDef.name}</strong> <span class="unit-code">${uDef.shortName}</span></span>
            ${statusPill}
          </div>
          <div class="inspector-unit-stats">
            HP <strong>${tile.unit.hp}/${tile.unit.maxHp}</strong> · ATK <strong>${uDef.attack}</strong> · DEF <strong>${uDef.defense}</strong> · ${
              uDef.range > 1 ? `RNG <strong>${uDef.range}</strong>` : `MOV <strong>${uDef.movement}</strong>`
            }${tile.unit.veterancy > 0 ? ` · ★${tile.unit.veterancy}` : ''}
          </div>
        </div>
      `;
    } else if (this.recruitUnitType && this.recruitableKeys.has(tile.key)) {
      const rDef = UNIT_DEFS[this.recruitUnitType];
      unitHtml = `<div class="inspector-note">Click to deploy <strong>${rDef.name}</strong> (-${rDef.cost}g) on this hex.</div>`;
    } else if (tile.terrain === 'capital') {
      unitHtml = `<div class="inspector-note">Fortress Capital heals garrisoned units +2 HP/turn and anchors supply lines.</div>`;
    } else if (tile.terrain === 'goldmine') {
      unitHtml = `<div class="inspector-note">Contested Gold Mine yields +${tDef.income}g/turn while connected to your Capital.</div>`;
    }

    infoEl.innerHTML = `
      <div class="inspector-head">
        <strong>${tDef.name}</strong>
        <span>DEF +${tDef.defenseBonus} · +${tDef.income}g</span>
      </div>
      <div class="inspector-sub">
        <span>${ownerLabel}</span>
        ${supplyBadge}
      </div>
      ${unitHtml}
    `;

    // Show floating Combat Preview Tooltip when hovering an actionable target
    if (this.hoveredKey && this.selectedKey && this.validTargets) {
      const hoveredTile = this.state.tiles.get(this.hoveredKey);
      if (hoveredTile) {
        const isActionable =
          this.validTargets.attackKeys.has(hoveredTile.key) ||
          this.validTargets.bombardKeys.has(hoveredTile.key) ||
          this.validTargets.mergeKeys.has(hoveredTile.key) ||
          this.validTargets.captureKeys.has(hoveredTile.key) ||
          this.validTargets.moveKeys.has(hoveredTile.key);

        if (isActionable) {
          const preview = calculateCombatPreview(this.state, this.selectedKey, hoveredTile.key);
          if (preview) {
            this.showTooltip(preview);
            this.positionTooltip(this.lastClientX, this.lastClientY);
            return;
          }
        }
      }
    }

    this.hideTooltip();
  }

  private showTooltip(preview: CombatPreview): void {
    const modsHtml =
      preview.modifiers.length > 0
        ? `<div class="tt-mods">${preview.modifiers
            .map(
              (m) =>
                `<span class="tt-mod ${m.side}">${m.label} ${m.value > 0 ? `+${m.value}` : m.value}</span>`,
            )
            .join('')}</div>`
        : '';

    const supplyCutHtml =
      preview.supplyCutCount > 0
        ? `<div class="tt-supply-cut">⚡ Severs ${preview.supplyCutCount} enemy hex${
            preview.supplyCutCount > 1 ? 'es' : ''
          } from supply!</div>`
        : '';

    let bodyHtml = '';
    if (preview.actionType === 'attack' || preview.actionType === 'bombard') {
      bodyHtml = `
        <div class="tt-grid">
          <div>
            <div class="tt-label">Deal</div>
            <div class="tt-val deal">-${preview.defenderDamage} HP</div>
            <div class="tt-sub">Enemy left: ${preview.defenderRemainingHp}</div>
          </div>
          <div>
            <div class="tt-label">Counter</div>
            <div class="tt-val ${preview.attackerKilled ? 'danger' : 'take'}">${
              preview.attackerDamage > 0 ? `-${preview.attackerDamage} HP` : '0 (Safe)'
            }</div>
            <div class="tt-sub">You left: ${preview.attackerRemainingHp}</div>
          </div>
        </div>
      `;
    }

    const tagClass = preview.outcomeTag.toLowerCase();
    this.tooltipEl.innerHTML = `
      <div class="tt-header">
        <span class="tt-title">${preview.summary}</span>
        <span class="tt-tag tag-${tagClass}">${preview.outcomeTag}</span>
      </div>
      ${bodyHtml}
      ${supplyCutHtml}
      ${modsHtml}
    `;
    this.tooltipEl.classList.remove('hidden');
  }

  private positionTooltip(clientX: number, clientY: number): void {
    const pad = 16;
    const rect = this.tooltipEl.getBoundingClientRect();
    let x = clientX + pad;
    let y = clientY + pad;
    if (x + rect.width > window.innerWidth - 12) {
      x = clientX - rect.width - pad;
    }
    if (y + rect.height > window.innerHeight - 12) {
      y = clientY - rect.height - pad;
    }
    this.tooltipEl.style.left = `${Math.max(8, x)}px`;
    this.tooltipEl.style.top = `${Math.max(8, y)}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.classList.add('hidden');
  }

  private renderHUD(): void {
    const pEcon = computeEconomy(this.state, 1);
    const aiEcon = computeEconomy(this.state, 2);

    $('turn-counter').textContent = `Turn ${this.state.turn}`;
    const turnBanner = $('turn-banner');
    if (this.aiBusy || this.state.activeFaction === 2) {
      turnBanner.textContent = 'Crimson Dominion Thinking…';
      turnBanner.className = 'turn-banner ai';
    } else {
      turnBanner.textContent = 'Your Turn — Azure Vanguard';
      turnBanner.className = 'turn-banner player';
    }

    // Inline Recruitment Status Banner above canvas
    const recruitBanner = $('recruit-banner');
    if (this.recruitUnitType && this.recruitableKeys.size > 0) {
      const rDef = UNIT_DEFS[this.recruitUnitType];
      $('recruit-banner-text').textContent =
        `Recruiting ${rDef.name} (${rDef.cost}g) — Click any highlighted green hex to deploy, or Esc to cancel`;
      recruitBanner.classList.remove('hidden');
    } else {
      recruitBanner.classList.add('hidden');
    }

    // Treasury & Income Breakdown
    $('gold-amount').textContent = `${this.state.gold[1]}g`;
    const netSign = pEcon.netIncome >= 0 ? '+' : '';
    const netEl = $('gold-income');
    netEl.textContent = `${netSign}${pEcon.netIncome}g/turn`;
    netEl.className = pEcon.netIncome >= 0 ? 'income-pos' : 'income-neg';

    const tilesPlusCap = pEcon.capitalIncome + pEcon.tileIncome;
    $('income-breakdown').innerHTML = `
      <span class="econ-chip pos">Tiles +${tilesPlusCap}g</span>
      <span class="econ-chip gold">Mines +${pEcon.mineIncome}g</span>
      <span class="econ-chip neg">Upkeep -${pEcon.upkeep}g</span>
    `;

    // Active ready units count & total passable land count for territory control %
    let readyUnits = 0;
    let totalPassable = 0;
    let seenEnemyTiles = 0;
    for (const tile of this.state.tiles.values()) {
      if (TERRAIN_DEFS[tile.terrain].passable) {
        totalPassable++;
      }
      if (tile.unit && tile.unit.owner === 1 && !tile.unit.hasActed) {
        readyUnits++;
      }
      if (tile.owner === 2 && this.state.exploredByPlayer.has(tile.key)) {
        seenEnemyTiles++;
      }
    }

    $('stat-tiles').textContent = `${pEcon.suppliedTiles}/${pEcon.ownedTiles}`;
    $('stat-mines').textContent = `${pEcon.minesHeld}`;
    $('stat-units').textContent = `${readyUnits}/${pEcon.unitCount}`;

    const enemyTileCount = this.state.config.fogOfWar ? seenEnemyTiles : aiEcon.ownedTiles;
    $('stat-enemy-tiles').textContent = this.state.config.fogOfWar
      ? `${seenEnemyTiles}?`
      : `${aiEcon.ownedTiles}`;

    // Territory % progress bar comparing Player vs AI across passable land hexes
    const denom = Math.max(1, totalPassable);
    const pPct = Math.round((pEcon.ownedTiles / denom) * 100);
    const aiPct = Math.round((enemyTileCount / denom) * 100);
    $('territory-player-pct').textContent = `Azure ${pPct}%`;
    $('territory-ai-pct').textContent = this.state.config.fogOfWar
      ? `Crimson ${aiPct}%?`
      : `Crimson ${aiPct}%`;
    ($('territory-bar-player') as HTMLElement).style.width = `${Math.min(100, pPct)}%`;
    ($('territory-bar-ai') as HTMLElement).style.width = `${Math.min(100 - pPct, aiPct)}%`;

    const supplyWarn = $('supply-warning');
    if (pEcon.unsuppliedTiles > 0) {
      supplyWarn.textContent = `⚠ ${pEcon.unsuppliedTiles} hex${pEcon.unsuppliedTiles > 1 ? 'es' : ''} cut off from Capital!`;
      supplyWarn.classList.remove('hidden');
    } else {
      supplyWarn.classList.add('hidden');
    }

    // Undo & End Turn buttons
    const undoBtn = $('btn-undo') as HTMLButtonElement;
    undoBtn.disabled =
      this.aiBusy || this.state.activeFaction !== 1 || this.state.undoStack.length === 0;
    undoBtn.textContent = `Undo (${this.state.undoStack.length})`;

    const endBtn = $('btn-end-turn') as HTMLButtonElement;
    endBtn.disabled = this.aiBusy || this.state.winner !== null || this.state.activeFaction !== 1;

    // Highlight unit cards
    const cards = document.querySelectorAll<HTMLButtonElement>('.unit-card');
    cards.forEach((btn) => {
      const uType = btn.dataset.unit as UnitType;
      const canAfford = this.state.gold[1] >= UNIT_DEFS[uType].cost;
      btn.classList.toggle('selected', this.recruitUnitType === uType);
      btn.disabled = this.aiBusy || this.state.winner !== null || !canAfford;
    });

    // Turn history log
    const logEl = $('turn-log');
    const logCount = this.state.log.length;
    $('log-count').textContent = `${logCount} ${logCount === 1 ? 'event' : 'events'}`;
    logEl.innerHTML = this.state.log
      .slice(0, 30)
      .map(
        (entry) => `
        <div class="log-item log-${entry.kind} faction-${entry.faction}">
          <span class="log-turn">T${entry.turn}</span>
          <span>${entry.text}</span>
        </div>
      `,
      )
      .join('');

    this.updateInspectorAndTooltip();
  }

  private checkVictoryModal(): void {
    if (this.state.winner === null) return;
    const isWin = this.state.winner === 1;
    this.sound.play(isWin ? 'victory' : 'defeat');

    $('victory-title').textContent = isWin ? 'VICTORY!' : 'DEFEAT';
    $('victory-title').className = isWin ? 'win' : 'loss';
    $('victory-reason').textContent = this.state.victoryReason ?? '';

    const s1 = this.state.stats[1];
    const s2 = this.state.stats[2];
    $('victory-stats').innerHTML = `
      <div class="vstat"><span>Turns Played</span><strong>${this.state.turn}</strong></div>
      <div class="vstat"><span>Map Seed</span><strong>${this.state.config.seed}</strong></div>
      <div class="vstat"><span>Hexes Captured</span><strong>${s1.tilesCaptured}</strong></div>
      <div class="vstat"><span>Enemies Defeated</span><strong>${s1.enemyUnitsDestroyed}</strong></div>
      <div class="vstat"><span>Units Lost</span><strong>${s1.unitsLost}</strong></div>
      <div class="vstat"><span>Militia Merges</span><strong>${s1.mergesPerformed}</strong></div>
      <div class="vstat"><span>Gold Earned</span><strong>${s1.goldEarned}g</strong></div>
      <div class="vstat"><span>AI Units Destroyed</span><strong>${s2.unitsLost}</strong></div>
    `;

    this.showModal('victory-modal');
  }

  private showModal(id: string): void {
    $(id).classList.remove('hidden');
  }

  private hideModal(id: string): void {
    $(id).classList.add('hidden');
  }

  private flashToast(msg: string): void {
    const toast = $('toast');
    toast.textContent = msg;
    toast.classList.remove('hidden');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      toast.classList.add('hidden');
      this.toastTimer = null;
    }, 2300);
  }

  private startLoop(): void {
    const tick = (now: number) => {
      this.renderer.render(
        this.state,
        {
          selectedKey: this.selectedKey,
          hoveredKey: this.hoveredKey,
          recruitUnitType: this.recruitUnitType,
          validTargets: this.validTargets,
          recruitableKeys: this.recruitableKeys,
        },
        now,
      );
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new HexConquestApp();
});
