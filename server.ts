import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import {createServer as createViteServer} from 'vite';
import type {
  DailyState,
  NetworkType,
  PayingAddresses,
  PayoutRecord,
  PlayerState,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const DAILY_REWARDS = [3, 4, 5, 6, 8, 10, 20];
const COINS_PER_DOLLAR = 20;
const MIN_PAYOUT_USD = 15;
const MAX_PAYOUT_USD = 50;
const PAYOUT_FEE_USD = 5;

const PAYING_ADDRESSES: PayingAddresses = {
  USDT_BEP20: '0x2847946dffc285855401a447eff659fb5131c25f',
  SOL: 'AgMMwo8vXoXJGd5RuEFv7N9YRH2912hNY4JdmDr1B66X',
};

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BEP20_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface StoredPlayer {
  playerId: string;
  coins: number;
  highestLevel: number;
  bestScore: number;
  totalPipes: number;
  daily: {
    streak: number;
    lastClaimDate: string | null;
  };
  payouts: PayoutRecord[];
  createdAt: string;
}

interface DatabaseSchema {
  players: Record<string, StoredPlayer>;
}

interface ActiveRun {
  playerId: string;
  startLevel: number;
  startedAt: number;
}

const activeRuns = new Map<string, ActiveRun>();
let dbCache: DatabaseSchema = {players: {}};
let writeQueue: Promise<void> = Promise.resolve();

async function loadDb(): Promise<void> {
  await fs.mkdir(DATA_DIR, {recursive: true});
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseSchema;
    if (parsed && typeof parsed.players === 'object') {
      dbCache = parsed;
    }
  } catch {
    dbCache = {players: {}};
    await saveDb();
  }
}

async function saveDb(): Promise<void> {
  const payload = JSON.stringify(dbCache, null, 2);
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, {recursive: true});
    const tmpPath = `${DB_PATH}.tmp`;
    await fs.writeFile(tmpPath, payload, 'utf8');
    await fs.rename(tmpPath, DB_PATH);
  });
  await writeQueue;
}

function getOrCreatePlayer(playerIdRaw: string): StoredPlayer {
  const cleanId =
    typeof playerIdRaw === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(playerIdRaw)
      ? playerIdRaw
      : crypto.randomUUID();

  if (!dbCache.players[cleanId]) {
    dbCache.players[cleanId] = {
      playerId: cleanId,
      coins: 0,
      highestLevel: 1,
      bestScore: 0,
      totalPipes: 0,
      daily: {
        streak: 0,
        lastClaimDate: null,
      },
      payouts: [],
      createdAt: new Date().toISOString(),
    };
  }
  return dbCache.players[cleanId];
}

function getUtcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function parseDayNumber(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function resolveTodayDate(clientDate?: unknown): string {
  const serverToday = getUtcDateString();
  if (typeof clientDate === 'string' && DATE_RE.test(clientDate)) {
    const diff = Math.abs(parseDayNumber(clientDate) - parseDayNumber(serverToday));
    if (diff <= 1) {
      return clientDate;
    }
  }
  return serverToday;
}

function computeDailyState(player: StoredPlayer, todayStr: string): DailyState {
  const {streak, lastClaimDate} = player.daily;
  const todayNum = parseDayNumber(todayStr);

  if (!lastClaimDate) {
    return {
      streak: 0,
      lastClaimDate: null,
      canClaimToday: true,
      nextRewardIndex: 0,
      nextRewardCoins: DAILY_REWARDS[0],
      streakWasReset: false,
      rewards: DAILY_REWARDS,
    };
  }

  const lastNum = parseDayNumber(lastClaimDate);
  const diffDays = todayNum - lastNum;

  if (diffDays <= 0) {
    // Already claimed today
    const clampedStreak = Math.max(1, Math.min(7, streak));
    const nextIdx = clampedStreak >= 7 ? 0 : clampedStreak;
    return {
      streak: clampedStreak,
      lastClaimDate,
      canClaimToday: false,
      nextRewardIndex: nextIdx,
      nextRewardCoins: DAILY_REWARDS[nextIdx],
      streakWasReset: false,
      rewards: DAILY_REWARDS,
    };
  }

  if (diffDays === 1) {
    // Consecutive day! If previous cycle finished Day 7, start fresh at Day 1
    const effectiveStreak = streak >= 7 ? 0 : streak;
    return {
      streak: effectiveStreak,
      lastClaimDate,
      canClaimToday: true,
      nextRewardIndex: effectiveStreak,
      nextRewardCoins: DAILY_REWARDS[effectiveStreak],
      streakWasReset: false,
      rewards: DAILY_REWARDS,
    };
  }

  // Missed at least one full day -> reset streak
  return {
    streak: 0,
    lastClaimDate,
    canClaimToday: true,
    nextRewardIndex: 0,
    nextRewardCoins: DAILY_REWARDS[0],
    streakWasReset: streak > 0,
    rewards: DAILY_REWARDS,
  };
}

function buildPlayerState(player: StoredPlayer, todayStr: string): PlayerState {
  return {
    playerId: player.playerId,
    coins: player.coins,
    highestLevel: player.highestLevel,
    bestScore: player.bestScore,
    totalPipes: player.totalPipes,
    daily: computeDailyState(player, todayStr),
    payouts: player.payouts,
    payingAddresses: PAYING_ADDRESSES,
    serverTime: new Date().toISOString(),
  };
}

function estimateMinRunMs(startLevel: number, pipesPassed: number): number {
  if (pipesPassed <= 0) return 0;
  let totalMs = 0;
  for (let i = 0; i < pipesPassed; i++) {
    const lvl = Math.min(100, startLevel + Math.floor(i / 5));
    const t = (lvl - 1) / 99;
    const speed = 1.65 + 2.2 * Math.pow(t, 0.9);
    const spacing = 226 - 54 * t;
    const framesPerPipe = spacing / speed;
    // Allow generous first pipe entry + 0.65x tolerance for frame timing
    const factor = i === 0 ? 0.45 : 0.68;
    totalMs += framesPerPipe * (1000 / 60) * factor;
  }
  return totalMs;
}

function cleanupOldRuns(): void {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [token, run] of activeRuns.entries()) {
    if (run.startedAt < cutoff) {
      activeRuns.delete(token);
    }
  }
}

async function startServer(): Promise<void> {
  await loadDb();
  const app = express();
  app.use(express.json({limit: '128kb'}));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'fly2earn-backend',
      payingAddresses: PAYING_ADDRESSES,
    });
  });

  app.get('/api/state', async (req, res) => {
    const rawId =
      (req.headers['x-player-id'] as string | undefined) ??
      (req.query.playerId as string | undefined) ??
      '';
    const clientDate = req.query.clientDate as string | undefined;
    const todayStr = resolveTodayDate(clientDate);

    const existed = Boolean(rawId && dbCache.players[rawId]);
    const player = getOrCreatePlayer(rawId);
    if (!existed) {
      await saveDb();
    }
    res.json(buildPlayerState(player, todayStr));
  });

  app.post('/api/run/start', (req, res) => {
    cleanupOldRuns();
    const rawId =
      (req.headers['x-player-id'] as string | undefined) ?? req.body?.playerId;
    if (!rawId || !dbCache.players[rawId]) {
      res.status(400).json({error: 'Unknown player session. Reload state first.'});
      return;
    }
    const player = dbCache.players[rawId];
    const requestedLevel = Number(req.body?.startLevel ?? 1);
    if (
      !Number.isInteger(requestedLevel) ||
      requestedLevel < 1 ||
      requestedLevel > player.highestLevel
    ) {
      res.status(400).json({
        error: `Invalid start level. You have unlocked levels 1 to ${player.highestLevel}.`,
      });
      return;
    }

    const runToken = crypto.randomUUID();
    const startedAt = Date.now();
    activeRuns.set(runToken, {
      playerId: player.playerId,
      startLevel: requestedLevel,
      startedAt,
    });

    res.json({
      runToken,
      startLevel: requestedLevel,
      startedAt,
    });
  });

  app.post('/api/run/finish', async (req, res) => {
    const rawId =
      (req.headers['x-player-id'] as string | undefined) ?? req.body?.playerId;
    const runToken = req.body?.runToken as string | undefined;
    const pipesPassed = Number(req.body?.pipesPassed ?? 0);
    const coinsCollected = Number(req.body?.coinsCollected ?? 0);
    const todayStr = resolveTodayDate(req.body?.clientDate);

    if (!rawId || !dbCache.players[rawId]) {
      res.status(400).json({error: 'Unknown player session.'});
      return;
    }
    const player = dbCache.players[rawId];

    if (!runToken || !activeRuns.has(runToken)) {
      res.status(400).json({
        accepted: false,
        reason: 'Missing or expired run token.',
        pipesPassed: 0,
        coinsCredited: 0,
        reachedLevel: player.highestLevel,
        state: buildPlayerState(player, todayStr),
      });
      return;
    }

    const activeRun = activeRuns.get(runToken)!;
    activeRuns.delete(runToken);

    if (activeRun.playerId !== player.playerId) {
      res.status(403).json({error: 'Run token does not belong to this player.'});
      return;
    }

    // Plausibility checks (honestly documented as plausibility checks, not replay verification)
    if (
      !Number.isInteger(pipesPassed) ||
      pipesPassed < 0 ||
      pipesPassed > 2500 ||
      !Number.isInteger(coinsCollected) ||
      coinsCollected < 0 ||
      coinsCollected > pipesPassed + 1
    ) {
      res.status(400).json({
        accepted: false,
        reason: 'Run stats failed plausibility bounds.',
        pipesPassed: 0,
        coinsCredited: 0,
        reachedLevel: activeRun.startLevel,
        state: buildPlayerState(player, todayStr),
      });
      return;
    }

    const elapsedMs = Date.now() - activeRun.startedAt;
    const minExpectedMs = estimateMinRunMs(activeRun.startLevel, pipesPassed);
    if (pipesPassed >= 2 && elapsedMs < minExpectedMs) {
      res.status(400).json({
        accepted: false,
        reason: 'Run elapsed time was shorter than plausible physics duration.',
        pipesPassed: 0,
        coinsCredited: 0,
        reachedLevel: activeRun.startLevel,
        state: buildPlayerState(player, todayStr),
      });
      return;
    }

    const reachedLevel = Math.min(
      100,
      activeRun.startLevel + Math.floor(pipesPassed / 5)
    );
    player.coins += coinsCollected;
    player.highestLevel = Math.max(player.highestLevel, reachedLevel);
    player.bestScore = Math.max(player.bestScore, pipesPassed);
    player.totalPipes += pipesPassed;

    await saveDb();

    res.json({
      accepted: true,
      pipesPassed,
      coinsCredited: coinsCollected,
      reachedLevel,
      state: buildPlayerState(player, todayStr),
    });
  });

  app.post('/api/daily/claim', async (req, res) => {
    const rawId =
      (req.headers['x-player-id'] as string | undefined) ?? req.body?.playerId;
    const todayStr = resolveTodayDate(req.body?.clientDate);

    if (!rawId || !dbCache.players[rawId]) {
      res.status(400).json({error: 'Unknown player session.'});
      return;
    }
    const player = dbCache.players[rawId];
    const daily = computeDailyState(player, todayStr);

    if (!daily.canClaimToday) {
      res.status(400).json({
        error: 'You have already claimed today’s daily gift. Come back tomorrow!',
      });
      return;
    }

    const claimedCoins = DAILY_REWARDS[daily.nextRewardIndex];
    player.coins += claimedCoins;
    player.daily.streak = daily.nextRewardIndex + 1;
    player.daily.lastClaimDate = todayStr;

    await saveDb();

    res.json({
      claimedCoins,
      streakReset: daily.streakWasReset,
      state: buildPlayerState(player, todayStr),
    });
  });

  app.post('/api/payout/request', async (req, res) => {
    const rawId =
      (req.headers['x-player-id'] as string | undefined) ?? req.body?.playerId;
    const network = req.body?.network as NetworkType | undefined;
    const address = String(req.body?.address ?? '').trim();
    const rewardUsd = Number(req.body?.rewardUsd);
    const todayStr = resolveTodayDate(req.body?.clientDate);

    if (!rawId || !dbCache.players[rawId]) {
      res.status(400).json({error: 'Unknown player session.'});
      return;
    }
    const player = dbCache.players[rawId];

    if (network !== 'SOL' && network !== 'USDT_BEP20') {
      res.status(400).json({error: 'Choose a payout network: SOL or USDT (BEP20).'});
      return;
    }

    if (!address) {
      res.status(400).json({error: 'Enter your receiving wallet address.'});
      return;
    }

    if (network === 'SOL' && !SOLANA_ADDRESS_RE.test(address)) {
      res.status(400).json({
        error: 'Invalid Solana address. Must be 32 to 44 base58 characters.',
      });
      return;
    }

    if (network === 'USDT_BEP20' && !BEP20_ADDRESS_RE.test(address)) {
      res.status(400).json({
        error: 'Invalid BEP20 address. Must start with 0x followed by 40 hex characters.',
      });
      return;
    }

    if (
      !Number.isInteger(rewardUsd) ||
      rewardUsd < MIN_PAYOUT_USD ||
      rewardUsd > MAX_PAYOUT_USD
    ) {
      res.status(400).json({
        error: `Withdrawal reward must be a whole dollar amount between $${MIN_PAYOUT_USD} and $${MAX_PAYOUT_USD}.`,
      });
      return;
    }

    const coinsNeeded = rewardUsd * COINS_PER_DOLLAR;
    if (player.coins < coinsNeeded) {
      res.status(400).json({
        error: `Insufficient balance. $${rewardUsd} requires ${coinsNeeded} coins (you have ${player.coins} coins).`,
      });
      return;
    }

    player.coins -= coinsNeeded;
    const payout: PayoutRecord = {
      id: `req_${crypto.randomBytes(5).toString('hex')}`,
      network,
      address,
      rewardUsd,
      feeUsd: PAYOUT_FEE_USD,
      receiveUsd: rewardUsd - PAYOUT_FEE_USD,
      coinsSpent: coinsNeeded,
      status: 'PENDING',
      payingFromAddress: PAYING_ADDRESSES[network],
      createdAt: new Date().toISOString(),
    };
    player.payouts.unshift(payout);

    await saveDb();

    res.json({
      message: 'Pending, most requests are reviewed within 10 minutes',
      payout,
      state: buildPlayerState(player, todayStr),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Fly2Earn server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
