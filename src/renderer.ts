import { FACTION_META, TERRAIN_DEFS, UNIT_DEFS } from './constants';
import {
  DIRECTION_EDGE_CORNERS,
  HEX_DIRECTIONS,
  axialToPixel,
  hexCorners,
  hexKey,
  hexNeighbors,
  pixelToAxial,
  pointInPolygon,
  screenToWorldPoint,
} from './hex';
import type { ValidTargets } from './combat';
import type { GameState, HexKey, HexTile, TerrainType, Unit, UnitType } from './types';

export interface FloatingTextAnim {
  x: number;
  y: number;
  text: string;
  color: string;
  startTime: number;
  duration: number;
}

export interface RingPulseAnim {
  x: number;
  y: number;
  color: string;
  startTime: number;
  duration: number;
}

export interface UnitMoveAnim {
  unitId: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startTime: number;
  duration: number;
}

export interface ProjectileAnim {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startTime: number;
  duration: number;
}

export interface RenderContextState {
  selectedKey: HexKey | null;
  hoveredKey: HexKey | null;
  recruitUnitType: UnitType | null;
  validTargets: ValidTargets | null;
  recruitableKeys: Set<HexKey>;
}

const TERRAIN_PALETTE: Record<
  TerrainType,
  { top: string; rim: string; accent: string }
> = {
  plains: { top: '#314738', rim: '#1f2e24', accent: '#42614b' },
  forest: { top: '#213a2d', rim: '#14261d', accent: '#2f6043' },
  mountain: { top: '#475569', rim: '#273244', accent: '#94a3b8' },
  goldmine: { top: '#423925', rim: '#292214', accent: '#eab308' },
  capital: { top: '#3b344d', rim: '#211c2e', accent: '#f8fafc' },
  water: { top: '#132a46', rim: '#0b192b', accent: '#1e4b7a' },
};

export class HexRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hexSize = 38;
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private cssWidth = 800;
  private cssHeight = 600;
  private dpr = 1;

  private floatingTexts: FloatingTextAnim[] = [];
  private ringPulses: RingPulseAnim[] = [];
  private moveAnims: UnitMoveAnim[] = [];
  private projectiles: ProjectileAnim[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D canvas context');
    this.ctx = ctx;
    this.resize();
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.cssWidth = Math.max(300, Math.floor(rect.width));
    this.cssHeight = Math.max(300, Math.floor(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.floor(this.cssWidth * this.dpr);
    this.canvas.height = Math.floor(this.cssHeight * this.dpr);
  }

  public fitBoard(radius: number): void {
    this.resize();
    const boardWorldWidth = Math.sqrt(3) * this.hexSize * (radius * 2 + 2.2);
    const boardWorldHeight = 1.5 * this.hexSize * (radius * 2 + 2.2);
    const scaleX = (this.cssWidth - 40) / boardWorldWidth;
    const scaleY = (this.cssHeight - 40) / boardWorldHeight;
    this.zoom = Math.max(0.55, Math.min(1.45, Math.min(scaleX, scaleY)));
    this.panX = 0;
    this.panY = 0;
  }

  public panBy(dx: number, dy: number): void {
    this.panX += dx;
    this.panY += dy;
  }

  public zoomAt(clientX: number, clientY: number, factor: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;

    const worldBefore = this.screenToWorld(sx, sy);
    const nextZoom = Math.max(0.45, Math.min(2.4, this.zoom * factor));
    this.zoom = nextZoom;

    // Keep world point under cursor stable
    this.panX = sx - this.cssWidth / 2 - worldBefore.x * this.zoom;
    this.panY = sy - this.cssHeight / 2 - worldBefore.y * this.zoom;
  }

  public screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return screenToWorldPoint(sx, sy, {
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      panX: this.panX,
      panY: this.panY,
      zoom: this.zoom,
    });
  }

  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: this.cssWidth / 2 + this.panX + wx * this.zoom,
      y: this.cssHeight / 2 + this.panY + wy * this.zoom,
    };
  }

  /**
   * High-DPI & zoom-accurate elevation-aware hex hit-testing.
   * Normalizes pointer coords against live CSS bounding box and tests candidate
   * lifted hex polygons front-to-back so elevated tiles click cleanly.
   */
  public hitTest(clientX: number, clientY: number, state: GameState): HexKey | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const sx = ((clientX - rect.left) / rect.width) * this.cssWidth;
    const sy = ((clientY - rect.top) / rect.height) * this.cssHeight;
    const world = this.screenToWorld(sx, sy);

    const approx = pixelToAxial(world.x, world.y, this.hexSize);
    const candidateCoords = [approx, ...hexNeighbors(approx)];
    const candidateTiles: HexTile[] = [];
    for (const c of candidateCoords) {
      const t = state.tiles.get(hexKey(c.q, c.r));
      if (t) candidateTiles.push(t);
    }

    // Check frontmost (largest r) elevated faces first for crisp visual accuracy
    candidateTiles.sort((a, b) => b.r - a.r || b.q - a.q);
    for (const tile of candidateTiles) {
      const wp = axialToPixel(tile, this.hexSize);
      const elev = TERRAIN_DEFS[tile.terrain].elevation;
      const liftY = elev > 0 ? -elev * 1.4 : 0;
      const poly = hexCorners(wp.x, wp.y + liftY, this.hexSize);
      if (pointInPolygon(world.x, world.y, poly)) {
        return tile.key;
      }
    }

    return null;
  }

  public getHexScreenCenter(tile: HexTile): { x: number; y: number } {
    const wp = axialToPixel(tile, this.hexSize);
    return this.worldToScreen(wp.x, wp.y);
  }

  public addFloatingText(tile: HexTile, text: string, color: string): void {
    const wp = axialToPixel(tile, this.hexSize);
    this.floatingTexts.push({
      x: wp.x,
      y: wp.y - 12,
      text,
      color,
      startTime: performance.now(),
      duration: 1050,
    });
  }

  public addRingPulse(tile: HexTile, color: string): void {
    const wp = axialToPixel(tile, this.hexSize);
    this.ringPulses.push({
      x: wp.x,
      y: wp.y,
      color,
      startTime: performance.now(),
      duration: 550,
    });
  }

  public addUnitMove(unitId: string, fromTile: HexTile, toTile: HexTile): void {
    const fromP = axialToPixel(fromTile, this.hexSize);
    const toP = axialToPixel(toTile, this.hexSize);
    this.moveAnims.push({
      unitId,
      fromX: fromP.x,
      fromY: fromP.y,
      toX: toP.x,
      toY: toP.y,
      startTime: performance.now(),
      duration: 210,
    });
  }

  public addProjectile(fromTile: HexTile, toTile: HexTile): void {
    const fromP = axialToPixel(fromTile, this.hexSize);
    const toP = axialToPixel(toTile, this.hexSize);
    this.projectiles.push({
      fromX: fromP.x,
      fromY: fromP.y,
      toX: toP.x,
      toY: toP.y,
      startTime: performance.now(),
      duration: 320,
    });
  }

  public render(state: GameState, ui: RenderContextState, now: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Background ocean-slate radial vignette
    const bgGrad = ctx.createRadialGradient(
      this.cssWidth * 0.5,
      this.cssHeight * 0.45,
      40,
      this.cssWidth * 0.5,
      this.cssHeight * 0.5,
      Math.max(this.cssWidth, this.cssHeight) * 0.75,
    );
    bgGrad.addColorStop(0, '#131d2e');
    bgGrad.addColorStop(1, '#090e18');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Camera transform
    ctx.translate(this.cssWidth / 2 + this.panX, this.cssHeight / 2 + this.panY);
    ctx.scale(this.zoom, this.zoom);

    const fogEnabled = state.config.fogOfWar;

    // Sort tiles top-to-bottom (by r) for subtle elevation depth layering
    const orderedTiles = Array.from(state.tiles.values()).sort((a, b) => a.r - b.r || a.q - b.q);

    // Pass 1: Hex base fills, elevation bevels, terrain glyphs
    for (const tile of orderedTiles) {
      const visible = !fogEnabled || state.visibleToPlayer.has(tile.key);
      const explored = !fogEnabled || state.exploredByPlayer.has(tile.key);
      this.drawHexBase(ctx, state, tile, visible, explored, now);
    }

    // Pass 2: Territory border outlines & supply-cut indicators
    for (const tile of orderedTiles) {
      if (tile.owner === 0) continue;
      if (fogEnabled && !state.exploredByPlayer.has(tile.key)) continue;
      this.drawTerritoryBorders(ctx, state, tile, now);
    }

    // Pass 3: Action highlights (move/capture/attack/bombard/merge/recruit)
    this.drawHighlights(ctx, state, ui, now);

    // Pass 4: Units
    this.moveAnims = this.moveAnims.filter((a) => now - a.startTime < a.duration);
    for (const tile of orderedTiles) {
      if (!tile.unit) continue;
      if (fogEnabled && tile.unit.owner !== 1 && !state.visibleToPlayer.has(tile.key)) {
        continue;
      }
      const moveAnim = this.moveAnims.find((a) => a.unitId === tile.unit!.id);
      let ux: number;
      let uy: number;
      if (moveAnim) {
        const t = Math.min(1, (now - moveAnim.startTime) / moveAnim.duration);
        const ease = 1 - (1 - t) * (1 - t);
        ux = moveAnim.fromX + (moveAnim.toX - moveAnim.fromX) * ease;
        uy = moveAnim.fromY + (moveAnim.toY - moveAnim.fromY) * ease;
      } else {
        const wp = axialToPixel(tile, this.hexSize);
        ux = wp.x;
        uy = wp.y;
      }
      const isSelected = ui.selectedKey === tile.key;
      this.drawUnit(ctx, tile.unit, ux, uy, tile.supplied || tile.owner !== tile.unit.owner, isSelected);
    }

    // Pass 5: Hover outline & animations
    if (ui.hoveredKey) {
      const hTile = state.tiles.get(ui.hoveredKey);
      if (hTile) {
        const wp = axialToPixel(hTile, this.hexSize);
        const corners = hexCorners(wp.x, wp.y, this.hexSize - 1);
        this.tracePolygon(ctx, corners);
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    this.drawAnimations(ctx, now);
    ctx.restore();
  }

  private tracePolygon(
    ctx: CanvasRenderingContext2D,
    pts: Array<{ x: number; y: number }>,
  ): void {
    if (pts.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i]!.x, pts[i]!.y);
    }
    ctx.closePath();
  }

  private drawHexBase(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tile: HexTile,
    visible: boolean,
    explored: boolean,
    now: number,
  ): void {
    const wp = axialToPixel(tile, this.hexSize);
    const elev = TERRAIN_DEFS[tile.terrain].elevation;
    const liftY = elev > 0 ? -elev * 1.4 : 0;

    if (!explored) {
      const corners = hexCorners(wp.x, wp.y, this.hexSize - 0.8);
      this.tracePolygon(ctx, corners);
      ctx.fillStyle = '#0d1522';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
      return;
    }

    const pal = TERRAIN_PALETTE[tile.terrain];

    // Extruded elevation rim underneath
    if (elev > 0) {
      const rimCorners = hexCorners(wp.x, wp.y + 3.2, this.hexSize - 0.8);
      this.tracePolygon(ctx, rimCorners);
      ctx.fillStyle = pal.rim;
      ctx.fill();
    }

    const topCorners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 0.8);
    this.tracePolygon(ctx, topCorners);
    ctx.fillStyle = pal.top;
    ctx.fill();

    // Faction territory tint overlay
    if (tile.owner !== 0) {
      const meta = FACTION_META[tile.owner];
      ctx.fillStyle = tile.supplied ? meta.fill : 'rgba(245, 158, 11, 0.14)';
      ctx.fill();
    }

    // Subtle inner bevel stroke
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Subtle Bastion Tower defense aura shimmer on protected adjacent tiles
    if (tile.owner !== 0 && visible) {
      const hasBastionAura = hexNeighbors(tile).some((n) => {
        const nt = state.tiles.get(hexKey(n.q, n.r));
        return nt?.unit && nt.unit.owner === tile.owner && UNIT_DEFS[nt.unit.type].bastionAura > 0;
      });
      if (hasBastionAura) {
        this.tracePolygon(ctx, topCorners);
        ctx.strokeStyle =
          tile.owner === 1 ? 'rgba(125, 211, 252, 0.35)' : 'rgba(253, 164, 175, 0.35)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    // Diagonal amber caution hatch on cut-off unsupplied tiles
    if (tile.owner !== 0 && !tile.supplied && visible) {
      ctx.save();
      this.tracePolygon(ctx, topCorners);
      ctx.clip();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
      ctx.lineWidth = 2;
      for (let d = -this.hexSize * 1.5; d <= this.hexSize * 1.5; d += 10) {
        ctx.beginPath();
        ctx.moveTo(wp.x + d - 20, wp.y + liftY - 24);
        ctx.lineTo(wp.x + d + 20, wp.y + liftY + 24);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Terrain features
    this.drawTerrainArt(ctx, tile, wp.x, wp.y + liftY, now);

    // Dim previously explored but currently out-of-sight tiles
    if (!visible) {
      this.tracePolygon(ctx, topCorners);
      ctx.fillStyle = 'rgba(7, 11, 20, 0.52)';
      ctx.fill();
    }
  }

  private drawTerrainArt(
    ctx: CanvasRenderingContext2D,
    tile: HexTile,
    cx: number,
    cy: number,
    now: number,
  ): void {
    ctx.save();
    if (tile.terrain === 'mountain') {
      // Layered alpine peaks
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy + 10);
      ctx.lineTo(cx - 3, cy - 13);
      ctx.lineTo(cx + 9, cy + 10);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(cx - 2, cy + 11);
      ctx.lineTo(cx + 9, cy - 9);
      ctx.lineTo(cx + 18, cy + 11);
      ctx.closePath();
      ctx.fill();

      // Snow caps
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 4);
      ctx.lineTo(cx - 3, cy - 13);
      ctx.lineTo(cx + 1, cy - 4);
      ctx.closePath();
      ctx.fill();
    } else if (tile.terrain === 'forest') {
      const trees = [
        { dx: -9, dy: 4, s: 0.9 },
        { dx: 8, dy: 5, s: 0.85 },
        { dx: 0, dy: -6, s: 1.0 },
      ];
      for (const t of trees) {
        const tx = cx + t.dx;
        const ty = cy + t.dy;
        ctx.fillStyle = '#14532d';
        ctx.beginPath();
        ctx.moveTo(tx, ty - 10 * t.s);
        ctx.lineTo(tx - 7 * t.s, ty + 4 * t.s);
        ctx.lineTo(tx + 7 * t.s, ty + 4 * t.s);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#22c55e';
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.moveTo(tx, ty - 10 * t.s);
        ctx.lineTo(tx - 3 * t.s, ty + 2 * t.s);
        ctx.lineTo(tx + 5 * t.s, ty + 2 * t.s);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    } else if (tile.terrain === 'goldmine') {
      // Shimmering gold ore vein
      const pulse = 0.82 + 0.18 * Math.sin(now * 0.004 + tile.q);
      ctx.fillStyle = `rgba(250, 204, 21, ${pulse})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 11, cy - 2);
      ctx.lineTo(cx + 6, cy + 9);
      ctx.lineTo(cx - 7, cy + 9);
      ctx.lineTo(cx - 11, cy - 1);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#422006';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+5', cx, cy + 1);
    } else if (tile.terrain === 'capital') {
      // Fortress Citadel silhouette
      const accent = tile.owner === 1 ? '#38bdf8' : tile.owner === 2 ? '#fb7185' : '#e2e8f0';
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;

      ctx.beginPath();
      ctx.rect(cx - 13, cy - 6, 26, 16);
      ctx.fill();
      ctx.stroke();

      // Battlements
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 13, cy - 11, 6, 6);
      ctx.fillRect(cx - 3, cy - 13, 6, 8);
      ctx.fillRect(cx + 7, cy - 11, 6, 6);
    } else if (tile.terrain === 'water') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1.5;
      const wave = Math.sin(now * 0.002 + tile.q * 0.7 + tile.r) * 2;
      ctx.beginPath();
      ctx.moveTo(cx - 10 + wave, cy - 3);
      ctx.quadraticCurveTo(cx - 4 + wave, cy - 7, cx + 2 + wave, cy - 3);
      ctx.quadraticCurveTo(cx + 8 + wave, cy + 1, cx + 12 + wave, cy - 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTerritoryBorders(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tile: HexTile,
    now: number,
  ): void {
    if (tile.owner === 0) return;
    const wp = axialToPixel(tile, this.hexSize);
    const elev = TERRAIN_DEFS[tile.terrain].elevation;
    const liftY = elev > 0 ? -elev * 1.4 : 0;
    const corners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 2.2);
    const meta = FACTION_META[tile.owner];

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let dir = 0; dir < 6; dir++) {
      const d = HEX_DIRECTIONS[dir]!;
      const neighbor = state.tiles.get(hexKey(tile.q + d.q, tile.r + d.r));
      if (neighbor && neighbor.owner === tile.owner) continue;

      const [cA, cB] = DIRECTION_EDGE_CORNERS[dir]!;
      const pA = corners[cA]!;
      const pB = corners[cB]!;

      // High-contrast dark outer casing underneath colored faction border
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.lineWidth = tile.supplied ? 5.2 : 4.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      if (tile.supplied) {
        ctx.strokeStyle = meta.border;
        ctx.lineWidth = 3.1;
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
      }
      ctx.stroke();
    }

    // Pulsing unsupplied warning icon in upper-right corner of cut-off hex
    if (!tile.supplied) {
      const pulse = 0.55 + 0.45 * Math.sin(now * 0.006);
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(245, 158, 11, ${pulse})`;
      ctx.beginPath();
      ctx.arc(wp.x + 15, wp.y + liftY - 14, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', wp.x + 15, wp.y + liftY - 13.5);
    }

    ctx.restore();
  }

  private drawHighlights(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    ui: RenderContextState,
    now: number,
  ): void {
    const pulse = 0.55 + 0.25 * Math.sin(now * 0.007);

    const drawHexOverlay = (
      key: HexKey,
      fill: string,
      stroke: string,
      lineWidth = 2.4,
      dash: number[] = [],
    ): void => {
      const tile = state.tiles.get(key);
      if (!tile) return;
      const wp = axialToPixel(tile, this.hexSize);
      const elev = TERRAIN_DEFS[tile.terrain].elevation;
      const liftY = elev > 0 ? -elev * 1.4 : 0;
      const corners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 3);
      ctx.save();
      this.tracePolygon(ctx, corners);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dash);
      ctx.stroke();
      ctx.restore();
    };

    if (ui.selectedKey) {
      drawHexOverlay(ui.selectedKey, 'rgba(248, 250, 252, 0.14)', '#f8fafc', 3);
    }

    if (ui.recruitUnitType) {
      for (const rk of ui.recruitableKeys) {
        drawHexOverlay(
          rk,
          `rgba(56, 189, 248, ${0.18 + pulse * 0.15})`,
          '#38bdf8',
          2.2,
          [5, 3],
        );
      }
      return;
    }

    if (ui.validTargets) {
      for (const k of ui.validTargets.moveKeys) {
        drawHexOverlay(k, 'rgba(34, 197, 94, 0.20)', '#4ade80', 2);
      }
      for (const k of ui.validTargets.captureKeys) {
        drawHexOverlay(k, 'rgba(16, 185, 129, 0.30)', '#34d399', 2.6);
      }
      for (const k of ui.validTargets.mergeKeys) {
        drawHexOverlay(k, 'rgba(6, 182, 212, 0.32)', '#22d3ee', 2.8, [4, 3]);
      }
      for (const k of ui.validTargets.attackKeys) {
        drawHexOverlay(k, `rgba(239, 68, 68, ${0.24 + pulse * 0.18})`, '#f87171', 2.8);
      }
      for (const k of ui.validTargets.bombardKeys) {
        drawHexOverlay(
          k,
          `rgba(249, 115, 22, ${0.22 + pulse * 0.18})`,
          '#fb923c',
          2.8,
          [5, 3],
        );
      }
    }
  }

  private drawUnit(
    ctx: CanvasRenderingContext2D,
    unit: Unit,
    x: number,
    y: number,
    supplied: boolean,
    selected: boolean,
  ): void {
    const meta = FACTION_META[unit.owner];
    const exhausted = unit.hasActed;

    ctx.save();
    if (exhausted) {
      ctx.globalAlpha = 0.62;
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x, y + 12, 14, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Unit medallion
    const radius = selected ? 16.5 : 15;
    ctx.fillStyle = meta.badgeBg;
    ctx.strokeStyle = selected ? '#f8fafc' : supplied ? meta.primary : '#f59e0b';
    ctx.lineWidth = selected ? 3 : 2.2;
    ctx.beginPath();
    ctx.arc(x, y - 1, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crisp vector icon per unit type
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (unit.type) {
      case 'militia':
        // Crossed spear / chevron
        ctx.beginPath();
        ctx.moveTo(x - 6, y + 5);
        ctx.lineTo(x + 6, y - 7);
        ctx.moveTo(x + 2, y - 7);
        ctx.lineTo(x + 6, y - 7);
        ctx.lineTo(x + 6, y - 3);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x - 4, y - 4, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'knight':
        // Twin lance / horse-crest chevron
        ctx.beginPath();
        ctx.moveTo(x - 7, y + 5);
        ctx.lineTo(x, y - 9);
        ctx.lineTo(x + 7, y + 5);
        ctx.lineTo(x, y + 1);
        ctx.closePath();
        ctx.fill();
        break;
      case 'shieldwall':
        // Heater shield
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 7);
        ctx.lineTo(x + 7, y - 7);
        ctx.lineTo(x + 7, y);
        ctx.quadraticCurveTo(x, y + 9, x - 7, y);
        ctx.closePath();
        ctx.fill();
        break;
      case 'artillery':
        // Cannon barrel + wheel
        ctx.beginPath();
        ctx.moveTo(x - 7, y + 3);
        ctx.lineTo(x + 7, y - 7);
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x - 2, y + 4, 4, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'bastion':
        // Watchtower turret
        ctx.fillRect(x - 6, y - 4, 12, 10);
        ctx.fillRect(x - 7, y - 8, 3.5, 4);
        ctx.fillRect(x - 1.75, y - 8, 3.5, 4);
        ctx.fillRect(x + 3.5, y - 8, 3.5, 4);
        break;
    }

    // Veterancy star pips above medallion
    if (unit.veterancy > 0) {
      ctx.fillStyle = '#facc15';
      for (let v = 0; v < unit.veterancy; v++) {
        const vx = x - (unit.veterancy - 1) * 4 + v * 8;
        ctx.beginPath();
        ctx.arc(vx, y - 19, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // HP Bar beneath medallion
    ctx.globalAlpha = 1;
    const barW = 28;
    const barH = 4.5;
    const barX = x - barW / 2;
    const barY = y + 15;
    const ratio = Math.max(0, unit.hp / unit.maxHp);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = ratio > 0.55 ? '#22c55e' : ratio > 0.28 ? '#eab308' : '#ef4444';
    ctx.fillRect(barX, barY, barW * ratio, barH);

    // Numeric HP badge
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${unit.hp}`, x + 17, y + 8);

    // Ready-to-act subtle green dot for player units
    if (unit.owner === 1 && !unit.hasActed) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(x - 13, y - 12, 3.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawAnimations(ctx: CanvasRenderingContext2D, now: number): void {
    // Capture/impact rings
    this.ringPulses = this.ringPulses.filter((p) => now - p.startTime < p.duration);
    for (const p of this.ringPulses) {
      const t = (now - p.startTime) / p.duration;
      ctx.save();
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 3 * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12 + t * 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Artillery projectiles
    this.projectiles = this.projectiles.filter((p) => now - p.startTime < p.duration);
    for (const p of this.projectiles) {
      const t = (now - p.startTime) / p.duration;
      const x = p.fromX + (p.toX - p.fromX) * t;
      const arc = Math.sin(t * Math.PI) * 34;
      const y = p.fromY + (p.toY - p.fromY) * t - arc;
      ctx.save();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating combat / capture callouts
    this.floatingTexts = this.floatingTexts.filter((f) => now - f.startTime < f.duration);
    for (const f of this.floatingTexts) {
      const t = (now - f.startTime) / f.duration;
      ctx.save();
      ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#090e18';
      ctx.fillText(f.text, f.x + 1, f.y - t * 28 + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - t * 28);
      ctx.restore();
    }
  }
}
