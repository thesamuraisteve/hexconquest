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
  { topLight: string; topDark: string; rim: string; edgeLight: string }
> = {
  plains: {
    topLight: '#3f5f47',
    topDark: '#2c4433',
    rim: '#1a2b20',
    edgeLight: 'rgba(134, 239, 172, 0.14)',
  },
  forest: {
    topLight: '#28523c',
    topDark: '#193828',
    rim: '#0f2319',
    edgeLight: 'rgba(110, 231, 183, 0.18)',
  },
  mountain: {
    topLight: '#5a6b82',
    topDark: '#384558',
    rim: '#1f2837',
    edgeLight: 'rgba(226, 232, 240, 0.24)',
  },
  goldmine: {
    topLight: '#57441f',
    topDark: '#382a11',
    rim: '#241a0a',
    edgeLight: 'rgba(253, 224, 71, 0.30)',
  },
  capital: {
    topLight: '#493f66',
    topDark: '#2d2642',
    rim: '#1a1528',
    edgeLight: 'rgba(248, 250, 252, 0.26)',
  },
  water: {
    topLight: '#0f446b',
    topDark: '#092742',
    rim: '#061a2e',
    edgeLight: 'rgba(103, 232, 249, 0.22)',
  },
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
    const scaleX = (this.cssWidth - 48) / boardWorldWidth;
    const scaleY = (this.cssHeight - 56) / boardWorldHeight;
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

  private getTileLiftY(tile: HexTile): number {
    const elev = TERRAIN_DEFS[tile.terrain].elevation;
    return elev > 0 ? -elev * 1.4 : 0;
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
      const liftY = this.getTileLiftY(tile);
      const poly = hexCorners(wp.x, wp.y + liftY, this.hexSize);
      if (pointInPolygon(world.x, world.y, poly)) {
        return tile.key;
      }
    }

    return null;
  }

  public getHexScreenCenter(tile: HexTile): { x: number; y: number } {
    const wp = axialToPixel(tile, this.hexSize);
    return this.worldToScreen(wp.x, wp.y + this.getTileLiftY(tile));
  }

  public addFloatingText(tile: HexTile, text: string, color: string): void {
    const wp = axialToPixel(tile, this.hexSize);
    const liftY = this.getTileLiftY(tile);
    const now = performance.now();

    // Start cleanly above the unit's bounding circle so popups never collide with unit icons or HP bars
    let startY = wp.y + liftY - this.hexSize * 0.88;

    // Stagger vertically if another recent popup already exists near this tile
    for (const existing of this.floatingTexts) {
      if (
        now - existing.startTime < 450 &&
        Math.abs(existing.x - wp.x) < 28 &&
        Math.abs(existing.y - startY) < 20
      ) {
        startY -= 21;
      }
    }

    this.floatingTexts.push({
      x: wp.x,
      y: startY,
      text,
      color,
      startTime: now,
      duration: 1200,
    });
  }

  public addRingPulse(tile: HexTile, color: string): void {
    const wp = axialToPixel(tile, this.hexSize);
    const liftY = this.getTileLiftY(tile);
    this.ringPulses.push({
      x: wp.x,
      y: wp.y + liftY,
      color,
      startTime: performance.now(),
      duration: 580,
    });
  }

  public addUnitMove(unitId: string, fromTile: HexTile, toTile: HexTile): void {
    const fromP = axialToPixel(fromTile, this.hexSize);
    const toP = axialToPixel(toTile, this.hexSize);
    this.moveAnims.push({
      unitId,
      fromX: fromP.x,
      fromY: fromP.y + this.getTileLiftY(fromTile),
      toX: toP.x,
      toY: toP.y + this.getTileLiftY(toTile),
      startTime: performance.now(),
      duration: 220,
    });
  }

  public addProjectile(fromTile: HexTile, toTile: HexTile): void {
    const fromP = axialToPixel(fromTile, this.hexSize);
    const toP = axialToPixel(toTile, this.hexSize);
    this.projectiles.push({
      fromX: fromP.x,
      fromY: fromP.y + this.getTileLiftY(fromTile),
      toX: toP.x,
      toY: toP.y + this.getTileLiftY(toTile),
      startTime: performance.now(),
      duration: 340,
    });
  }

  public render(state: GameState, ui: RenderContextState, now: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Rich deep-slate tactical table backdrop
    const bgGrad = ctx.createRadialGradient(
      this.cssWidth * 0.5,
      this.cssHeight * 0.45,
      40,
      this.cssWidth * 0.5,
      this.cssHeight * 0.5,
      Math.max(this.cssWidth, this.cssHeight) * 0.78,
    );
    bgGrad.addColorStop(0, '#142033');
    bgGrad.addColorStop(0.65, '#0c1422');
    bgGrad.addColorStop(1, '#070b14');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Camera transform
    ctx.translate(this.cssWidth / 2 + this.panX, this.cssHeight / 2 + this.panY);
    ctx.scale(this.zoom, this.zoom);

    const fogEnabled = state.config.fogOfWar;

    // Sort tiles top-to-bottom (by r) for elevation depth layering
    const orderedTiles = Array.from(state.tiles.values()).sort((a, b) => a.r - b.r || a.q - b.q);

    // Pass 1: Hex base fills, elevation bevels, shoreline bevels, terrain art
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
        uy = wp.y + this.getTileLiftY(tile);
      }
      const isSelected = ui.selectedKey === tile.key;
      this.drawUnit(
        ctx,
        tile.unit,
        ux,
        uy,
        tile.supplied || tile.owner !== tile.unit.owner,
        isSelected,
        now,
      );
    }

    // Pass 4.5: Persistent Landmark Overlays (Capital perimeter battlements + Crown,
    // and Gold Mine corner tag when garrisoned) so garrisoned units NEVER obscure key hexes!
    for (const tile of orderedTiles) {
      if (fogEnabled && !state.exploredByPlayer.has(tile.key)) continue;
      const wp = axialToPixel(tile, this.hexSize);
      const liftY = this.getTileLiftY(tile);
      if (tile.terrain === 'capital') {
        this.drawCapitalPerimeterOverlay(ctx, tile, wp.x, wp.y + liftY);
      } else if (tile.terrain === 'goldmine' && tile.unit) {
        this.drawOccupiedMineBadge(ctx, wp.x, wp.y + liftY);
      }
    }

    // Pass 5: Hover outline & animations
    if (ui.hoveredKey) {
      const hTile = state.tiles.get(ui.hoveredKey);
      if (hTile) {
        const wp = axialToPixel(hTile, this.hexSize);
        const liftY = this.getTileLiftY(hTile);
        const corners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 1);
        this.tracePolygon(ctx, corners);
        const isRecruitHover = Boolean(ui.recruitUnitType && ui.recruitableKeys.has(ui.hoveredKey));
        ctx.strokeStyle = isRecruitHover ? '#6ee7b7' : 'rgba(248, 250, 252, 0.85)';
        ctx.lineWidth = isRecruitHover ? 3.2 : 2.2;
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

  private drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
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
    const liftY = this.getTileLiftY(tile);

    if (!explored) {
      const corners = hexCorners(wp.x, wp.y, this.hexSize - 0.8);
      this.tracePolygon(ctx, corners);
      ctx.fillStyle = '#0c1320';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = 1;
      ctx.stroke();
      return;
    }

    const pal = TERRAIN_PALETTE[tile.terrain];

    // Extruded elevation rim underneath elevated hexes
    if (elev > 0) {
      const rimCorners = hexCorners(wp.x, wp.y + 3.4, this.hexSize - 0.7);
      this.tracePolygon(ctx, rimCorners);
      ctx.fillStyle = pal.rim;
      ctx.fill();
    }

    const topCorners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 0.8);
    this.tracePolygon(ctx, topCorners);

    // Top-to-bottom directional shading gradient for depth & crisp contrast
    const grad = ctx.createLinearGradient(
      wp.x,
      wp.y + liftY - this.hexSize,
      wp.x,
      wp.y + liftY + this.hexSize,
    );
    grad.addColorStop(0, pal.topLight);
    grad.addColorStop(1, pal.topDark);
    ctx.fillStyle = grad;
    ctx.fill();

    // Faction territory tint overlay
    if (tile.owner !== 0) {
      const meta = FACTION_META[tile.owner];
      ctx.fillStyle = tile.supplied ? meta.fill : 'rgba(245, 158, 11, 0.16)';
      ctx.fill();
    }

    // Crisp outer hex separator stroke
    ctx.strokeStyle = 'rgba(7, 11, 20, 0.65)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Subtle sunlit inner rim bevel along top hex edges
    const innerCorners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 2.2);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(innerCorners[3]!.x, innerCorners[3]!.y);
    ctx.lineTo(innerCorners[4]!.x, innerCorners[4]!.y);
    ctx.lineTo(innerCorners[5]!.x, innerCorners[5]!.y);
    ctx.lineTo(innerCorners[0]!.x, innerCorners[0]!.y);
    ctx.strokeStyle = pal.edgeLight;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // Water shoreline bevels along edges adjacent to land hexes
    if (tile.terrain === 'water') {
      this.drawWaterShorelines(ctx, state, tile, innerCorners);
    }

    // Subtle Bastion Tower defense aura shimmer on protected adjacent tiles
    if (tile.owner !== 0 && visible) {
      const hasBastionAura = hexNeighbors(tile).some((n) => {
        const nt = state.tiles.get(hexKey(n.q, n.r));
        return nt?.unit && nt.unit.owner === tile.owner && UNIT_DEFS[nt.unit.type].bastionAura > 0;
      });
      if (hasBastionAura) {
        this.tracePolygon(ctx, innerCorners);
        ctx.strokeStyle =
          tile.owner === 1 ? 'rgba(125, 211, 252, 0.45)' : 'rgba(253, 164, 175, 0.45)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // Diagonal amber caution hatch on cut-off unsupplied tiles
    if (tile.owner !== 0 && !tile.supplied && visible) {
      ctx.save();
      this.tracePolygon(ctx, topCorners);
      ctx.clip();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.lineWidth = 2.2;
      for (let d = -this.hexSize * 1.5; d <= this.hexSize * 1.5; d += 10) {
        ctx.beginPath();
        ctx.moveTo(wp.x + d - 20, wp.y + liftY - 24);
        ctx.lineTo(wp.x + d + 20, wp.y + liftY + 24);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Terrain illustrations
    this.drawTerrainArt(ctx, tile, wp.x, wp.y + liftY, now);

    // Dim previously explored but currently out-of-sight tiles
    if (!visible) {
      this.tracePolygon(ctx, topCorners);
      ctx.fillStyle = 'rgba(6, 10, 18, 0.56)';
      ctx.fill();
    }
  }

  private drawWaterShorelines(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tile: HexTile,
    innerCorners: Array<{ x: number; y: number }>,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (let dir = 0; dir < 6; dir++) {
      const d = HEX_DIRECTIONS[dir]!;
      const neighbor = state.tiles.get(hexKey(tile.q + d.q, tile.r + d.r));
      if (!neighbor || neighbor.terrain === 'water') continue;
      const [cA, cB] = DIRECTION_EDGE_CORNERS[dir]!;
      const pA = innerCorners[cA]!;
      const pB = innerCorners[cB]!;

      // Pale cyan shoreline foam bevel against land
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTerrainArt(
    ctx: CanvasRenderingContext2D,
    tile: HexTile,
    cx: number,
    cy: number,
    now: number,
  ): void {
    ctx.save();
    if (tile.terrain === 'plains') {
      // Subtle low-contrast terrain texture dots/tufts so plains feel organic without clutter
      const hash = ((tile.q * 73 + tile.r * 137) & 7) - 3;
      ctx.strokeStyle = 'rgba(167, 243, 208, 0.15)';
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 10 + hash, cy + 7);
      ctx.lineTo(cx - 12 + hash, cy + 3);
      ctx.moveTo(cx - 8 + hash, cy + 7);
      ctx.lineTo(cx - 7 + hash, cy + 2);
      ctx.moveTo(cx + 8 - hash * 0.5, cy - 5);
      ctx.lineTo(cx + 10 - hash * 0.5, cy - 9);
      ctx.stroke();
    } else if (tile.terrain === 'mountain') {
      // Ground shadow under peaks
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.beginPath();
      ctx.ellipse(cx + 1, cy + 12, 18, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear secondary right peak
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(cx - 1, cy + 11);
      ctx.lineTo(cx + 10, cy - 11);
      ctx.lineTo(cx + 20, cy + 11);
      ctx.closePath();
      ctx.fill();

      // Rear peak sunlit left slope
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(cx - 1, cy + 11);
      ctx.lineTo(cx + 10, cy - 11);
      ctx.lineTo(cx + 9, cy + 11);
      ctx.closePath();
      ctx.fill();

      // Main tall alpine peak (shadowed right face)
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(cx - 17, cy + 12);
      ctx.lineTo(cx - 3, cy - 16);
      ctx.lineTo(cx + 12, cy + 12);
      ctx.closePath();
      ctx.fill();

      // Main peak sunlit left face
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(cx - 17, cy + 12);
      ctx.lineTo(cx - 3, cy - 16);
      ctx.lineTo(cx - 2, cy + 12);
      ctx.closePath();
      ctx.fill();

      // Crisp snow cap on main peak
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 4);
      ctx.lineTo(cx - 3, cy - 16);
      ctx.lineTo(cx + 3, cy - 4);
      ctx.lineTo(cx, cy - 7);
      ctx.lineTo(cx - 3, cy - 3);
      ctx.lineTo(cx - 6, cy - 6);
      ctx.closePath();
      ctx.fill();

      // Snow cap on right peak
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.moveTo(cx + 6, cy - 3);
      ctx.lineTo(cx + 10, cy - 11);
      ctx.lineTo(cx + 14, cy - 3);
      ctx.lineTo(cx + 10, cy - 5);
      ctx.closePath();
      ctx.fill();

      // Subtle ridge outline for silhouette pop
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.7)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - 17, cy + 12);
      ctx.lineTo(cx - 3, cy - 16);
      ctx.lineTo(cx + 12, cy + 12);
      ctx.stroke();
    } else if (tile.terrain === 'forest') {
      // Rich emerald/sage layered stylized pine cluster with crisp rim contrast
      const trees = [
        { dx: -10, dy: 4, s: 0.88 },
        { dx: 10, dy: 5, s: 0.84 },
        { dx: 0, dy: -6, s: 1.05 },
        { dx: -1, dy: 8, s: 0.78 },
      ];
      for (const t of trees) {
        const tx = cx + t.dx;
        const ty = cy + t.dy;
        const s = t.s;

        // Soft dark base shadow
        ctx.fillStyle = 'rgba(6, 20, 14, 0.55)';
        ctx.beginPath();
        ctx.ellipse(tx, ty + 6 * s, 6.5 * s, 2.6 * s, 0, 0, Math.PI * 2);
        ctx.fill();

        // Warm cedar trunk
        ctx.fillStyle = '#78350f';
        ctx.fillRect(tx - 1.3 * s, ty + 2 * s, 2.6 * s, 4.2 * s);

        // Lower bough tier (deep emerald)
        ctx.fillStyle = '#059669';
        ctx.beginPath();
        ctx.moveTo(tx, ty - 6 * s);
        ctx.lineTo(tx - 7.5 * s, ty + 3.8 * s);
        ctx.lineTo(tx + 7.5 * s, ty + 3.8 * s);
        ctx.closePath();
        ctx.fill();

        // Upper crown tier (rich bright sage-emerald)
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.moveTo(tx, ty - 11.5 * s);
        ctx.lineTo(tx - 6.2 * s, ty - 1.2 * s);
        ctx.lineTo(tx + 6.2 * s, ty - 1.2 * s);
        ctx.closePath();
        ctx.fill();

        // Sunlit left highlight facet
        ctx.fillStyle = 'rgba(167, 243, 208, 0.55)';
        ctx.beginPath();
        ctx.moveTo(tx, ty - 11.5 * s);
        ctx.lineTo(tx - 6.2 * s, ty - 1.2 * s);
        ctx.lineTo(tx - 0.5 * s, ty - 1.2 * s);
        ctx.closePath();
        ctx.fill();

        // Crisp dark-emerald silhouette outline
        ctx.strokeStyle = 'rgba(6, 78, 59, 0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx, ty - 11.5 * s);
        ctx.lineTo(tx - 6.2 * s, ty - 1.2 * s);
        ctx.lineTo(tx - 7.5 * s, ty + 3.8 * s);
        ctx.lineTo(tx + 7.5 * s, ty + 3.8 * s);
        ctx.lineTo(tx + 6.2 * s, ty - 1.2 * s);
        ctx.closePath();
        ctx.stroke();
      }
    } else if (tile.terrain === 'goldmine') {
      const pulse = 0.78 + 0.22 * Math.sin(now * 0.004 + tile.q * 1.3 + tile.r);

      // Radiant warm golden aura
      const aura = ctx.createRadialGradient(cx, cy - 2, 2, cx, cy - 2, 22);
      aura.addColorStop(0, `rgba(250, 204, 21, ${0.42 * pulse})`);
      aura.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 22, 0, Math.PI * 2);
      ctx.fill();

      // Faceted golden crystal / ingot cluster
      // Left crystal
      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy + 2);
      ctx.lineTo(cx - 7, cy - 10);
      ctx.lineTo(cx - 2, cy - 5);
      ctx.lineTo(cx - 4, cy + 3);
      ctx.closePath();
      ctx.fill();

      // Right crystal
      ctx.fillStyle = '#ca8a04';
      ctx.beginPath();
      ctx.moveTo(cx + 3, cy + 3);
      ctx.lineTo(cx + 7, cy - 9);
      ctx.lineTo(cx + 12, cy - 1);
      ctx.lineTo(cx + 9, cy + 4);
      ctx.closePath();
      ctx.fill();

      // Center hero crystal / ingot
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx + 6.5, cy - 4);
      ctx.lineTo(cx + 4.5, cy + 4);
      ctx.lineTo(cx - 4.5, cy + 4);
      ctx.lineTo(cx - 6.5, cy - 4);
      ctx.closePath();
      ctx.fill();

      // Bright specular crystal facet
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx - 6.5, cy - 4);
      ctx.lineTo(cx - 0.5, cy - 3);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx + 6.5, cy - 4);
      ctx.lineTo(cx + 4.5, cy + 4);
      ctx.lineTo(cx - 4.5, cy + 4);
      ctx.lineTo(cx - 6.5, cy - 4);
      ctx.closePath();
      ctx.stroke();

      // High-contrast +5g micro-tag pill
      const incomeLabel = `+${TERRAIN_DEFS.goldmine.income}g`;
      this.drawRoundedRect(ctx, cx - 14, cy + 6, 28, 13, 6);
      ctx.fillStyle = 'rgba(9, 14, 24, 0.90)';
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.font = '800 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(incomeLabel, cx, cy + 12.8);
    } else if (tile.terrain === 'capital') {
      // Base citadel floor & central keep (visible cleanly when ungarrisoned;
      // outer battlements & crown are ALSO drawn in Pass 4.5 so they remain visible under any unit!)
      const accent = tile.owner === 1 ? '#38bdf8' : tile.owner === 2 ? '#fb7185' : '#e2e8f0';

      // Subtle regal radial glow
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 28);
      glow.addColorStop(
        0,
        tile.owner === 1
          ? 'rgba(56, 189, 248, 0.28)'
          : tile.owner === 2
            ? 'rgba(251, 113, 133, 0.28)'
            : 'rgba(226, 232, 240, 0.2)',
      );
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 28, 0, Math.PI * 2);
      ctx.fill();

      // Central castle silhouette (visible when empty)
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.8;
      this.drawRoundedRect(ctx, cx - 12, cy - 5, 24, 15, 2);
      ctx.fill();
      ctx.stroke();

      // Central keep battlements
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 12, cy - 10, 5.5, 5.5);
      ctx.fillRect(cx - 2.75, cy - 12, 5.5, 7.5);
      ctx.fillRect(cx + 6.5, cy - 10, 5.5, 5.5);

      // Arched citadel gate
      ctx.fillStyle = '#090e18';
      ctx.beginPath();
      ctx.arc(cx, cy + 5, 3.8, Math.PI, 0);
      ctx.lineTo(cx + 3.8, cy + 10);
      ctx.lineTo(cx - 3.8, cy + 10);
      ctx.closePath();
      ctx.fill();
    } else if (tile.terrain === 'water') {
      // Shimmering crisp cyan-teal wave ripples
      const phase = now * 0.0022 + tile.q * 0.8 + tile.r * 1.1;
      const shiftA = Math.sin(phase) * 2.4;
      const shiftB = Math.cos(phase * 0.85) * 2.0;

      ctx.lineCap = 'round';

      // Upper bright cyan-teal ripple
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - 13 + shiftA, cy - 6);
      ctx.quadraticCurveTo(cx - 6.5 + shiftA, cy - 10, cx + shiftA, cy - 6);
      ctx.quadraticCurveTo(cx + 6.5 + shiftA, cy - 2, cx + 13 + shiftA, cy - 6);
      ctx.stroke();

      // Lower crisp cerulean wave ripple
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.62)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 11 + shiftB, cy + 5);
      ctx.quadraticCurveTo(cx - 5 + shiftB, cy + 1.5, cx + 1 + shiftB, cy + 5);
      ctx.quadraticCurveTo(cx + 7 + shiftB, cy + 8.5, cx + 12 + shiftB, cy + 5);
      ctx.stroke();

      // Subtle white crest glints
      const glintAlpha = 0.35 + 0.3 * Math.sin(phase * 1.4);
      ctx.strokeStyle = `rgba(224, 242, 254, ${glintAlpha})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 8 + shiftA, cy - 8);
      ctx.lineTo(cx - 3 + shiftA, cy - 8);
      ctx.moveTo(cx + 3 + shiftB, cy + 3);
      ctx.lineTo(cx + 7 + shiftB, cy + 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draws unmistakable Fortress Capital perimeter battlements & top-apex Crown
   * AFTER units so garrisoned troops never hide which hex is the Fortress Capital!
   */
  private drawCapitalPerimeterOverlay(
    ctx: CanvasRenderingContext2D,
    tile: HexTile,
    cx: number,
    cy: number,
  ): void {
    const accent = tile.owner === 1 ? '#7dd3fc' : tile.owner === 2 ? '#fda4af' : '#f8fafc';
    const gold = '#facc15';
    const corners = hexCorners(cx, cy, this.hexSize - 4.2);

    ctx.save();
    // Crisp dashed castle battlement inner ring hugging hex perimeter
    this.tracePolygon(ctx, corners);
    ctx.strokeStyle = 'rgba(9, 14, 24, 0.85)';
    ctx.lineWidth = 3.8;
    ctx.setLineDash([6, 4]);
    ctx.stroke();

    this.tracePolygon(ctx, corners);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6 corner stone bastion turrets around the hex perimeter
    for (const pt of corners) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(pt.x - 3.3, pt.y - 3.3, 6.6, 6.6);
      ctx.fillStyle = accent;
      ctx.fillRect(pt.x - 2.1, pt.y - 2.1, 4.2, 4.2);
    }

    // Unmistakable golden Crown emblem at top apex of the Capital hex
    // (positioned at top point so it sits clearly above any garrisoned unit!)
    const crownX = cx;
    const crownY = cy - this.hexSize + 7;

    this.drawRoundedRect(ctx, crownX - 11, crownY - 7, 22, 13, 6);
    ctx.fillStyle = 'rgba(9, 14, 24, 0.94)';
    ctx.fill();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // 3-point royal crown silhouette inside top badge
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(crownX - 6.5, crownY + 3.2);
    ctx.lineTo(crownX - 7.2, crownY - 2.5);
    ctx.lineTo(crownX - 3.2, crownY + 0.5);
    ctx.lineTo(crownX, crownY - 4.2);
    ctx.lineTo(crownX + 3.2, crownY + 0.5);
    ctx.lineTo(crownX + 7.2, crownY - 2.5);
    ctx.lineTo(crownX + 6.5, crownY + 3.2);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /**
   * Subtle golden +5g corner tag shown at the top apex of a Gold Mine when a unit stands on it
   * so players never lose track of contested mines!
   */
  private drawOccupiedMineBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const tagX = cx;
    const tagY = cy - this.hexSize + 9;
    ctx.save();
    this.drawRoundedRect(ctx, tagX - 12, tagY - 5.5, 24, 11, 5);
    ctx.fillStyle = 'rgba(9, 14, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.font = '800 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${TERRAIN_DEFS.goldmine.income}g`, tagX, tagY + 0.3);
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
    const liftY = this.getTileLiftY(tile);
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
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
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
        ctx.lineWidth = 2.6;
        ctx.setLineDash([5, 4]);
      }
      ctx.stroke();
    }

    // Pulsing unsupplied warning icon in lower-left corner of cut-off hex
    if (!tile.supplied) {
      const pulse = 0.65 + 0.35 * Math.sin(now * 0.006);
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(245, 158, 11, ${pulse})`;
      ctx.beginPath();
      ctx.arc(wp.x - 16, wp.y + liftY - 12, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#090e18';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', wp.x - 16, wp.y + liftY - 11.5);
    }

    ctx.restore();
  }

  private drawHighlights(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    ui: RenderContextState,
    now: number,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0065);

    const drawHexOverlay = (
      key: HexKey,
      fill: string,
      stroke: string,
      lineWidth = 2.4,
      dash: number[] = [],
      dashOffset = 0,
    ): void => {
      const tile = state.tiles.get(key);
      if (!tile) return;
      const wp = axialToPixel(tile, this.hexSize);
      const liftY = this.getTileLiftY(tile);
      const corners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 3);
      ctx.save();
      this.tracePolygon(ctx, corners);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dash);
      ctx.lineDashOffset = dashOffset;
      ctx.stroke();
      ctx.restore();
    };

    if (ui.selectedKey) {
      drawHexOverlay(ui.selectedKey, 'rgba(248, 250, 252, 0.16)', '#f8fafc', 3);
    }

    // Explicit bright pulsing emerald/cyan dashed ring + '+' spawn indicator when recruiting!
    if (ui.recruitUnitType) {
      const dashOffset = -now * 0.022;
      for (const rk of ui.recruitableKeys) {
        const tile = state.tiles.get(rk);
        if (!tile) continue;
        const wp = axialToPixel(tile, this.hexSize);
        const liftY = this.getTileLiftY(tile);
        const isHovered = ui.hoveredKey === rk;
        const corners = hexCorners(wp.x, wp.y + liftY, this.hexSize - 3.2);

        ctx.save();
        // Glowing emerald-cyan fill
        this.tracePolygon(ctx, corners);
        ctx.fillStyle = isHovered
          ? 'rgba(52, 211, 153, 0.42)'
          : `rgba(16, 185, 129, ${0.20 + pulse * 0.16})`;
        ctx.fill();

        // Dark outer ring casing so dashed emerald pops on every terrain
        ctx.strokeStyle = 'rgba(2, 6, 23, 0.72)';
        ctx.lineWidth = 4.6;
        ctx.setLineDash([]);
        ctx.stroke();

        // Animated pulsing bright emerald/cyan dashed hex ring
        ctx.strokeStyle = isHovered ? '#a7f3d0' : pulse > 0.5 ? '#34d399' : '#22d3ee';
        ctx.lineWidth = 2.8;
        ctx.setLineDash([7, 4]);
        ctx.lineDashOffset = dashOffset;
        ctx.stroke();
        ctx.setLineDash([]);

        // Center '+' spawn indicator badge
        const badgeR = isHovered ? 12.5 : 10.5 + pulse * 1.4;
        ctx.fillStyle = isHovered ? 'rgba(16, 185, 129, 0.92)' : 'rgba(6, 78, 59, 0.85)';
        ctx.beginPath();
        ctx.arc(wp.x, wp.y + liftY, badgeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isHovered ? '#ecfdf5' : '#6ee7b7';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Crisp '+' glyph
        const arm = isHovered ? 5.5 : 4.8;
        ctx.strokeStyle = '#ecfdf5';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(wp.x - arm, wp.y + liftY);
        ctx.lineTo(wp.x + arm, wp.y + liftY);
        ctx.moveTo(wp.x, wp.y + liftY - arm);
        ctx.lineTo(wp.x, wp.y + liftY + arm);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    if (ui.validTargets) {
      for (const k of ui.validTargets.moveKeys) {
        drawHexOverlay(k, 'rgba(34, 197, 94, 0.22)', '#4ade80', 2.2);
      }
      for (const k of ui.validTargets.captureKeys) {
        drawHexOverlay(k, 'rgba(16, 185, 129, 0.30)', '#34d399', 2.8);
      }
      for (const k of ui.validTargets.mergeKeys) {
        drawHexOverlay(k, 'rgba(6, 182, 212, 0.32)', '#22d3ee', 2.8, [5, 3], -now * 0.018);
      }
      for (const k of ui.validTargets.attackKeys) {
        drawHexOverlay(k, `rgba(239, 68, 68, ${0.24 + pulse * 0.16})`, '#f87171', 3);
      }
      for (const k of ui.validTargets.bombardKeys) {
        drawHexOverlay(
          k,
          `rgba(249, 115, 22, ${0.22 + pulse * 0.16})`,
          '#fb923c',
          2.8,
          [6, 3],
          -now * 0.02,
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
    now: number,
  ): void {
    const meta = FACTION_META[unit.owner];
    const def = UNIT_DEFS[unit.type];
    const exhausted = unit.hasActed;

    ctx.save();

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(x, y + 11.5, 15, 5.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle pulsing selection halo
    if (selected) {
      const selPulse = 0.65 + 0.35 * Math.sin(now * 0.008);
      ctx.strokeStyle = `rgba(248, 250, 252, ${selPulse})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y - 2, 20, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (exhausted) {
      ctx.globalAlpha = 0.66;
    }

    // Unit medallion with subtle radial gradient
    const radius = selected ? 16 : 14.8;
    const cy = y - 2;
    const medGrad = ctx.createRadialGradient(x - 4, cy - 5, 2, x, cy, radius);
    if (unit.owner === 1) {
      medGrad.addColorStop(0, '#0284c7');
      medGrad.addColorStop(1, '#082f49');
    } else {
      medGrad.addColorStop(0, '#e11d48');
      medGrad.addColorStop(1, '#4c0519');
    }

    ctx.fillStyle = medGrad;
    ctx.beginPath();
    ctx.arc(x, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    // Crisp rim border
    ctx.strokeStyle = selected ? '#f8fafc' : supplied ? meta.primary : '#f59e0b';
    ctx.lineWidth = selected ? 2.8 : 2.2;
    ctx.stroke();

    // Inner bevel ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, cy, radius - 2.2, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp distinctive silhouettes for all 5 unit types
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (unit.type) {
      case 'militia': {
        // Diagonal spear + round buckler shield
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(x - 7, cy + 7);
        ctx.lineTo(x + 6, cy - 6);
        ctx.stroke();
        // Spearhead triangle
        ctx.beginPath();
        ctx.moveTo(x + 8.5, cy - 8.5);
        ctx.lineTo(x + 3, cy - 7);
        ctx.lineTo(x + 7, cy - 3);
        ctx.closePath();
        ctx.fill();
        // Round infantry buckler
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(x - 3.5, cy + 1.5, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(x - 3.5, cy + 1.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'shieldwall': {
        // Reinforced heavy heater/tower shield with central metallic ridge
        ctx.beginPath();
        ctx.moveTo(x - 7.5, cy - 7.5);
        ctx.lineTo(x + 7.5, cy - 7.5);
        ctx.lineTo(x + 7.5, cy + 0.5);
        ctx.quadraticCurveTo(x + 6.5, cy + 7.2, x, cy + 9.5);
        ctx.quadraticCurveTo(x - 6.5, cy + 7.2, x - 7.5, cy + 0.5);
        ctx.closePath();
        ctx.fill();

        // Dark etched cross-boss for instant shield readability
        ctx.strokeStyle = unit.owner === 1 ? '#0c4a6e' : '#881337';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x, cy - 5.5);
        ctx.lineTo(x, cy + 6.5);
        ctx.moveTo(x - 5, cy - 1.5);
        ctx.lineTo(x + 5, cy - 1.5);
        ctx.stroke();
        break;
      }
      case 'knight': {
        // Stylized warhorse / chess-knight profile silhouette
        ctx.beginPath();
        ctx.moveTo(x - 6.5, cy + 7.5);
        ctx.lineTo(x + 6.5, cy + 7.5);
        ctx.lineTo(x + 5, cy + 1.5);
        ctx.quadraticCurveTo(x + 6.5, cy - 4.5, x + 2.5, cy - 8.5);
        ctx.lineTo(x + 0.5, cy - 6.5); // ear notch
        ctx.lineTo(x - 2, cy - 9); // crest
        ctx.lineTo(x - 4.5, cy - 5);
        ctx.lineTo(x - 8, cy - 1.5); // muzzle
        ctx.lineTo(x - 6.5, cy + 1);
        ctx.lineTo(x - 2.5, cy - 0.5); // chin
        ctx.lineTo(x - 4.5, cy + 4);
        ctx.closePath();
        ctx.fill();
        // Eye glint
        ctx.fillStyle = unit.owner === 1 ? '#0c4a6e' : '#881337';
        ctx.beginPath();
        ctx.arc(x - 2.5, cy - 4.2, 1.1, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'artillery': {
        // Heavy siege cannon barrel + carriage trail + spoked wheel
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(x - 5.5, cy + 2.5);
        ctx.lineTo(x + 7, cy - 6.5);
        ctx.stroke();
        // Muzzle flare ring
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 5.5, cy - 8);
        ctx.lineTo(x + 8.5, cy - 4.8);
        ctx.stroke();
        // Carriage tail
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x - 8.5, cy + 6.5);
        ctx.lineTo(x - 2, cy + 2.5);
        ctx.stroke();
        // Wheel
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(x - 1, cy + 4.2, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(x - 1, cy + 4.2, 1.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'bastion': {
        // Fortified crenellated tower with arched gate
        ctx.fillRect(x - 6.5, cy - 3.5, 13, 11);
        ctx.fillRect(x - 7.5, cy - 8, 3.8, 4.8);
        ctx.fillRect(x - 1.9, cy - 8, 3.8, 4.8);
        ctx.fillRect(x + 3.7, cy - 8, 3.8, 4.8);
        // Dark embrasure / gate
        ctx.fillStyle = unit.owner === 1 ? '#082f49' : '#4c0519';
        ctx.beginPath();
        ctx.arc(x, cy + 3, 2.8, Math.PI, 0);
        ctx.lineTo(x + 2.8, cy + 7.5);
        ctx.lineTo(x - 2.8, cy + 7.5);
        ctx.closePath();
        ctx.fill();
        break;
      }
    }

    ctx.globalAlpha = 1;

    // Ready-to-act crisp emerald indicator dot at upper-left for player units
    if (unit.owner === 1 && !unit.hasActed) {
      ctx.fillStyle = '#090e18';
      ctx.beginPath();
      ctx.arc(x - 12.5, cy - 11.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(x - 12.5, cy - 11.5, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Veterancy gold pips along lower-left rim (never colliding with corner badge or Capital crown)
    if (unit.veterancy > 0) {
      for (let v = 0; v < unit.veterancy; v++) {
        const vx = x - 15.5;
        const vy = cy - 1 + v * 6.5;
        ctx.fillStyle = '#090e18';
        ctx.beginPath();
        ctx.arc(vx, vy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(vx, vy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // High-contrast corner Type Badge (MLT, SHD, KNT, ART, BST) at upper-right
    const badgeW = 22;
    const badgeH = 10.5;
    const badgeX = x + 3;
    const badgeY = cy - 17;
    this.drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 4);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.94)';
    ctx.fill();
    ctx.strokeStyle = meta.primary;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(def.shortName, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.4);

    // Clean unified HP Pill directly below the unit medallion
    const pillW = 34;
    const pillH = 10;
    const pillX = x - pillW / 2;
    const pillY = y + 12.5;
    const ratio = Math.max(0, Math.min(1, unit.hp / unit.maxHp));

    this.drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4.5);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.94)';
    ctx.fill();

    // Inner HP fill bar
    const innerPad = 1.4;
    const maxFillW = pillW - innerPad * 2;
    const fillW = Math.max(ratio > 0 ? 3 : 0, maxFillW * ratio);
    this.drawRoundedRect(ctx, pillX + innerPad, pillY + innerPad, fillW, pillH - innerPad * 2, 3);
    ctx.fillStyle = ratio > 0.55 ? '#16a34a' : ratio > 0.28 ? '#d97706' : '#dc2626';
    ctx.fill();

    // Crisp outer border on HP pill
    this.drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4.5);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Crisp centered numeric HP inside the pill
    ctx.font = '800 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.fillText(`${unit.hp}`, x + 0.6, pillY + pillH / 2 + 0.9);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${unit.hp}`, x, pillY + pillH / 2 + 0.4);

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

    // Floating combat / capture callouts with opaque pill backdrop & clean upward drift
    this.floatingTexts = this.floatingTexts.filter((f) => now - f.startTime < f.duration);
    for (const f of this.floatingTexts) {
      const t = Math.min(1, (now - f.startTime) / f.duration);
      const easeOut = 1 - (1 - t) * (1 - t);
      const yPos = f.y - easeOut * 22;

      ctx.save();
      ctx.globalAlpha = t < 0.72 ? 1 : Math.max(0, (1 - t) / 0.28);
      ctx.font = '800 11.5px system-ui, sans-serif';
      const textWidth = ctx.measureText(f.text).width;
      const pillW = textWidth + 14;
      const pillH = 19;

      this.drawRoundedRect(ctx, f.x - pillW / 2, yPos - pillH / 2, pillW, pillH, 9.5);
      ctx.fillStyle = 'rgba(8, 12, 24, 0.88)';
      ctx.fill();
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, yPos + 0.5);
      ctx.restore();
    }
  }
}
