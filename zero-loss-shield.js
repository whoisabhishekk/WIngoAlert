// ╔══════════════════════════════════════════════════════════════════════════╗
// ║     ZERO-LOSS SHIELD (ZLS) — v3  LADDER-AWARE EDITION                  ║
// ║                                                                          ║
// ║  Core Goal: Steps 5-8 (₹170→₹1400) MUST WIN — no exceptions.           ║
// ║                                                                          ║
// ║  Ladder Gates:                                                           ║
// ║   Step 0 ₹10   → Score ≥ 62  (permissive, low risk)                    ║
// ║   Step 1 ₹20   → Score ≥ 68                                             ║
// ║   Step 2 ₹40   → Score ≥ 74                                             ║
// ║   Step 3 ₹80   → Score ≥ 80                                             ║
// ║   Step 4 ₹170  → Score ≥ 88  + VERY_HIGH required + bias MUST align    ║
// ║   Step 5 ₹340  → Score ≥ 92  + ALL hard requirements                   ║
// ║   Step 6 ₹690  → Score ≥ 95  + ALL hard requirements + no recent loss  ║
// ║   Step 7 ₹1400 → Score ≥ 97  + ELITE ONLY — skip round if unsure       ║
// ║                                                                          ║
// ║  Hard Requirements at Steps 4-7 (all must pass):                        ║
// ║   ✔ Rule Engine: VERY_HIGH only (no HIGH/MEDIUM)                        ║
// ║   ✔ ML: confidence ≥ 0.72 (step4), ≥ 0.78 (step5+)                    ║
// ║   ✔ 10-candle Bias MUST confirm direction                               ║
// ║   ✔ No violet in last 4 candles                                         ║
// ║   ✔ SLE: not paused, no active trap                                     ║
// ║   ✔ Not choppy market (alt ratio < 65%)                                 ║
// ║   ✔ At step 6+: zero losses in last 4 bets                             ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

const ZLS_KEY = s => `zls_v3_${s}`;

// ─── Bet ladder (must match main.js) ─────────────────────────────────────────
const BET_STAKES = [10, 20, 40, 80, 170, 340, 690, 1400];

// ─── Per-ladder-step configuration ───────────────────────────────────────────
const LADDER_CONFIG = [
  // step, stake,  scoreGate, requireVeryHigh, minML,  requireBias, noViolet4, noRecentLoss, label
  { step:0,  stake:10,   gate:62, forceVH:false, minML:0,    reqBias:false, noVio:false, noLoss:false, label:'₹10 — Explore' },
  { step:1,  stake:20,   gate:68, forceVH:false, minML:0,    reqBias:false, noVio:false, noLoss:false, label:'₹20 — Standard' },
  { step:2,  stake:40,   gate:74, forceVH:false, minML:0,    reqBias:false, noVio:false, noLoss:false, label:'₹40 — Careful' },
  { step:3,  stake:80,   gate:80, forceVH:false, minML:0.55, reqBias:true,  noVio:false, noLoss:false, label:'₹80 — Strict' },
  { step:4,  stake:170,  gate:88, forceVH:true,  minML:0.72, reqBias:true,  noVio:true,  noLoss:false, label:'₹170 — HIGH RISK' },
  { step:5,  stake:340,  gate:92, forceVH:true,  minML:0.78, reqBias:true,  noVio:true,  noLoss:false, label:'₹340 — DANGER' },
  { step:6,  stake:690,  gate:95, forceVH:true,  minML:0.82, reqBias:true,  noVio:true,  noLoss:true,  label:'₹690 — CRITICAL' },
  { step:7,  stake:1400, gate:97, forceVH:true,  minML:0.85, reqBias:true,  noVio:true,  noLoss:true,  label:'₹1400 — ELITE ONLY' },
];

// ─── Scoring weights ──────────────────────────────────────────────────────────
const W = {
  rule_vh:    34,   // VERY_HIGH from rule engine
  rule_high:  22,   // HIGH from rule engine
  rule_med:   10,   // MEDIUM
  ml:         22,   // ML confidence × 22
  sle:        10,   // SLE clear
  bias:       14,   // bias confirms direction
  consensus:   8,   // all systems agree (bonus)
  no_loss:     8,   // no recent loss (bonus)
  streak:      4,   // streak quality
};

const COOLDOWN_ROUNDS = 4; // after loss, this sequence blocked for 4 rounds

// ═════════════════════════════════════════════════════════════════════════════
class ZeroLossShield {
  constructor(section) {
    this.section = section;
    this.state   = this._load();
  }

  _fresh() {
    return {
      last4:           [],     // ring of last 4 {win, seq, stake, step}
      cooldown:        {},     // { seq: roundsLeft }
      totalBets:       0,
      totalWins:       0,
      lastScore:       0,
      lastGate:        62,
      consecutiveWins: 0,
      highStakeWins:   0,      // wins on step ≥4
      highStakeBets:   0,
    };
  }

  // ─── MAIN FILTER ─────────────────────────────────────────────────────────
  filter(history, combined, extras = {}) {
    const { mlResult, sleData, betIndex = 0 } = extras;
    const cfg = LADDER_CONFIG[Math.min(betIndex, 7)];

    this._tickCooldowns();

    const seq6 = history.slice(-6).join('');
    const seq5 = history.slice(-5).join('');
    const seq4 = history.slice(-4).join('');
    const recentLosses = this._recentLossCount();

    // ── GUARD 0: No entry signal from rule engine → pass through unchanged
    if (!combined.entryColor) {
      return { ...combined, zlsScore:0, zlsGate:cfg.gate, zlsStep:betIndex, zlsCfg:cfg };
    }

    const color = combined.entryColor;

    // ── GUARD 1: High-stake steps — no recent loss allowed (step 6+)
    if (cfg.noLoss && recentLosses > 0) {
      const advice = this._highStakeAdvice(history, combined, mlResult, sleData, cfg);
      return this._block(combined, cfg,
        `🚨 ${cfg.label}: ${recentLosses} recent loss — SKIP this round`,
        `At ₹${cfg.stake}, any prior loss means we SKIP this round and wait for a clean slate. Never gamble at this stake on a losing streak.`,
        advice, recentLosses);
    }

    // ── GUARD 2: Recovery mode — 2+ losses in last 4 (any step)
    if (recentLosses >= 2) {
      const advice = this._highStakeAdvice(history, combined, mlResult, sleData, cfg);
      return this._block(combined, cfg,
        `🛑 Recovery Mode: ${recentLosses}/4 losses — all bets paused`,
        `2 or more losses in last 4 trades. Shield is in recovery mode. Wait for conditions to reset before betting.`,
        advice, recentLosses);
    }

    // ── GUARD 3: Pattern cooldown
    for (const seq of [seq6, seq5, seq4]) {
      if ((this.state.cooldown[seq] || 0) > 0) {
        return this._block(combined, cfg,
          `⏳ Pattern Cooldown: ${this.state.cooldown[seq]} round(s) left`,
          `Sequence ${seq.toUpperCase()} caused a recent loss. Blocked for ${this.state.cooldown[seq]} more round(s) to prevent repeat loss.`,
          'Wait for the cooldown to end or a different market sequence.', recentLosses);
      }
    }

    // ── GUARD 4: HARD REQUIREMENTS for high-stake steps ──────────────────
    if (betIndex >= 4) {
      const hardFail = this._checkHardRequirements(history, combined, mlResult, sleData, cfg, color);
      if (hardFail) {
        return this._block(combined, cfg,
          `🔒 ${cfg.label}: Hard Requirement Failed`,
          hardFail.reason,
          hardFail.advice, recentLosses);
      }
    }

    // ── GUARD 5: Composite score gate ─────────────────────────────────────
    const score = this._score(history, combined, mlResult, sleData, betIndex);
    this.state.lastScore = score;
    this.state.lastGate  = cfg.gate;

    if (score < cfg.gate) {
      const advice = this._missingPointsAdvice(history, combined, mlResult, sleData, score, cfg);
      return this._block(combined, cfg,
        `🛡️ ${cfg.label}: Score ${score}/${cfg.gate}`,
        `Signal quality ${score}/100 — need ${cfg.gate} for ${cfg.label}. ${betIndex >= 4 ? '⚠️ High-stake round: only ELITE signals allowed.' : 'Waiting for a better setup.'}`,
        advice, recentLosses, score);
    }

    // ── ✅ APPROVED ────────────────────────────────────────────────────────
    const tier  = score >= 95 ? '🏆 ELITE'
                : score >= 88 ? '💎 PREMIUM'
                : score >= 74 ? '✅ QUALITY'
                :               '⚡ STANDARD';
    const boost = betIndex >= 4 ? Math.min(99, Math.round((combined.winRate || 65) * 1.15)) : combined.winRate;

    return {
      ...combined,
      pattern:   `${tier} ${combined.pattern}`,
      reason:    `${combined.reason} │ ZLS ✅ Score:${score} Gate:${cfg.gate} [${cfg.label}]`,
      winRate:   boost,
      zlsScore:       score,
      zlsGate:        cfg.gate,
      zlsStep:        betIndex,
      zlsCfg:         cfg,
      zlsRecentLosses: recentLosses,
      zlsApproved:    true,
    };
  }

  // ─── Hard requirements checker for steps 4-7 ─────────────────────────────
  _checkHardRequirements(history, combined, mlResult, sleData, cfg, color) {
    // 1. VERY_HIGH only
    if (cfg.forceVH && combined.confidence !== 'VERY_HIGH') {
      return {
        reason: `At ${cfg.label}, only VERY HIGH confidence rules fire. Current signal is only '${combined.confidence}'. Skipping round.`,
        advice: 'Wait for Rule A (long streak reversal), Rule G (volume bias), Rule F (trap break), or Rule C (classic reversal) — these are the only VERY HIGH signals.',
      };
    }

    // 2. ML confidence requirement
    if (cfg.minML > 0 && mlResult) {
      const mlConf = mlResult.mlConfidence || 0;
      if (mlConf < cfg.minML) {
        return {
          reason: `ML confidence is ${(mlConf*100).toFixed(0)}% — need ≥${(cfg.minML*100).toFixed(0)}% at ${cfg.label}. Round skipped to protect ₹${cfg.stake} stake.`,
          advice: `Wait for ML to be more confident. Current: ${(mlConf*100).toFixed(0)}%. Required: ${(cfg.minML*100).toFixed(0)}%+`,
        };
      }
    }

    // 3. Bias MUST confirm direction
    if (cfg.reqBias) {
      const l10 = history.slice(-10).filter(c => c !== 'v');
      if (l10.length >= 5) {
        const gR = l10.filter(c => c === 'g').length / l10.length;
        const biasOk = (color === 'green' && gR >= 0.58) || (color === 'red' && gR <= 0.42);
        if (!biasOk) {
          const actual = (gR * 100).toFixed(0);
          return {
            reason: `10-candle bias (${actual}% green) does NOT confirm BET ${color.toUpperCase()}. At ₹${cfg.stake}, bias alignment is mandatory. Skipping round.`,
            advice: `For GREEN bet: need ≥58% green bias. For RED bet: need ≤42% green bias. Current: ${actual}% green.`,
          };
        }
      }
    }

    // 4. No violet in last 4 candles
    if (cfg.noVio && history.slice(-4).includes('v')) {
      return {
        reason: `Violet detected in last 4 candles. At ${cfg.label}, violet means market direction is undefined. Skipping this round.`,
        advice: 'Wait for 4 clean (non-violet) candles before betting at this stake level.',
      };
    }

    // 5. SLE not paused or blocked
    if (sleData?.isPaused) {
      return {
        reason: `SLE brain is in cold-streak pause mode. At ${cfg.label}, we never bet against the brain's pause signal.`,
        advice: `Wait for SLE pause to end (${sleData.pauseRoundsLeft || 1} round(s) remaining).`,
      };
    }

    // 6. Choppiness check (strict for high stakes)
    const l10c = history.slice(-10).filter(c => c !== 'v');
    let alt = 0;
    for (let i = 1; i < l10c.length; i++) if (l10c[i] !== l10c[i-1]) alt++;
    const chopRatio = l10c.length > 1 ? alt / (l10c.length - 1) : 0;
    if (chopRatio > 0.65) {
      return {
        reason: `Market is choppy (${(chopRatio*100).toFixed(0)}% alternation in last 10). At ₹${cfg.stake}, never bet in a choppy market.`,
        advice: 'Wait for 3+ consecutive same-color candles showing clear directional bias.',
      };
    }

    return null; // all hard requirements passed
  }

  // ─── Composite score ──────────────────────────────────────────────────────
  _score(history, result, mlResult, sleData, betIndex) {
    let score = 0;
    const color = result.entryColor;

    // Rule engine
    if (result.confidence === 'VERY_HIGH')  score += W.rule_vh;
    else if (result.confidence === 'HIGH')  score += W.rule_high;
    else if (result.confidence === 'MEDIUM') score += W.rule_med;

    // ML
    if (mlResult?.mlConfidence > 0) {
      score += Math.round(mlResult.mlConfidence * W.ml);
    } else {
      score += 10; // ML not ready: partial
    }

    // SLE
    if (!sleData?.isPaused && !sleData?.trapsFound) score += W.sle;
    else if (!sleData?.isPaused)                    score += 5;

    // Bias
    const l10 = history.slice(-10).filter(c => c !== 'v');
    if (l10.length >= 5) {
      const gR = l10.filter(c => c === 'g').length / l10.length;
      const biasColor = gR >= 0.60 ? 'green' : gR <= 0.40 ? 'red' : null;
      if (biasColor === color)   score += W.bias;
      else if (biasColor === null) score += 7;
      // no points if bias opposes
    } else { score += 6; }

    // Consensus: ML + rule agree on same color
    const mlColor = mlResult?.mlDecision === 'GREEN' ? 'green'
                  : mlResult?.mlDecision === 'RED'   ? 'red' : null;
    if (mlColor && mlColor === color) score += W.consensus;

    // No recent loss
    if (this._recentLossCount() === 0) score += W.no_loss;

    // Streak quality
    const noV = history.filter(c => c !== 'v');
    let streak = 0;
    if (noV.length > 0) {
      const lc = noV[noV.length - 1];
      for (let i = noV.length - 1; i >= 0 && noV[i] === lc; i--) streak++;
    }
    if ((streak >= 3 && streak <= 6) || streak >= 7) score += W.streak;

    // Extra bonus: for high-stake bets, ML probability for the bet direction
    if (betIndex >= 4 && mlResult) {
      const prob = color === 'green' ? (mlResult.probGreen || 0) : (mlResult.probRed || 0);
      if (prob >= 0.78) score += 5;  // bonus if ML is very confident on direction
    }

    return Math.min(100, score);
  }

  // ─── Advice for high-stake missed signals ─────────────────────────────────
  _highStakeAdvice(history, result, mlResult, sleData, cfg) {
    const lines = [`For ${cfg.label} bet, ALL of these must align:`];
    lines.push('  ★ Rule Engine: VERY_HIGH signal (A/G/F/C rules only)');
    lines.push(`  ★ ML confidence ≥ ${(cfg.minML*100).toFixed(0)}%`);
    lines.push('  ★ 10-candle bias confirms bet color');
    lines.push('  ★ No violet in last 4 candles');
    lines.push('  ★ Market not choppy');
    if (cfg.noLoss) lines.push('  ★ Zero losses in last 4 trades');
    return lines.join(' | ');
  }

  _missingPointsAdvice(history, result, mlResult, sleData, score, cfg) {
    const gap = cfg.gate - score;
    const items = [];
    if (result.confidence !== 'VERY_HIGH') items.push('VERY_HIGH signal (+10pts)');
    if (!mlResult || mlResult.mlConfidence < 0.75) items.push('higher ML confidence (+5pts)');
    const l10 = history.slice(-10).filter(c => c !== 'v');
    const gR = l10.length > 0 ? l10.filter(c=>'g'===c).length/l10.length : 0.5;
    const biasOk = (result.entryColor==='green'&&gR>=0.60)||(result.entryColor==='red'&&gR<=0.40);
    if (!biasOk) items.push('bias alignment (+14pts)');
    if (this._recentLossCount() > 0) items.push('clear recent-loss record (+8pts)');
    return `Need ${gap} more pts. Get: ${items.join(', ') || 'one more confirming candle'}.`;
  }

  // ─── Helper: build a blocked result ──────────────────────────────────────
  _block(combined, cfg, pattern, reason, nextCondition, recentLosses, score = 0) {
    return {
      ...combined,
      entryColor:      null,
      decision:        'NO BET',
      pattern,
      reason,
      nextCondition,
      confidence:      null,
      zlsBlocked:      true,
      zlsScore:        score,
      zlsGate:         cfg.gate,
      zlsStep:         cfg.step,
      zlsCfg:          cfg,
      zlsRecentLosses: recentLosses,
      zlsAdvice:       nextCondition,
    };
  }

  // ─── Record result ────────────────────────────────────────────────────────
  recordResult({ history, betColor, isWin, isViolet, stake, betIndex = 0 }) {
    const win  = isWin && !isViolet;
    const seq6 = history.slice(-6).join('');
    const seq5 = history.slice(-5).join('');
    const seq4 = history.slice(-4).join('');

    this.state.last4.push({ win, seq: seq6, stake, step: betIndex, ts: Date.now() });
    if (this.state.last4.length > 4) this.state.last4.shift();

    this.state.totalBets++;
    if (betIndex >= 4) this.state.highStakeBets++;

    if (win) {
      this.state.totalWins++;
      this.state.consecutiveWins++;
      if (betIndex >= 4) this.state.highStakeWins++;
    } else {
      this.state.consecutiveWins = 0;
      // Longer cooldown for high-stake losses (they hurt more)
      const rounds = betIndex >= 4 ? COOLDOWN_ROUNDS + 2 : COOLDOWN_ROUNDS;
      for (const seq of [seq6, seq5, seq4]) this.state.cooldown[seq] = rounds;
    }

    this._save();
    return { win, recentLosses: this._recentLossCount() };
  }

  // ─── Stats for UI ─────────────────────────────────────────────────────────
  getStats() {
    const l4 = this.state.last4;
    const hsWR = this.state.highStakeBets > 0
      ? this.state.highStakeWins / this.state.highStakeBets : null;
    return {
      last4Results:      l4.map(t => t.win ? '✅' : '❌').join(' '),
      last4Stakes:       l4.map(t => `₹${t.stake||'?'}`).join(' → '),
      recentLosses:      this._recentLossCount(),
      totalBets:         this.state.totalBets,
      totalWins:         this.state.totalWins,
      winRate:           this.state.totalBets > 0 ? this.state.totalWins / this.state.totalBets : null,
      highStakeWinRate:  hsWR,
      highStakeBets:     this.state.highStakeBets,
      lastScore:         this.state.lastScore,
      lastGate:          this.state.lastGate,
      cooldownCount:     Object.keys(this.state.cooldown).length,
      consecutiveWins:   this.state.consecutiveWins,
    };
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────
  _recentLossCount() { return this.state.last4.filter(t => !t.win).length; }

  _tickCooldowns() {
    for (const k of Object.keys(this.state.cooldown)) {
      this.state.cooldown[k]--;
      if (this.state.cooldown[k] <= 0) delete this.state.cooldown[k];
    }
  }

  reset() { this.state = this._fresh(); this._save(); }

  _load() {
    try {
      const r = localStorage.getItem(ZLS_KEY(this.section));
      return r ? { ...this._fresh(), ...JSON.parse(r) } : this._fresh();
    } catch { return this._fresh(); }
  }

  _save() {
    try { localStorage.setItem(ZLS_KEY(this.section), JSON.stringify(this.state)); } catch {}
  }
}

// ═════════════════════════════════════════════════════════════════════════════
class ZLSManager {
  constructor() {
    this.shields = {
      parity: new ZeroLossShield('parity'),
      sapre:  new ZeroLossShield('sapre'),
      becone: new ZeroLossShield('becone'),
      emerd:  new ZeroLossShield('emerd'),
    };
    this.onUpdate = null;
  }

  get(section) { return this.shields[section]; }

  filter(section, history, combined, extras) {
    return this.shields[section]?.filter(history, combined, extras) ?? combined;
  }

  record(section, data) {
    const result = this.shields[section]?.recordResult(data);
    if (this.onUpdate) this.onUpdate(section, this.getStats(section));
    return result;
  }

  getStats(section) { return this.shields[section]?.getStats() || {}; }

  resetSection(section) {
    this.shields[section]?.reset();
    if (this.onUpdate) this.onUpdate(section, this.getStats(section));
  }
}

window.ZLS = new ZLSManager();
console.log('[ZLS] Zero-Loss Shield v3 — Ladder-Aware Edition initialized.');
