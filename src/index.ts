import {SoundFX} from './audio.ts';
import {FlyGame, type GameStatus, type RunSummary} from './game.ts';
import {getLevelConfig} from './levels.ts';
import type {
  ApiDailyClaimResponse,
  ApiPayoutResponse,
  ApiRunFinishResponse,
  ApiRunStartResponse,
  NetworkType,
  PlayerState,
} from './types.ts';

type TabName = 'play' | 'daily' | 'wallet';

const PLAYER_ID_KEY = 'fly2earn_player_id';
const THEME_KEY = 'fly2earn_theme';
const COINS_PER_DOLLAR = 20;
const MIN_PAYOUT_USD = 15;
const MAX_PAYOUT_USD = 50;
const PAYOUT_FEE_USD = 5;

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BEP20_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

function getLocalDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shortenAddress(addr: string): string {
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function formatUsd(coins: number): string {
  return `$${(coins / COINS_PER_DOLLAR).toFixed(2)}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

class Fly2EarnApp {
  private sound = new SoundFX();
  private game!: FlyGame;
  private state: PlayerState | null = null;
  private activeTab: TabName = 'play';
  private selectedStartLevel = 1;
  private currentRunToken: string | null = null;
  private lastRunSummary: RunSummary | null = null;
  private lastRunNotice = '';

  private selectedNetwork: NetworkType = 'USDT_BEP20';
  private pendingConfirm: {
    network: NetworkType;
    address: string;
    rewardUsd: number;
  } | null = null;

  // DOM refs
  private rootEl!: HTMLElement;
  private mainEl!: HTMLElement;
  private topBalanceEl!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private themeBtn!: HTMLButtonElement;

  private canvasEl!: HTMLCanvasElement;
  private canvasOverlayEl!: HTMLElement;
  private overlayCardEl!: HTMLElement;

  private dailyTilesEl!: HTMLElement;
  private dailyStreakTextEl!: HTMLElement;
  private dailyClaimBtn!: HTMLButtonElement;
  private dailyFeedbackEl!: HTMLElement;

  private walletUsdEl!: HTMLElement;
  private walletCoinsEl!: HTMLElement;
  private progressFillEl!: HTMLElement;
  private progressTextEl!: HTMLElement;
  private netSolBtn!: HTMLButtonElement;
  private netBep20Btn!: HTMLButtonElement;
  private addressInput!: HTMLInputElement;
  private addressHintEl!: HTMLElement;
  private amountInput!: HTMLInputElement;
  private receivePreviewEl!: HTMLElement;
  private walletFeedbackEl!: HTMLElement;
  private requestPayoutBtn!: HTMLButtonElement;
  private payingAddressesEl!: HTMLElement;
  private payoutHistoryEl!: HTMLElement;

  private confirmModalEl!: HTMLElement;
  private confirmNetEl!: HTMLElement;
  private confirmAddrEl!: HTMLElement;
  private confirmRewardEl!: HTMLElement;
  private confirmReceiveEl!: HTMLElement;
  private confirmCancelBtn!: HTMLButtonElement;
  private confirmSubmitBtn!: HTMLButtonElement;

  public async init(): Promise<void> {
    this.applySavedTheme();
    this.mountShell();
    this.bindEvents();

    this.game = new FlyGame(this.canvasEl, this.sound, {
      onRunStartRequest: (lvl) => void this.handleRunStart(lvl),
      onRunFinish: (summary) => void this.handleRunFinish(summary),
      onStateChange: (status) => this.renderPlayOverlay(status),
    });

    await this.loadState();
    this.renderAll();
  }

  private getPlayerId(): string {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `p_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  }

  private async apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
    const playerId = this.getPlayerId();
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'x-player-id': playerId,
        ...(options?.headers ?? {}),
      },
    });
    const data = (await res.json()) as T & {error?: string};
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  private async loadState(): Promise<void> {
    try {
      const playerId = this.getPlayerId();
      const clientDate = encodeURIComponent(getLocalDateStr());
      const state = await this.apiFetch<PlayerState>(
        `/api/state?playerId=${encodeURIComponent(playerId)}&clientDate=${clientDate}`
      );
      localStorage.setItem(PLAYER_ID_KEY, state.playerId);
      this.state = state;
      if (this.selectedStartLevel > state.highestLevel) {
        this.selectedStartLevel = state.highestLevel;
      }
    } catch (err) {
      console.error('Failed to load backend state:', err);
    }
  }

  private applySavedTheme(): void {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark =
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved ? saved === 'dark' : prefersDark;
    document.documentElement.classList.toggle('dark', isDark);
  }

  private toggleTheme(): void {
    const isDark = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    this.updateThemeIcon();
  }

  private updateThemeIcon(): void {
    const isDark = document.documentElement.classList.contains('dark');
    this.themeBtn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light mode' : 'Switch to dark mode'
    );
    this.themeBtn.innerHTML = isDark
      ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`
      : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
  }

  private updateMuteIcon(): void {
    const muted = this.sound.isMuted();
    this.muteBtn.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
    this.muteBtn.innerHTML = muted
      ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`
      : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
  }

  private mountShell(): void {
    const app = document.getElementById('app');
    if (!app) return;
    this.rootEl = app;

    app.innerHTML = `
      <div class="app-shell">
        <header class="top-bar">
          <span class="brand">Fly2Earn</span>
          <div class="top-actions">
            <span class="balance-readout tabular-nums" aria-label="Coin balance">
              <span class="coin-dot" aria-hidden="true"></span>
              <span id="top-coins">0</span>
            </span>
            <button type="button" id="mute-btn" class="icon-btn" title="Toggle sound"></button>
            <button type="button" id="theme-btn" class="icon-btn" title="Toggle light or dark mode"></button>
          </div>
        </header>

        <main id="main-content" class="main-content play-mode">
          <!-- PLAY TAB -->
          <section id="tab-play" class="tab-panel play-panel active" aria-label="Play game">
            <div class="stage-wrap">
              <canvas id="game-canvas" width="360" height="520"></canvas>
              <div id="canvas-overlay" class="canvas-overlay">
                <div id="overlay-card" class="overlay-card"></div>
              </div>
            </div>
          </section>

          <!-- DAILY TAB -->
          <section id="tab-daily" class="tab-panel" aria-label="Daily gift">
            <div class="card">
              <div>
                <h2 class="card-title">7-Day Daily Gift</h2>
                <p id="daily-streak-text" class="muted" style="margin-top:4px;">Loading streak...</p>
              </div>
              <div id="daily-tiles" class="daily-tiles-row"></div>
              <p class="muted">Rewards: 3, 4, 5, 6, 8, 10, 20 coins. Missing a day resets your streak back to Day 1.</p>
              <div id="daily-feedback" class="feedback-banner hidden"></div>
              <button type="button" id="daily-claim-btn" class="btn-primary">Claim Today's Gift</button>
            </div>
          </section>

          <!-- WALLET TAB -->
          <section id="tab-wallet" class="tab-panel" aria-label="Wallet and payouts">
            <div class="card">
              <div class="wallet-hero">
                <div>
                  <div class="muted">Estimated Value</div>
                  <div id="wallet-usd" class="wallet-usd tabular-nums">$0.00</div>
                </div>
                <div class="wallet-coins tabular-nums"><span id="wallet-coins">0</span> coins</div>
              </div>
              <div class="field-group">
                <div style="display:flex;justify-content:space-between;font-size:0.8rem;font-weight:600;">
                  <span>Progress to $15 minimum</span>
                  <span id="progress-text" class="tabular-nums">0 / 300 coins</span>
                </div>
                <div class="progress-track">
                  <div id="progress-fill" class="progress-fill" style="width:0%"></div>
                </div>
              </div>
              <p class="muted">Rate: 20 coins = $1.00. Withdrawals are $15 to $50 in whole dollars only.</p>
            </div>

            <div class="card">
              <h2 class="card-title">Request Payout</h2>
              <div class="notice-box">
                <strong>Honest fee policy:</strong> A <strong>$5 fee is taken out of the reward</strong> (a $15 reward pays out $10). You never send money to anyone first.
              </div>

              <div class="field-group">
                <span class="field-label">Network</span>
                <div class="seg-group" role="group" aria-label="Payout network">
                  <button type="button" id="net-bep20" class="seg-btn active">USDT (BEP20)</button>
                  <button type="button" id="net-sol" class="seg-btn">SOL</button>
                </div>
              </div>

              <div class="field-group">
                <label class="field-label" for="payout-address">Receiving Address</label>
                <input id="payout-address" class="input-field mono" type="text" autocomplete="off" spellcheck="false" placeholder="0x... (40 hex characters)" />
                <span id="address-hint" class="muted">BEP20 format: 0x followed by 40 hex characters.</span>
              </div>

              <div class="field-group">
                <label class="field-label" for="payout-amount">Reward Amount (USD, whole dollars $15–$50)</label>
                <input id="payout-amount" class="input-field tabular-nums" type="number" inputmode="numeric" min="15" max="50" step="1" value="15" />
                <div class="quick-amounts">
                  <button type="button" class="quick-btn" data-amt="15">$15</button>
                  <button type="button" class="quick-btn" data-amt="25">$25</button>
                  <button type="button" class="quick-btn" data-amt="50">$50</button>
                  <button type="button" class="quick-btn" data-amt="max">Max</button>
                </div>
                <div id="receive-preview" class="muted tabular-nums">Reward: $15 · Fee: -$5 · You receive: $10</div>
              </div>

              <div id="wallet-feedback" class="feedback-banner hidden"></div>
              <button type="button" id="request-payout-btn" class="btn-primary">Request payout</button>

              <div id="paying-addresses" class="paying-info"></div>
            </div>

            <div class="card">
              <h2 class="card-title">Withdrawal Requests</h2>
              <div id="payout-history" class="payout-list">
                <p class="muted">No withdrawal requests yet.</p>
              </div>
            </div>
          </section>
        </main>

        <nav class="tab-bar" aria-label="Primary navigation">
          <button type="button" class="tab-btn active" data-tab="play">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 20 12 6 21 6 3"/></svg>
            <span>Play</span>
          </button>
          <button type="button" class="tab-btn" data-tab="daily">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>
            <span>Daily</span>
          </button>
          <button type="button" class="tab-btn" data-tab="wallet">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>
            <span>Wallet</span>
          </button>
        </nav>
      </div>

      <!-- CONFIRM WITHDRAWAL MODAL -->
      <div id="confirm-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div class="modal-card">
          <h2 id="confirm-title" class="overlay-title" style="text-align:left;">Confirm your withdrawal</h2>
          <div class="summary-rows">
            <div class="summary-row">
              <span class="muted">Network</span>
              <strong id="confirm-net"></strong>
            </div>
            <div class="summary-row">
              <span class="muted">Address</span>
              <strong id="confirm-addr" class="mono"></strong>
            </div>
            <div class="summary-row">
              <span class="muted">Reward</span>
              <strong id="confirm-reward" class="tabular-nums"></strong>
            </div>
            <div class="summary-row">
              <span class="muted">Fee (taken out of reward)</span>
              <strong class="tabular-nums">-$5</strong>
            </div>
            <div class="summary-row total">
              <span>You receive</span>
              <span id="confirm-receive" class="tabular-nums"></span>
            </div>
          </div>
          <p class="muted">A $5 fee is taken out of the reward. You never send money to anyone first.</p>
          <div class="modal-actions">
            <button type="button" id="confirm-cancel-btn" class="btn-secondary">Cancel</button>
            <button type="button" id="confirm-submit-btn" class="btn-primary">Confirm</button>
          </div>
        </div>
      </div>
    `;

    this.mainEl = document.getElementById('main-content')!;
    this.topBalanceEl = document.getElementById('top-coins')!;
    this.muteBtn = document.getElementById('mute-btn') as HTMLButtonElement;
    this.themeBtn = document.getElementById('theme-btn') as HTMLButtonElement;

    this.canvasEl = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.canvasOverlayEl = document.getElementById('canvas-overlay')!;
    this.overlayCardEl = document.getElementById('overlay-card')!;

    this.dailyTilesEl = document.getElementById('daily-tiles')!;
    this.dailyStreakTextEl = document.getElementById('daily-streak-text')!;
    this.dailyClaimBtn = document.getElementById('daily-claim-btn') as HTMLButtonElement;
    this.dailyFeedbackEl = document.getElementById('daily-feedback')!;

    this.walletUsdEl = document.getElementById('wallet-usd')!;
    this.walletCoinsEl = document.getElementById('wallet-coins')!;
    this.progressFillEl = document.getElementById('progress-fill')!;
    this.progressTextEl = document.getElementById('progress-text')!;
    this.netSolBtn = document.getElementById('net-sol') as HTMLButtonElement;
    this.netBep20Btn = document.getElementById('net-bep20') as HTMLButtonElement;
    this.addressInput = document.getElementById('payout-address') as HTMLInputElement;
    this.addressHintEl = document.getElementById('address-hint')!;
    this.amountInput = document.getElementById('payout-amount') as HTMLInputElement;
    this.receivePreviewEl = document.getElementById('receive-preview')!;
    this.walletFeedbackEl = document.getElementById('wallet-feedback')!;
    this.requestPayoutBtn = document.getElementById(
      'request-payout-btn'
    ) as HTMLButtonElement;
    this.payingAddressesEl = document.getElementById('paying-addresses')!;
    this.payoutHistoryEl = document.getElementById('payout-history')!;

    this.confirmModalEl = document.getElementById('confirm-modal')!;
    this.confirmNetEl = document.getElementById('confirm-net')!;
    this.confirmAddrEl = document.getElementById('confirm-addr')!;
    this.confirmRewardEl = document.getElementById('confirm-reward')!;
    this.confirmReceiveEl = document.getElementById('confirm-receive')!;
    this.confirmCancelBtn = document.getElementById(
      'confirm-cancel-btn'
    ) as HTMLButtonElement;
    this.confirmSubmitBtn = document.getElementById(
      'confirm-submit-btn'
    ) as HTMLButtonElement;

    this.updateMuteIcon();
    this.updateThemeIcon();
  }

  private bindEvents(): void {
    this.muteBtn.addEventListener('click', () => {
      this.sound.toggleMute();
      this.updateMuteIcon();
    });

    this.themeBtn.addEventListener('click', () => {
      this.toggleTheme();
    });

    // Bottom tabs
    document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as TabName;
        this.switchTab(tab);
      });
    });

    // Canvas flap input (pointerdown works seamlessly for mouse & touch without 300ms delay)
    this.canvasEl.addEventListener('pointerdown', (e) => {
      if (this.activeTab !== 'play') return;
      e.preventDefault();
      if (this.game.getStatus() === 'PLAYING') {
        this.game.flap();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.activeTab !== 'play') return;
      if (!this.confirmModalEl.classList.contains('hidden')) return;
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        if (e.repeat) return;
        const status = this.game.getStatus();
        if (status === 'IDLE') {
          this.game.startAndFlap(this.selectedStartLevel);
        } else if (status === 'PLAYING') {
          this.game.flap();
        }
      }
    });

    window.addEventListener('resize', () => {
      this.game?.setupDpr();
    });

    // Daily Claim
    this.dailyClaimBtn.addEventListener('click', () => void this.claimDaily());

    // Wallet Network Switch
    this.netBep20Btn.addEventListener('click', () => this.setNetwork('USDT_BEP20'));
    this.netSolBtn.addEventListener('click', () => this.setNetwork('SOL'));

    this.amountInput.addEventListener('input', () => this.updateReceivePreview());

    document.querySelectorAll<HTMLButtonElement>('.quick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const amt = btn.dataset.amt;
        if (amt === 'max') {
          const coins = this.state?.coins ?? 0;
          const maxAffordable = Math.min(
            MAX_PAYOUT_USD,
            Math.max(MIN_PAYOUT_USD, Math.floor(coins / COINS_PER_DOLLAR))
          );
          this.amountInput.value = String(maxAffordable);
        } else if (amt) {
          this.amountInput.value = amt;
        }
        this.updateReceivePreview();
      });
    });

    this.requestPayoutBtn.addEventListener('click', () => this.handleRequestPayoutClick());
    this.confirmCancelBtn.addEventListener('click', () => this.closeConfirmModal());
    this.confirmSubmitBtn.addEventListener('click', () => void this.submitConfirmedPayout());
  }

  private switchTab(tab: TabName): void {
    this.activeTab = tab;
    this.mainEl.classList.toggle('play-mode', tab === 'play');

    document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll<HTMLElement>('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tab}`);
    });

    if (tab === 'daily') {
      this.renderDaily();
    } else if (tab === 'wallet') {
      this.renderWallet();
    }
  }

  private async handleRunStart(startLevel: number): Promise<void> {
    this.currentRunToken = null;
    this.lastRunNotice = '';
    try {
      const playerId = this.getPlayerId();
      const res = await this.apiFetch<ApiRunStartResponse>('/api/run/start', {
        method: 'POST',
        body: JSON.stringify({playerId, startLevel}),
      });
      this.currentRunToken = res.runToken;
    } catch (err) {
      console.warn('Could not register run start:', err);
    }
  }

  private async handleRunFinish(summary: RunSummary): Promise<void> {
    this.lastRunSummary = summary;
    this.renderPlayOverlay('CRASHED');

    if (!this.currentRunToken) {
      // Fallback: refresh state if start token wasn't obtained
      await this.loadState();
      this.renderAll();
      return;
    }

    const token = this.currentRunToken;
    this.currentRunToken = null;

    try {
      const playerId = this.getPlayerId();
      const res = await this.apiFetch<ApiRunFinishResponse>('/api/run/finish', {
        method: 'POST',
        body: JSON.stringify({
          playerId,
          runToken: token,
          pipesPassed: summary.pipesPassed,
          coinsCollected: summary.coinsCollected,
          clientDate: getLocalDateStr(),
        }),
      });
      this.state = res.state;
      this.lastRunNotice = res.accepted
        ? res.coinsCredited > 0
          ? `+${res.coinsCredited} coins saved to wallet.`
          : ''
        : res.reason || 'Run could not be credited.';
      this.renderAll();
    } catch (err) {
      this.lastRunNotice =
        err instanceof Error ? err.message : 'Could not save run to backend.';
      this.renderPlayOverlay('CRASHED');
    }
  }

  private renderAll(): void {
    this.topBalanceEl.textContent = String(this.state?.coins ?? 0);
    this.renderPlayOverlay(this.game.getStatus());
    this.renderDaily();
    this.renderWallet();
  }

  private renderPlayOverlay(status: GameStatus): void {
    if (status === 'PLAYING') {
      this.canvasOverlayEl.classList.add('hidden');
      return;
    }
    this.canvasOverlayEl.classList.remove('hidden');

    const highest = this.state?.highestLevel ?? 1;
    if (this.selectedStartLevel > highest) {
      this.selectedStartLevel = highest;
    }
    const levelOptionsHtml = Array.from({length: highest}, (_, i) => {
      const lvl = i + 1;
      const cfg = getLevelConfig(lvl);
      const selected = lvl === this.selectedStartLevel ? 'selected' : '';
      return `<option value="${lvl}" ${selected}>Lv ${lvl} · ${escapeHtml(cfg.worldName)}</option>`;
    }).join('');

    if (status === 'IDLE') {
      const cfg = getLevelConfig(this.selectedStartLevel);
      this.overlayCardEl.innerHTML = `
        <h1 class="overlay-title">Fly2Earn</h1>
        <p class="overlay-sub">
          World ${cfg.worldNumber}: ${escapeHtml(cfg.worldName)} · Level ${cfg.level}/100<br/>
          Tap, click, or press Space to flap. Collect the spinning gold coin in each gap.
        </p>
        <div class="level-picker-row">
          <label for="start-level-select">Start level</label>
          <select id="start-level-select" class="select-field">${levelOptionsHtml}</select>
        </div>
        <button type="button" id="start-run-btn" class="btn-primary">Fly Now</button>
      `;
    } else {
      const summary = this.lastRunSummary ?? {
        startLevel: this.selectedStartLevel,
        reachedLevel: this.game.getCurrentLevel(),
        pipesPassed: 0,
        coinsCollected: 0,
      };
      const bestScore = this.state?.bestScore ?? summary.pipesPassed;
      const noticeHtml = this.lastRunNotice
        ? `<p class="muted" style="font-size:0.78rem;">${escapeHtml(this.lastRunNotice)}</p>`
        : '';

      this.overlayCardEl.innerHTML = `
        <h2 class="overlay-title">Flight Ended</h2>
        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-label">Pipes Passed</div>
            <div class="stat-value tabular-nums">${summary.pipesPassed}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Coins Earned</div>
            <div class="stat-value tabular-nums">+${summary.coinsCollected}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Reached</div>
            <div class="stat-value tabular-nums">Lv ${summary.reachedLevel}/100</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Best Pipes</div>
            <div class="stat-value tabular-nums">${bestScore}</div>
          </div>
        </div>
        ${noticeHtml}
        <div class="level-picker-row">
          <label for="start-level-select">Restart from</label>
          <select id="start-level-select" class="select-field">${levelOptionsHtml}</select>
        </div>
        <button type="button" id="start-run-btn" class="btn-primary">Play Again</button>
      `;
    }

    const selectEl = document.getElementById(
      'start-level-select'
    ) as HTMLSelectElement | null;
    if (selectEl) {
      selectEl.addEventListener('change', () => {
        this.selectedStartLevel = Number(selectEl.value) || 1;
        this.game.resetToLevel(this.selectedStartLevel);
      });
    }

    const startBtn = document.getElementById('start-run-btn');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        this.game.startAndFlap(this.selectedStartLevel);
      });
    }
  }

  private renderDaily(): void {
    const daily = this.state?.daily;
    const rewards = daily?.rewards ?? [3, 4, 5, 6, 8, 10, 20];
    const streak = daily?.streak ?? 0;
    const canClaim = daily?.canClaimToday ?? true;
    const nextIdx = daily?.nextRewardIndex ?? 0;

    if (daily?.streakWasReset) {
      this.dailyStreakTextEl.textContent =
        'You missed a day, so your streak reset to Day 1.';
    } else if (canClaim) {
      this.dailyStreakTextEl.textContent = `Day ${nextIdx + 1} of 7 is ready to claim (+${rewards[nextIdx]} coins).`;
    } else {
      this.dailyStreakTextEl.textContent = `Day ${streak} of 7 claimed today. Come back tomorrow to continue your streak.`;
    }

    this.dailyTilesEl.innerHTML = rewards
      .map((amount, idx) => {
        const isClaimed = canClaim ? idx < streak : idx < streak;
        const isReady = canClaim && idx === nextIdx;
        const cls = isClaimed ? 'claimed' : isReady ? 'ready' : '';
        const statusLabel = isClaimed ? 'Done' : isReady ? 'Today' : 'Soon';
        return `
          <div class="day-tile ${cls}">
            <span class="day-num">D${idx + 1}</span>
            <span class="day-coins tabular-nums">+${amount}</span>
            <span class="day-state">${statusLabel}</span>
          </div>
        `;
      })
      .join('');

    this.dailyClaimBtn.disabled = !canClaim;
    this.dailyClaimBtn.textContent = canClaim
      ? `Claim Day ${nextIdx + 1} (+${rewards[nextIdx]} coins)`
      : 'Claimed for Today';
  }

  private async claimDaily(): Promise<void> {
    this.dailyFeedbackEl.classList.add('hidden');
    this.dailyClaimBtn.disabled = true;
    try {
      const playerId = this.getPlayerId();
      const res = await this.apiFetch<ApiDailyClaimResponse>('/api/daily/claim', {
        method: 'POST',
        body: JSON.stringify({playerId, clientDate: getLocalDateStr()}),
      });
      this.state = res.state;
      this.sound.playCoin();
      this.dailyFeedbackEl.className = 'feedback-banner success';
      this.dailyFeedbackEl.textContent = res.streakReset
        ? `Streak was reset after a missed day. Claimed Day 1 (+${res.claimedCoins} coins)!`
        : `Claimed +${res.claimedCoins} coins!`;
      this.renderAll();
    } catch (err) {
      this.dailyFeedbackEl.className = 'feedback-banner error';
      this.dailyFeedbackEl.textContent =
        err instanceof Error ? err.message : 'Could not claim daily gift.';
      this.renderDaily();
    }
  }

  private setNetwork(network: NetworkType): void {
    this.selectedNetwork = network;
    this.netBep20Btn.classList.toggle('active', network === 'USDT_BEP20');
    this.netSolBtn.classList.toggle('active', network === 'SOL');

    if (network === 'SOL') {
      this.addressInput.placeholder = 'Solana address (32–44 base58 chars)';
      this.addressHintEl.textContent =
        'Solana format: 32 to 44 base58 characters (no 0, O, I, or l).';
    } else {
      this.addressInput.placeholder = '0x... (40 hex characters)';
      this.addressHintEl.textContent =
        'BEP20 format: 0x followed by 40 hexadecimal characters.';
    }
  }

  private updateReceivePreview(): void {
    const raw = Number(this.amountInput.value);
    if (!Number.isFinite(raw) || raw < MIN_PAYOUT_USD || !Number.isInteger(raw)) {
      this.receivePreviewEl.textContent =
        'Enter a whole dollar amount between $15 and $50.';
      return;
    }
    const clamped = Math.min(MAX_PAYOUT_USD, raw);
    const receive = clamped - PAYOUT_FEE_USD;
    const coinsNeeded = clamped * COINS_PER_DOLLAR;
    this.receivePreviewEl.textContent = `Reward: $${clamped} (${coinsNeeded} coins) · Fee: -$${PAYOUT_FEE_USD} · You receive: $${receive}`;
  }

  private renderWallet(): void {
    const coins = this.state?.coins ?? 0;
    const minCoins = MIN_PAYOUT_USD * COINS_PER_DOLLAR; // 300
    const pct = Math.min(100, (coins / minCoins) * 100);

    this.walletUsdEl.textContent = formatUsd(coins);
    this.walletCoinsEl.textContent = String(coins);
    this.progressFillEl.style.width = `${pct.toFixed(1)}%`;
    this.progressTextEl.textContent = `${Math.min(coins, minCoins)} / ${minCoins} coins ($${Math.min(MIN_PAYOUT_USD, coins / COINS_PER_DOLLAR).toFixed(2)} / $15.00)`;

    this.updateReceivePreview();

    if (this.state?.payingAddresses) {
      this.payingAddressesEl.innerHTML = `
        <strong>Treasury payout sender addresses (for transparency — never send funds here):</strong><br/>
        USDT (BNB / BEP20): <span class="mono">${escapeHtml(this.state.payingAddresses.USDT_BEP20)}</span><br/>
        Solana (SOL): <span class="mono">${escapeHtml(this.state.payingAddresses.SOL)}</span>
      `;
    }

    const payouts = this.state?.payouts ?? [];
    if (payouts.length === 0) {
      this.payoutHistoryEl.innerHTML =
        '<p class="muted">No withdrawal requests yet.</p>';
    } else {
      this.payoutHistoryEl.innerHTML = payouts
        .map((p) => {
          const netLabel = p.network === 'SOL' ? 'SOL' : 'USDT (BEP20)';
          const dateLabel = new Date(p.createdAt).toLocaleDateString();
          return `
            <div class="payout-item">
              <div>
                <strong>${netLabel} · ${escapeHtml(shortenAddress(p.address))}</strong>
                <div class="muted">${dateLabel} · Reward $${p.rewardUsd} (-$${p.feeUsd} fee) → $${p.receiveUsd}</div>
              </div>
              <strong class="tabular-nums">${escapeHtml(p.status)}</strong>
            </div>
          `;
        })
        .join('');
    }
  }

  private showWalletFeedback(kind: 'error' | 'success', msg: string): void {
    this.walletFeedbackEl.className = `feedback-banner ${kind}`;
    this.walletFeedbackEl.textContent = msg;
  }

  private handleRequestPayoutClick(): void {
    const coins = this.state?.coins ?? 0;
    const address = this.addressInput.value.trim();
    const rawAmount = this.amountInput.value.trim();
    const rewardUsd = Number(rawAmount);

    if (this.selectedNetwork !== 'SOL' && this.selectedNetwork !== 'USDT_BEP20') {
      this.showWalletFeedback('error', 'Choose a payout network: SOL or USDT (BEP20).');
      return;
    }

    if (!address) {
      const label = this.selectedNetwork === 'SOL' ? 'Solana' : 'USDT (BEP20)';
      this.showWalletFeedback('error', `Enter your ${label} receiving address.`);
      return;
    }

    if (this.selectedNetwork === 'SOL' && !SOLANA_ADDRESS_RE.test(address)) {
      this.showWalletFeedback(
        'error',
        'Invalid Solana address. It must be 32–44 base58 characters (no 0, O, I, or l).'
      );
      return;
    }

    if (this.selectedNetwork === 'USDT_BEP20' && !BEP20_ADDRESS_RE.test(address)) {
      this.showWalletFeedback(
        'error',
        'Invalid BEP20 address. It must start with 0x followed by 40 hex characters.'
      );
      return;
    }

    if (!rawAmount || !Number.isInteger(rewardUsd)) {
      this.showWalletFeedback(
        'error',
        'Enter a whole dollar withdrawal amount between $15 and $50 (no cents).'
      );
      return;
    }

    if (rewardUsd < MIN_PAYOUT_USD || rewardUsd > MAX_PAYOUT_USD) {
      this.showWalletFeedback(
        'error',
        `Withdrawal amount must be between $${MIN_PAYOUT_USD} and $${MAX_PAYOUT_USD}.`
      );
      return;
    }

    const coinsNeeded = rewardUsd * COINS_PER_DOLLAR;
    if (coins < coinsNeeded) {
      const missingCoins = coinsNeeded - coins;
      this.showWalletFeedback(
        'error',
        `Not enough coins for $${rewardUsd}. You have ${coins} coins (${formatUsd(coins)}) and need ${coinsNeeded} coins (${missingCoins} more coins).`
      );
      return;
    }

    this.walletFeedbackEl.classList.add('hidden');
    this.openConfirmModal(this.selectedNetwork, address, rewardUsd);
  }

  private openConfirmModal(
    network: NetworkType,
    address: string,
    rewardUsd: number
  ): void {
    this.pendingConfirm = {network, address, rewardUsd};
    this.confirmNetEl.textContent = network === 'SOL' ? 'SOL' : 'USDT (BEP20)';
    this.confirmAddrEl.textContent = shortenAddress(address);
    this.confirmRewardEl.textContent = `$${rewardUsd} (${rewardUsd * COINS_PER_DOLLAR} coins)`;
    this.confirmReceiveEl.textContent = `$${rewardUsd - PAYOUT_FEE_USD}`;
    this.confirmModalEl.classList.remove('hidden');
  }

  private closeConfirmModal(): void {
    this.pendingConfirm = null;
    this.confirmModalEl.classList.add('hidden');
  }

  private async submitConfirmedPayout(): Promise<void> {
    if (!this.pendingConfirm) return;
    const {network, address, rewardUsd} = this.pendingConfirm;

    this.confirmSubmitBtn.disabled = true;
    this.confirmSubmitBtn.textContent = 'Submitting...';

    try {
      const playerId = this.getPlayerId();
      const res = await this.apiFetch<ApiPayoutResponse>('/api/payout/request', {
        method: 'POST',
        body: JSON.stringify({
          playerId,
          network,
          address,
          rewardUsd,
          clientDate: getLocalDateStr(),
        }),
      });
      this.state = res.state;
      this.closeConfirmModal();
      this.showWalletFeedback(
        'success',
        res.message || 'Pending, most requests are reviewed within 10 minutes'
      );
      this.addressInput.value = '';
      this.renderAll();
    } catch (err) {
      this.closeConfirmModal();
      this.showWalletFeedback(
        'error',
        err instanceof Error ? err.message : 'Failed to submit payout request.'
      );
    } finally {
      this.confirmSubmitBtn.disabled = false;
      this.confirmSubmitBtn.textContent = 'Confirm';
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new Fly2EarnApp();
  void app.init();
});
