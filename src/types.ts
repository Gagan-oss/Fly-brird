export type NetworkType = 'SOL' | 'USDT_BEP20';

export interface PayingAddresses {
  USDT_BEP20: string;
  SOL: string;
}

export interface DailyState {
  streak: number; // 0..7 claimed in current cycle
  lastClaimDate: string | null; // YYYY-MM-DD
  canClaimToday: boolean;
  nextRewardIndex: number; // 0..6
  nextRewardCoins: number;
  streakWasReset: boolean;
  rewards: number[];
}

export interface PayoutRecord {
  id: string;
  network: NetworkType;
  address: string;
  rewardUsd: number;
  feeUsd: number;
  receiveUsd: number;
  coinsSpent: number;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED';
  payingFromAddress: string;
  createdAt: string;
}

export interface PlayerState {
  playerId: string;
  coins: number;
  highestLevel: number;
  bestScore: number;
  totalPipes: number;
  daily: DailyState;
  payouts: PayoutRecord[];
  payingAddresses: PayingAddresses;
  serverTime: string;
}

export interface ApiRunStartResponse {
  runToken: string;
  startLevel: number;
  startedAt: number;
}

export interface ApiRunFinishResponse {
  accepted: boolean;
  reason?: string;
  pipesPassed: number;
  coinsCredited: number;
  reachedLevel: number;
  state: PlayerState;
}

export interface ApiDailyClaimResponse {
  claimedCoins: number;
  streakReset: boolean;
  state: PlayerState;
}

export interface ApiPayoutResponse {
  message: string;
  payout: PayoutRecord;
  state: PlayerState;
}

export interface WorldTheme {
  worldIndex: number; // 1..10
  name: string;
  skyTop: [number, number, number]; // HSL [h, s, l]
  skyBottom: [number, number, number];
  pipeMain: [number, number, number];
  pipeAccent: [number, number, number];
  groundTop: [number, number, number];
  groundBody: [number, number, number];
  accentDetail: string;
  motif:
    | 'meadow'
    | 'forest'
    | 'desert'
    | 'beach'
    | 'snow'
    | 'sunset_city'
    | 'night_city'
    | 'volcano'
    | 'ocean'
    | 'space';
}

export interface LevelConfig {
  level: number; // 1..100
  worldNumber: number; // 1..10
  worldName: string;
  subLevel: number; // 1..10
  motif: WorldTheme['motif'];
  skyTopColor: string;
  skyBottomColor: string;
  pipeBodyColor: string;
  pipeHighlightColor: string;
  pipeShadowColor: string;
  pipeRimColor: string;
  groundTopColor: string;
  groundBodyColor: string;
  groundStripeColor: string;
  hudTextColor: string;
  gap: number;
  speed: number;
  spacing: number;
  moveAmp: number;
  moveFreq: number;
}
