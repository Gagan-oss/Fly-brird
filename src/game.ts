import type {SoundFX} from './audio.ts';
import {getLevelConfig} from './levels.ts';
import type {LevelConfig} from './types.ts';

export const CANVAS_WIDTH = 360;
export const CANVAS_HEIGHT = 520;
const GROUND_HEIGHT = 64;
const GROUND_Y = CANVAS_HEIGHT - GROUND_HEIGHT;

const BIRD_X = 96;
const BIRD_RADIUS = 13;
const GRAVITY = 0.25;
const FLAP_VELOCITY = -5.2;
const MAX_FALL_SPEED = 9.5;

const PIPE_WIDTH = 56;
const PIPE_CAP_HEIGHT = 22;
const PIPE_CAP_OVERHANG = 4;
const COIN_RADIUS = 11;
const STEP_MS = 1000 / 60;

export type GameStatus = 'IDLE' | 'PLAYING' | 'CRASHED';

interface Pipe {
  x: number;
  baseGapY: number;
  gapY: number;
  gap: number;
  moveAmp: number;
  moveFreq: number;
  phase: number;
  passed: boolean;
  coinCollected: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
}

interface AmbientDot {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
}

export interface RunSummary {
  startLevel: number;
  reachedLevel: number;
  pipesPassed: number;
  coinsCollected: number;
}

export interface GameCallbacks {
  onRunStartRequest: (startLevel: number) => void;
  onRunFinish: (summary: RunSummary) => void;
  onStateChange: (status: GameStatus) => void;
}

export class FlyGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sound: SoundFX;
  private callbacks: GameCallbacks;

  private status: GameStatus = 'IDLE';
  private startLevel = 1;
  private currentLevel = 1;
  private levelConfig: LevelConfig = getLevelConfig(1);

  private birdY = 230;
  private birdVy = 0;
  private birdAngle = 0;
  private wingPhase = 0;
  private squashTimer = 0;

  private pipesPassed = 0;
  private coinsCollected = 0;
  private pipes: Pipe[] = [];
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private ambientDots: AmbientDot[] = [];

  private groundOffset = 0;
  private worldTime = 0;
  private coinSpinTime = 0;

  private bannerTimer = 0;
  private bannerTitle = '';
  private bannerSubtitle = '';

  private shakeTimer = 0;
  private flashTimer = 0;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;

  constructor(
    canvas: HTMLCanvasElement,
    sound: SoundFX,
    callbacks: GameCallbacks
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;
    this.sound = sound;
    this.callbacks = callbacks;

    this.setupDpr();
    this.seedAmbientDots();
    this.resetToLevel(1);
    this.startLoop();
  }

  public setupDpr(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = CANVAS_WIDTH * dpr;
    this.canvas.height = CANVAS_HEIGHT * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private seedAmbientDots(): void {
    this.ambientDots = [];
    for (let i = 0; i < 28; i++) {
      this.ambientDots.push({
        x: Math.random() * CANVAS_WIDTH,
        y: Math.random() * (GROUND_Y - 20),
        r: 1 + Math.random() * 2.2,
        speed: 0.25 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public getStatus(): GameStatus {
    return this.status;
  }

  public getStartLevel(): number {
    return this.startLevel;
  }

  public getCurrentLevel(): number {
    return this.currentLevel;
  }

  public resetToLevel(level: number): void {
    const clamped = Math.max(1, Math.min(100, Math.floor(level)));
    this.startLevel = clamped;
    this.currentLevel = clamped;
    this.levelConfig = getLevelConfig(clamped);

    this.status = 'IDLE';
    this.birdY = 225;
    this.birdVy = 0;
    this.birdAngle = 0;
    this.wingPhase = 0;
    this.squashTimer = 0;

    this.pipesPassed = 0;
    this.coinsCollected = 0;
    this.pipes = [];
    this.particles = [];
    this.floatingTexts = [];
    this.bannerTimer = 0;
    this.shakeTimer = 0;
    this.flashTimer = 0;
    this.groundOffset = 0;

    this.callbacks.onStateChange('IDLE');
  }

  public startAndFlap(level?: number): void {
    if (typeof level === 'number') {
      this.resetToLevel(level);
    }
    if (this.status === 'IDLE') {
      this.status = 'PLAYING';
      this.pipes = [];
      this.spawnPipe(CANVAS_WIDTH + 48);
      this.callbacks.onRunStartRequest(this.startLevel);
      this.callbacks.onStateChange('PLAYING');
      this.showLevelBanner(
        `World ${this.levelConfig.worldNumber}: ${this.levelConfig.worldName}`,
        `Level ${this.levelConfig.level}/100`
      );
    }
    if (this.status === 'PLAYING') {
      this.flap();
    }
  }

  public flap(): void {
    if (this.status === 'IDLE') {
      this.startAndFlap();
      return;
    }
    if (this.status !== 'PLAYING') return;
    this.birdVy = FLAP_VELOCITY;
    this.wingPhase = Math.PI * 0.5;
    this.squashTimer = 0.14;
    this.sound.playFlap();
  }

  private showLevelBanner(title: string, subtitle: string): void {
    this.bannerTitle = title;
    this.bannerSubtitle = subtitle;
    this.bannerTimer = 2.25;
  }

  private spawnPipe(xPos: number): void {
    const cfg = this.levelConfig;
    const minCenter = Math.max(54, cfg.gap / 2 + 44 + cfg.moveAmp);
    const maxCenter = Math.min(
      GROUND_Y - 54,
      GROUND_Y - cfg.gap / 2 - 32 - cfg.moveAmp
    );

    let baseGapY: number;
    if (this.pipes.length > 0) {
      const prev = this.pipes[this.pipes.length - 1];
      const maxDelta = Math.max(85, 160 - cfg.level * 0.55);
      const low = Math.max(minCenter, prev.baseGapY - maxDelta);
      const high = Math.min(maxCenter, prev.baseGapY + maxDelta);
      baseGapY = low + Math.random() * Math.max(8, high - low);
    } else {
      baseGapY = minCenter + Math.random() * Math.max(8, maxCenter - minCenter);
    }

    this.pipes.push({
      x: xPos,
      baseGapY,
      gapY: baseGapY,
      gap: cfg.gap,
      moveAmp: cfg.moveAmp,
      moveFreq: cfg.moveFreq,
      phase: Math.random() * Math.PI * 2,
      passed: false,
      coinCollected: false,
    });
  }

  private startLoop(): void {
    const tick = (ts: number) => {
      if (this.lastTimestamp === 0) {
        this.lastTimestamp = ts;
      }
      const rawDt = Math.min(ts - this.lastTimestamp, 50);
      this.lastTimestamp = ts;
      this.accumulator += rawDt;

      while (this.accumulator >= STEP_MS) {
        this.step(STEP_MS / 1000);
        this.accumulator -= STEP_MS;
      }

      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private step(dt: number): void {
    this.worldTime += dt;
    this.coinSpinTime += dt * 4.4;
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
    }
    if (this.squashTimer > 0) {
      this.squashTimer = Math.max(0, this.squashTimer - dt);
    }

    // Update particles & floating texts in all states
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y += ft.vy;
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }

    // Update ambient world particles (stars, snow, bubbles, embers)
    for (const d of this.ambientDots) {
      if (this.levelConfig.motif === 'snow') {
        d.y += d.speed * 0.7;
        d.x -= d.speed * 0.25;
      } else if (
        this.levelConfig.motif === 'ocean' ||
        this.levelConfig.motif === 'volcano'
      ) {
        d.y -= d.speed * 0.65;
        d.x += Math.sin(this.worldTime * 2 + d.phase) * 0.2;
      } else {
        d.x -= d.speed * 0.35;
      }
      if (d.y > GROUND_Y - 8) d.y = 8;
      if (d.y < 8) d.y = GROUND_Y - 12;
      if (d.x < -8) d.x = CANVAS_WIDTH + 8;
      if (d.x > CANVAS_WIDTH + 8) d.x = -8;
    }

    if (this.status === 'IDLE') {
      this.groundOffset = (this.groundOffset + this.levelConfig.speed * 0.65) % 36;
      this.birdY = 225 + Math.sin(this.worldTime * 3.4) * 6;
      this.wingPhase += dt * 7;
      this.birdAngle = Math.sin(this.worldTime * 3.4) * 0.05;
      return;
    }

    if (this.status === 'CRASHED') {
      if (this.birdY + BIRD_RADIUS < GROUND_Y) {
        this.birdVy = Math.min(MAX_FALL_SPEED + 2, this.birdVy + GRAVITY * 1.15);
        this.birdY = Math.min(GROUND_Y - BIRD_RADIUS, this.birdY + this.birdVy);
        this.birdAngle = Math.min(Math.PI * 0.5, this.birdAngle + 0.14);
      }
      return;
    }

    // PLAYING state
    const cfg = this.levelConfig;
    this.groundOffset = (this.groundOffset + cfg.speed) % 36;
    this.wingPhase += dt * (this.birdVy < 0 ? 18 : 9);

    this.birdVy = Math.min(MAX_FALL_SPEED, this.birdVy + GRAVITY);
    this.birdY += this.birdVy;

    const targetAngle =
      this.birdVy < 0
        ? -0.42
        : Math.min(Math.PI * 0.44, ((this.birdVy - 0.5) / MAX_FALL_SPEED) * 1.25);
    this.birdAngle += (targetAngle - this.birdAngle) * 0.22;

    // Ceiling clamp (gentle bounce guard)
    if (this.birdY - BIRD_RADIUS < 0) {
      this.birdY = BIRD_RADIUS;
      if (this.birdVy < 0) this.birdVy = 0;
    }

    // Ground collision
    if (this.birdY + BIRD_RADIUS >= GROUND_Y) {
      this.birdY = GROUND_Y - BIRD_RADIUS;
      this.triggerCrash();
      return;
    }

    // Spawn new pipes based on current level spacing
    const lastPipe = this.pipes[this.pipes.length - 1];
    if (lastPipe && CANVAS_WIDTH - lastPipe.x >= cfg.spacing) {
      this.spawnPipe(CANVAS_WIDTH + 18);
    }

    // Move pipes, update oscillating pipes, check coins & collisions
    for (let i = this.pipes.length - 1; i >= 0; i--) {
      const p = this.pipes[i];
      p.x -= cfg.speed;

      if (p.moveAmp > 0) {
        p.gapY =
          p.baseGapY + Math.sin(this.worldTime * p.moveFreq + p.phase) * p.moveAmp;
      } else {
        p.gapY = p.baseGapY;
      }

      const halfGap = p.gap / 2;
      const topPipeBottom = p.gapY - halfGap;
      const bottomPipeTop = p.gapY + halfGap;

      // Coin collision (in the middle of every pipe gap)
      if (!p.coinCollected) {
        const coinX = p.x + PIPE_WIDTH / 2;
        const coinY = p.gapY;
        const dx = BIRD_X - coinX;
        const dy = this.birdY - coinY;
        if (dx * dx + dy * dy <= (BIRD_RADIUS + COIN_RADIUS + 4) ** 2) {
          p.coinCollected = true;
          this.coinsCollected += 1;
          this.sound.playCoin();
          this.spawnCoinBurst(coinX, coinY);
          this.floatingTexts.push({
            x: coinX,
            y: coinY - 12,
            vy: -0.9,
            text: '+1',
            life: 0.75,
            maxLife: 0.75,
            color: '#fde047',
          });
        }
      }

      // Passing pipe check
      if (!p.passed && p.x + PIPE_WIDTH < BIRD_X - BIRD_RADIUS + 2) {
        p.passed = true;
        this.pipesPassed += 1;
        this.checkLevelUp();
      }

      // Pipe collision check (forgiving circle-vs-AABB)
      const hitRadius = BIRD_RADIUS - 2;
      if (this.circleIntersectsRect(BIRD_X, this.birdY, hitRadius, p.x, 0, PIPE_WIDTH, topPipeBottom) ||
          this.circleIntersectsRect(BIRD_X, this.birdY, hitRadius, p.x, bottomPipeTop, PIPE_WIDTH, GROUND_Y - bottomPipeTop)) {
        this.triggerCrash();
        return;
      }

      if (p.x + PIPE_WIDTH < -24) {
        this.pipes.splice(i, 1);
      }
    }
  }

  private circleIntersectsRect(
    cx: number,
    cy: number,
    r: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number
  ): boolean {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < r * r;
  }

  private checkLevelUp(): void {
    const computedLevel = Math.min(
      100,
      this.startLevel + Math.floor(this.pipesPassed / 5)
    );
    if (computedLevel > this.currentLevel) {
      this.currentLevel = computedLevel;
      this.levelConfig = getLevelConfig(this.currentLevel);
      this.sound.playLevelUp();

      const subtitle =
        this.currentLevel === 16
          ? `Level 16/100 · Moving pipes!`
          : `Level ${this.currentLevel}/100`;
      this.showLevelBanner(
        `World ${this.levelConfig.worldNumber}: ${this.levelConfig.worldName}`,
        subtitle
      );
    }
  }

  private spawnCoinBurst(x: number, y: number): void {
    const colors = ['#fde047', '#facc15', '#ffffff', '#fb923c'];
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.3;
      const speed = 1.2 + Math.random() * 1.8;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.6,
        life: 0.45,
        maxLife: 0.45,
        size: 2.2 + Math.random() * 2,
        color: colors[i % colors.length],
      });
    }
  }

  private triggerCrash(): void {
    if (this.status === 'CRASHED') return;
    this.status = 'CRASHED';
    this.shakeTimer = 0.22;
    this.flashTimer = 0.14;
    this.sound.playCrash();

    for (let i = 0; i < 14; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.6;
      this.particles.push({
        x: BIRD_X,
        y: this.birdY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        life: 0.55,
        maxLife: 0.55,
        size: 2.5 + Math.random() * 2.5,
        color: i % 2 === 0 ? '#fde047' : '#ffffff',
      });
    }

    this.callbacks.onStateChange('CRASHED');
    this.callbacks.onRunFinish({
      startLevel: this.startLevel,
      reachedLevel: this.currentLevel,
      pipesPassed: this.pipesPassed,
      coinsCollected: this.coinsCollected,
    });
  }

  private render(): void {
    const ctx = this.ctx;
    const cfg = this.levelConfig;

    ctx.save();
    if (this.shakeTimer > 0) {
      const mag = (this.shakeTimer / 0.22) * 5;
      ctx.translate(
        (Math.random() * 2 - 1) * mag,
        (Math.random() * 2 - 1) * mag
      );
    }

    // 1. Sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    skyGrad.addColorStop(0, cfg.skyTopColor);
    skyGrad.addColorStop(1, cfg.skyBottomColor);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, GROUND_Y);

    // 2. World backdrop motif
    this.drawWorldBackdrop(ctx, cfg);

    // 3. Pipes & spinning gold coins
    for (const p of this.pipes) {
      this.drawPipePair(ctx, p, cfg);
      if (!p.coinCollected) {
        this.drawCoin(ctx, p.x + PIPE_WIDTH / 2, p.gapY);
      }
    }

    // 4. Particles & floating +1 texts
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    // 5. Scrolling ground
    this.drawGround(ctx, cfg);

    // 6. Yellow bird
    this.drawBird(ctx);

    // 7. HUD ("World N: name", "Level N/100", Pipes & Coins)
    this.drawHud(ctx, cfg);

    // 8. Level-up banner
    if (this.bannerTimer > 0) {
      this.drawLevelBanner(ctx);
    }

    // 9. Crash flash
    if (this.flashTimer > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${(this.flashTimer / 0.14) * 0.45})`;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }

    ctx.restore();
  }

  private drawWorldBackdrop(ctx: CanvasRenderingContext2D, cfg: LevelConfig): void {
    const motif = cfg.motif;
    ctx.save();

    if (motif === 'space' || motif === 'night_city') {
      for (const d of this.ambientDots) {
        const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(this.worldTime * 2 + d.phase));
        ctx.fillStyle = `rgba(255, 255, 255, ${twinkle.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (motif === 'meadow' || motif === 'beach') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      for (let i = 0; i < 4; i++) {
        const cx = ((i * 115 - this.worldTime * 10) % (CANVAS_WIDTH + 90) + CANVAS_WIDTH + 90) % (CANVAS_WIDTH + 90) - 45;
        const cy = 92 + (i % 2) * 44;
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0, Math.PI * 2);
        ctx.arc(cx + 16, cy - 6, 20, 0, Math.PI * 2);
        ctx.arc(cx + 34, cy, 16, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (motif === 'meadow') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      for (let x = 0; x <= CANVAS_WIDTH; x += 20) {
        ctx.lineTo(x, GROUND_Y - 34 - Math.sin((x + this.worldTime * 18) * 0.025) * 16);
      }
      ctx.lineTo(CANVAS_WIDTH, GROUND_Y);
      ctx.closePath();
      ctx.fill();
    } else if (motif === 'forest') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      for (let i = -1; i < 9; i++) {
        const tx = ((i * 52 - this.worldTime * 14) % (CANVAS_WIDTH + 60) + CANVAS_WIDTH + 60) % (CANVAS_WIDTH + 60) - 30;
        ctx.beginPath();
        ctx.moveTo(tx, GROUND_Y);
        ctx.lineTo(tx + 24, GROUND_Y - 76 - (i % 2) * 18);
        ctx.lineTo(tx + 48, GROUND_Y);
        ctx.closePath();
        ctx.fill();
      }
    } else if (motif === 'desert') {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.45)';
      ctx.beginPath();
      ctx.arc(285, 110, 26, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(120, 53, 15, 0.16)';
      ctx.beginPath();
      ctx.moveTo(40, GROUND_Y);
      ctx.lineTo(110, GROUND_Y - 68);
      ctx.lineTo(180, GROUND_Y);
      ctx.moveTo(190, GROUND_Y);
      ctx.lineTo(255, GROUND_Y - 52);
      ctx.lineTo(320, GROUND_Y);
      ctx.fill();
    } else if (motif === 'beach') {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
      ctx.fillRect(0, GROUND_Y - 26, CANVAS_WIDTH, 26);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(0, GROUND_Y - 26, CANVAS_WIDTH, 3);
    } else if (motif === 'snow') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      ctx.lineTo(65, GROUND_Y - 78);
      ctx.lineTo(135, GROUND_Y - 22);
      ctx.lineTo(215, GROUND_Y - 94);
      ctx.lineTo(300, GROUND_Y - 28);
      ctx.lineTo(360, GROUND_Y - 64);
      ctx.lineTo(360, GROUND_Y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      for (const d of this.ambientDots) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (motif === 'sunset_city' || motif === 'night_city') {
      if (motif === 'sunset_city') {
        ctx.fillStyle = 'rgba(254, 215, 170, 0.52)';
        ctx.beginPath();
        ctx.arc(180, GROUND_Y - 64, 42, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.8)';
        ctx.beginPath();
        ctx.arc(290, 96, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      const heights = [68, 96, 54, 114, 78, 92, 60, 104, 74];
      ctx.fillStyle =
        motif === 'sunset_city' ? 'rgba(30, 27, 75, 0.28)' : 'rgba(15, 23, 42, 0.55)';
      heights.forEach((h, idx) => {
        const bx = idx * 42;
        ctx.fillRect(bx, GROUND_Y - h, 36, h);
        if (motif === 'night_city') {
          ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
          for (let wy = GROUND_Y - h + 10; wy < GROUND_Y - 14; wy += 14) {
            for (let wx = bx + 6; wx < bx + 28; wx += 10) {
              if ((wx + wy + idx) % 3 !== 0) {
                ctx.fillRect(wx, wy, 5, 7);
              }
            }
          }
          ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        }
      });
    } else if (motif === 'volcano') {
      ctx.fillStyle = 'rgba(15, 10, 10, 0.35)';
      ctx.beginPath();
      ctx.moveTo(40, GROUND_Y);
      ctx.lineTo(135, GROUND_Y - 108);
      ctx.lineTo(185, GROUND_Y - 108);
      ctx.lineTo(290, GROUND_Y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(251, 146, 60, 0.72)';
      for (const d of this.ambientDots) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (motif === 'ocean') {
      ctx.fillStyle = 'rgba(103, 232, 249, 0.08)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(40 + i * 110, 0);
        ctx.lineTo(95 + i * 110, 0);
        ctx.lineTo(150 + i * 110, GROUND_Y);
        ctx.lineTo(65 + i * 110, GROUND_Y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(165, 243, 252, 0.5)';
      ctx.lineWidth = 1.2;
      for (const d of this.ambientDots) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r + 1.1, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (motif === 'space') {
      ctx.fillStyle = 'rgba(192, 132, 252, 0.22)';
      ctx.beginPath();
      ctx.arc(280, 118, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(233, 213, 255, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(280, 118, 38, 9, -0.32, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawPipePair(ctx: CanvasRenderingContext2D, p: Pipe, cfg: LevelConfig): void {
    const halfGap = p.gap / 2;
    const topH = Math.max(0, p.gapY - halfGap);
    const botY = p.gapY + halfGap;
    const botH = Math.max(0, GROUND_Y - botY);

    // Top pipe
    if (topH > 0) {
      this.drawSinglePipe(ctx, p.x, 0, PIPE_WIDTH, topH, 'top', cfg);
    }
    // Bottom pipe
    if (botH > 0) {
      this.drawSinglePipe(ctx, p.x, botY, PIPE_WIDTH, botH, 'bottom', cfg);
    }
  }

  private drawSinglePipe(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    orientation: 'top' | 'bottom',
    cfg: LevelConfig
  ): void {
    // Main column
    ctx.fillStyle = cfg.pipeBodyColor;
    ctx.fillRect(x, y, w, h);

    // Highlight stripe on left
    ctx.fillStyle = cfg.pipeHighlightColor;
    ctx.fillRect(x + 5, y, 9, h);

    // Shadow stripe on right
    ctx.fillStyle = cfg.pipeShadowColor;
    ctx.fillRect(x + w - 11, y, 11, h);

    // Outline
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);

    // Lip cap
    const capH = Math.min(PIPE_CAP_HEIGHT, h);
    const capY = orientation === 'top' ? y + h - capH : y;
    const capX = x - PIPE_CAP_OVERHANG;
    const capW = w + PIPE_CAP_OVERHANG * 2;

    ctx.fillStyle = cfg.pipeRimColor;
    ctx.fillRect(capX, capY, capW, capH);
    ctx.fillStyle = cfg.pipeHighlightColor;
    ctx.fillRect(capX + 5, capY + 2, 10, Math.max(0, capH - 4));
    ctx.fillStyle = cfg.pipeShadowColor;
    ctx.fillRect(capX + capW - 12, capY + 2, 10, Math.max(0, capH - 4));

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(capX, capY, capW, capH);
  }

  private drawCoin(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const spin = Math.cos(this.coinSpinTime + x * 0.02);
    const rx = Math.max(2.6, Math.abs(spin) * COIN_RADIUS);
    const bob = Math.sin(this.coinSpinTime * 0.8 + x * 0.03) * 2.2;
    const cy = y + bob;

    ctx.save();
    // Soft outer glow
    ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
    ctx.beginPath();
    ctx.arc(x, cy, COIN_RADIUS + 4, 0, Math.PI * 2);
    ctx.fill();

    // Rim
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.ellipse(x + (spin >= 0 ? -1.4 : 1.4), cy, rx, COIN_RADIUS, 0, 0, Math.PI * 2);
    ctx.fill();

    // Main gold face
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, cy, rx, COIN_RADIUS, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner shine
    if (rx > 5) {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.ellipse(x, cy, rx * 0.55, COIN_RADIUS * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#b45309';
      ctx.fillRect(x - 1, cy - 4.5, 2, 9);
    }
    ctx.restore();
  }

  private drawGround(ctx: CanvasRenderingContext2D, cfg: LevelConfig): void {
    ctx.fillStyle = cfg.groundBodyColor;
    ctx.fillRect(0, GROUND_Y, CANVAS_WIDTH, GROUND_HEIGHT);

    // Top turf / rim strip
    ctx.fillStyle = cfg.groundTopColor;
    ctx.fillRect(0, GROUND_Y, CANVAS_WIDTH, 14);

    // Moving diagonal chevron stripes
    ctx.fillStyle = cfg.groundStripeColor;
    for (let x = -36; x < CANVAS_WIDTH + 36; x += 36) {
      const sx = x - this.groundOffset;
      ctx.beginPath();
      ctx.moveTo(sx, GROUND_Y + 14);
      ctx.lineTo(sx + 16, GROUND_Y + 14);
      ctx.lineTo(sx + 8, GROUND_Y + 3);
      ctx.lineTo(sx - 8, GROUND_Y + 3);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp ground top border
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(0, GROUND_Y, CANVAS_WIDTH, 2);
  }

  private drawBird(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.translate(BIRD_X, this.birdY);
    ctx.rotate(this.birdAngle);

    // Squash & stretch on flap
    const squash = this.squashTimer > 0 ? Math.sin((this.squashTimer / 0.14) * Math.PI) : 0;
    ctx.scale(1 - squash * 0.08, 1 + squash * 0.12);

    // Tail feathers
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(-11, -2);
    ctx.lineTo(-19, -6);
    ctx.lineTo(-17, 0);
    ctx.lineTo(-19, 5);
    ctx.lineTo(-11, 3);
    ctx.closePath();
    ctx.fill();

    // Body (yellow bird)
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, BIRD_RADIUS + 1.5, BIRD_RADIUS - 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Belly highlight
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.ellipse(2, 4, 8, 5, 0, 0, Math.PI);
    ctx.fill();

    // Wing
    const wingY = Math.sin(this.wingPhase) * 3.8;
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(-3, 1 + wingY * 0.45, 7, 4.6, -0.2 + wingY * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(6.5, -4, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(7.8, -4, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(8.4, -4.8, 0.75, 0, Math.PI * 2);
    ctx.fill();

    // Beak
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#9a3412';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(10.5, -1.5);
    ctx.lineTo(19, 1.5);
    ctx.lineTo(10.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawHud(ctx: CanvasRenderingContext2D, cfg: LevelConfig): void {
    // Subtle dark scrim at top so HUD text is legible across all 100 level skies
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, 44);

    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';

    // Left: World N: name & Level N/100
    ctx.textAlign = 'left';
    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(`World ${cfg.worldNumber}: ${cfg.worldName}`, 12, 14);

    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`Level ${cfg.level}/100`, 12, 31);

    // Right: Run Pipes & Coins
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`${this.pipesPassed} pipes`, CANVAS_WIDTH - 12, 14);

    ctx.fillStyle = '#fde047';
    ctx.fillText(`+${this.coinsCollected} coins`, CANVAS_WIDTH - 12, 31);
  }

  private drawLevelBanner(ctx: CanvasRenderingContext2D): void {
    const t = this.bannerTimer;
    const alpha = t < 0.35 ? t / 0.35 : t > 1.95 ? (2.25 - t) / 0.3 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

    const bw = 248;
    const bh = 50;
    const bx = (CANVAS_WIDTH - bw) / 2;
    const by = 56;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 10);
    ctx.fill();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde047';
    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(this.bannerTitle, CANVAS_WIDTH / 2, by + 17);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(this.bannerSubtitle, CANVAS_WIDTH / 2, by + 35);
    ctx.restore();
  }
}
