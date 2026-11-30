# Fly2Earn

A mobile-first flappy-style browser arcade game with a small Express backend.

## Features

- **360×520 HTML5 Canvas Game (zero external assets)**
  - Yellow bird with gravity `0.25` and flap impulse `-5.2` (tap, click, or `Space` / `ArrowUp`).
  - Spinning gold coin centered inside every pipe gap (`+1 coin` on pickup).
  - **100 levels** across **10 worlds** (10 levels each): Meadow, Forest, Desert, Beach, Snowfields, Sunset City, Night City, Volcano, Deep Ocean, Space.
  - Every level has its own sky, pipe, and ground colours, HUD (`World N: name` & `Level N/100`), and a short level-up banner.
  - Level advances every 5 pipes passed; gaps narrow and pipe speed rises smoothly from Level 1 to Level 100. From Level 16 onward, pipes move up and down.
  - Players can start or restart from any level they have already reached.
  - Procedural **Web Audio API** sound effects (`flap`, `coin`, `level-up`, `crash`) with a mute toggle.
- **7-Day Daily Gift**
  - Rewards `3, 4, 5, 6, 8, 10, 20` coins shown as a 7-tile row. Missing a day resets the streak back to Day 1.
- **Mobile-First Tabs & Themes**
  - `Play`, `Daily`, and `Wallet` tabs, Light & Dark mode toggle, and `env(safe-area-inset-*)` phone padding.
- **Wallet & Payouts (Honest & Transparent)**
  - `20 coins = $1.00`, with a progress bar toward the `$15` minimum (`300 coins`).
  - Withdrawals: `$15` minimum, `$50` maximum, whole dollars only.
  - **Fee transparency**: A `$5` fee is **taken out of the reward** (for example, a `$15` reward pays out `$10`). The player never sends money to anyone first.
  - Supports **SOL** (32–44 base58 characters) and **USDT (BEP20)** (`0x` + 40 hex characters) with clear validation messages, a `"Confirm your withdrawal"` screen, and `"Pending, most requests are reviewed within 10 minutes"` confirmation state.
  - No referral program.

## Configured Paying Addresses (Treasury Sender Addresses)

- **USDT (BNB / BEP20)**: `0x2847946dffc285855401a447eff659fb5131c25f`
- **Solana (SOL)**: `AgMMwo8vXoXJGd5RuEFv7N9YRH2912hNY4JdmDr1B66X`

*(Players never send deposits or fees to these addresses; payouts are sent from these addresses after review.)*

## Important Honesty & Compliance Notes

1. **Run Checks Are Plausibility Checks, Not Full Replay Verification**:
   `/api/run/start` and `/api/run/finish` validate one-time run tokens, coin-to-pipe ratios (`coinsCollected <= pipesPassed + 1`), level unlock bounds, and minimum plausible elapsed physics time. They do **not** run deterministic server-side physics replay verification of every flap timestamp, so a determined client could still spoof requests if operating outside normal gameplay.
2. **Payouts Require Real Funding & Local Regulatory Review**:
   Withdrawal requests are stored in `data/db.json` with status `PENDING` for manual/external review. Actually fulfilling payouts requires funding the treasury paying addresses above and verifying compliance with local gaming, sweepstakes, consumer-protection, tax, and financial transmission rules in your operating jurisdictions.

## Running Locally

```bash
npm install
npm run dev      # Starts Express + Vite on http://0.0.0.0:3000
npm run build    # Builds production frontend into dist/
npm start        # Runs production Express server on port 3000
```
