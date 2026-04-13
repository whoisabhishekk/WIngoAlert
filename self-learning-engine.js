// ╔══════════════════════════════════════════════════════════════════════════╗
// ║          WINGO SELF-LEARNING ENGINE  —  Brain v4                        ║
// ║  Learns from EVERY trade result. Gets smarter with each bet.            ║
// ║                                                                          ║
// ║  Components:                                                             ║
// ║   1. Pattern Memory     — n-gram sequence → win/loss DB                ║
// ║   2. Rule Tracker       — per-rule win rate (A/B/C/D/E/F/G)            ║
// ║   3. Dynamic Rule Miner — auto-discovers new rules from data            ║
// ║   4. Loss Guard         — blocks bets on known losing patterns          ║
// ║   5. Adaptive Config    — auto-adjusts thresholds per section           ║
// ║   6. Cold/Hot Detector  — pauses on losing streaks, boosts on wins     ║
// ║   7. Signal Scorer      — composite quality score for each signal       ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

// ─── Storage Keys ─────────────────────────────────────────────────────────────
const SLE_KEY   = s => `sle_v4_${s}`;      // self-learning state per section
const TRADE_KEY = s => `sle_trades_v4_${s}`; // full trade history log

// ─── Minimum samples before trusting a pattern ────────────────────────────────
const MIN_PATTERN_SAMPLES  = 7;   // need ≥7 seen before a pattern fires a new rule
const WIN_RATE_FIRE        = 0.70; // 70%+ → pattern becomes a positive rule
const LOSS_RATE_BLOCK      = 0.65; // 65%+ loss → pattern becomes a block
const RULE_DEGRADED_THRESH = 0.45; // rule win rate < 45% → suppress
const COLD_STREAK_LIMIT    = 3;    // 3 consecutive ML losses → pause 2 rounds
const HOT_STREAK_BONUS     = 3;    // 3 consecutive ML wins → +8% confidence boost

// ─── Sequence lengths to mine ─────────────────────────────────────────────────
const NGRAM_SIZES = [3, 4, 5, 6];

// ══════════════════════════════════════════════════════════════════════════════
// SelfLearningEngine
// ══════════════════════════════════════════════════════════════════════════════
class SelfLearningEngine {
  constructor(section) {
    this.section   = section;
    this.state     = this._loadState();
    this.tradeLog  = this._loadTradeLog();
    this._rebuildIndex();
  }

  // ── Fresh state schema ───────────────────────────────────────────────────
  _freshState() {
    return {
      // Per-rule stats: { wins, total, suppressed }
      ruleStats: { A:{wins:0,total:0}, B:{wins:0,total:0}, C:{wins:0,total:0},
                   D:{wins:0,total:0}, E:{wins:0,total:0}, F:{wins:0,total:0},
                   G:{wins:0,total:0} },

      // Pattern memory: { [seqKey]: { wins, losses, outcome: 'green'|'red'|'mixed' } }
      patternMemory: {},

      // Discovered positive rules: { [seqKey]: { bet:'green'|'red', wr, samples } }
      dynamicRules: {},

      // Known loss traps: [seqKey, ...] — patterns to block
      lossTraps: [],

      // Adaptive section config overrides
      adaptiveConfig: {},

      // Session stats
      consecutiveMLLosses: 0,
      consecutiveMLWins:   0,
      pauseRoundsLeft:     0,
      totalLearned:        0,

      // Last 20 results for rolling evaluation
      recentResults: [],      // true=win, false=loss

      // Created new rules count
      newRulesDiscovered: 0,
      rulesBlocked: 0,
    };
  }

  // ── Index for fast lookup ─────────────────────────────────────────────────
  _rebuildIndex() {
    this._positiveKeys = new Set(Object.keys(this.state.dynamicRules));
    this._trapKeys     = new Set(this.state.lossTraps);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // CORE PUBLIC METHODS
  // ══════════════════════════════════════════════════════════════════════════

  // ── Record a completed trade and learn from it ───────────────────────────
  recordTrade({ history, ruleFired, betColor, isWin, isViolet, stake }) {
    const outcome = isViolet ? 'violet' : isWin ? 'win' : 'loss';
    const win     = isWin && !isViolet;

    // 1. Update rule stats
    if (ruleFired && this.state.ruleStats[ruleFired]) {
      this.state.ruleStats[ruleFired].total++;
      if (win) this.state.ruleStats[ruleFired].wins++;
      this._checkRuleSuppression(ruleFired);
    }

    // 2. Mine all n-gram patterns from the history snapshot
    const prevHistory = history.slice(0, -1); // exclude outcome candle
    for (const n of NGRAM_SIZES) {
      if (prevHistory.length < n) continue;
      const seq    = prevHistory.slice(-n).join('');
      const pm     = this.state.patternMemory;
      if (!pm[seq]) pm[seq] = { wins: 0, losses: 0, bets: { green: 0, red: 0 } };
      pm[seq].wins   += win ? 1 : 0;
      pm[seq].losses += win ? 0 : 1;
      pm[seq].bets[betColor] = (pm[seq].bets[betColor] || 0) + 1;
    }

    // 3. Update consecutive streak counters
    this.state.recentResults.push(win);
    if (this.state.recentResults.length > 30) this.state.recentResults.shift();

    if (win) {
      this.state.consecutiveMLWins++;
      this.state.consecutiveMLLosses = 0;
    } else {
      this.state.consecutiveMLLosses++;
      this.state.consecutiveMLWins   = 0;
      // Cold streak → pause
      if (this.state.consecutiveMLLosses >= COLD_STREAK_LIMIT) {
        this.state.pauseRoundsLeft   = 2;
        this.state.consecutiveMLLosses = 0; // reset so it doesn't keep pausing
        console.log(`[SLE:${this.section}] Cold streak! Pausing 2 rounds.`);
      }
    }

    // Consume pause round
    if (this.state.pauseRoundsLeft > 0) {
      this.state.pauseRoundsLeft--;
    }

    // 4. Store trade in log
    this.tradeLog.push({ ts: Date.now(), seq: prevHistory.slice(-6).join(''), ruleFired, betColor, outcome, stake, win });
    if (this.tradeLog.length > 500) this.tradeLog.shift();

    this.state.totalLearned++;

    // 5. Mine new rules / traps every 10 trades
    if (this.state.totalLearned % 10 === 0) {
      this._mineNewRules();
      this._updateAdaptiveConfig();
    }

    // 6. Persist
    this._save();
    return { win, outcome };
  }

  // ── Get enhanced signal for current history state ─────────────────────────
  // Returns augmentation data to merge with rule engine output
  analyzeSignal(history, ruleDecision) {
    const { entryColor, decision, ruleFired } = ruleDecision;
    const isPaused = this.state.pauseRoundsLeft > 0;
    const signal   = { ...ruleDecision };       // clone
    let blocked    = false;
    let blockReason = '';
    let boostConf  = 0;
    let dynamicRuleFired = null;

    // ── 1. PAUSE guard (cold streak recovery) ──────────────────────────────
    if (isPaused) {
      const remaining = this.state.pauseRoundsLeft;
      return {
        ...signal,
        entryColor:  null,
        decision:    'NO BET',
        pattern:     '🧊 Cold Streak Pause',
        reason:      `3 consecutive losses detected. Pausing ${remaining} more round(s) to protect bankroll.`,
        slePaused:   true,
        sleData:     this._getSLEData(),
      };
    }

    // ── 2. Check loss TRAP patterns ────────────────────────────────────────
    for (const n of [6, 5, 4, 3]) {
      if (history.length < n) continue;
      const seq = history.slice(-n).join('');
      if (this._trapKeys.has(seq)) {
        blocked    = true;
        blockReason = `Known loss trap (${n}-seq: ${seq.toUpperCase()}) — blocked.`;
        break;
      }
    }

    if (blocked && entryColor) {
      this.state.rulesBlocked++;
      return {
        ...signal,
        entryColor:  null,
        decision:    'NO BET',
        pattern:     '🚫 Loss Trap Blocked',
        reason:      blockReason,
        sleBlocked:  true,
        sleData:     this._getSLEData(),
      };
    }

    // ── 3. Check for DYNAMIC positive rule (discovered patterns) ──────────
    for (const n of [6, 5, 4, 3]) {
      if (history.length < n) continue;
      const seq = history.slice(-n).join('');
      const dr  = this.state.dynamicRules[seq];
      if (dr && !entryColor) {
        // Rule engine says no bet, but a discovered pattern fires
        dynamicRuleFired = { seq, ...dr };
        break;
      }
    }

    if (dynamicRuleFired && !entryColor) {
      const { bet, wr, samples } = dynamicRuleFired;
      signal.entryColor = bet;
      signal.decision   = 'ENTRY ★★ [🧠 Auto-Rule]';
      signal.pattern    = `Auto-discovered pattern: ${dynamicRuleFired.seq.toUpperCase()} → ${bet.toUpperCase()}`;
      signal.reason     = `Self-learning engine found this ${dynamicRuleFired.seq.length}-sequence has ${(wr*100).toFixed(0)}% win rate over ${samples} samples. New rule auto-applied.`;
      signal.confidence = wr >= 0.78 ? 'VERY_HIGH' : 'HIGH';
      signal.winRate    = Math.round(wr * 100);
      signal.ruleFired  = 'AUTO';
    }

    // ── 4. Check rule suppression ──────────────────────────────────────────
    if (entryColor && ruleFired && this._isRuleSuppressed(ruleFired)) {
      this.state.rulesBlocked++;
      return {
        ...signal,
        entryColor:  null,
        decision:    'NO BET',
        pattern:     `⚠️ Rule ${ruleFired} Suppressed`,
        reason:      `Rule ${ruleFired} current win rate below ${RULE_DEGRADED_THRESH*100}% — auto-suppressed until it recovers.`,
        sleSuppressed: true,
        sleData:      this._getSLEData(),
      };
    }

    // ── 5. Boost confidence when hot streak ───────────────────────────────
    if (this.state.consecutiveMLWins >= HOT_STREAK_BONUS && signal.winRate) {
      boostConf       = 8;
      signal.winRate  = Math.min(99, signal.winRate + boostConf);
      signal.reason   = (signal.reason || '') + ` 🔥 Hot streak (+${boostConf}% boost)`;
    }

    // ── 6. Check pattern memory for confirmation / warning ─────────────────
    let patternBoost   = 0;
    let patternWarning = '';
    for (const n of [6, 5, 4, 3]) {
      if (history.length < n) continue;
      const seq = history.slice(-n).join('');
      const pm  = this.state.patternMemory[seq];
      if (!pm) continue;
      const total = pm.wins + pm.losses;
      if (total < 5) continue;
      const wr = pm.wins / total;

      if (entryColor === 'green' && pm.bets?.green && pm.bets.green >= 4) {
        const betWR = pm.wins / (pm.wins + pm.losses);
        if (betWR >= 0.65) { patternBoost = 6; break; }
        if (betWR <= 0.35) { patternWarning = `⚠️ Pattern memory: ${(betWR*100).toFixed(0)}% WR on this sequence.`; break; }
      }
      if (entryColor === 'red' && pm.bets?.red && pm.bets.red >= 4) {
        const betWR = pm.wins / (pm.wins + pm.losses);
        if (betWR >= 0.65) { patternBoost = 6; break; }
        if (betWR <= 0.35) { patternWarning = `⚠️ Pattern memory: ${(betWR*100).toFixed(0)}% WR on this sequence.`; break; }
      }
      break;
    }
    if (patternBoost && signal.winRate) signal.winRate = Math.min(99, signal.winRate + patternBoost);
    if (patternWarning) signal.reason = (signal.reason || '') + ' ' + patternWarning;

    signal.sleData = this._getSLEData();
    return signal;
  }

  // ── Adaptive config override for section ─────────────────────────────────
  getAdaptiveConfig(baseConfig) {
    const ac = this.state.adaptiveConfig;
    return { ...baseConfig, ...ac };
  }

  // ── Get summary data for UI ───────────────────────────────────────────────
  _getSLEData() {
    const s         = this.state;
    const recent20  = s.recentResults.slice(-20);
    const recent20W = recent20.filter(Boolean).length;
    return {
      totalLearned:      s.totalLearned,
      recentWinRate:     recent20.length > 0 ? (recent20W / recent20.length) : null,
      newRulesFound:     s.newRulesDiscovered,
      trapsFound:        s.lossTraps.length,
      rulesBlocked:      s.rulesBlocked,
      isPaused:          s.pauseRoundsLeft > 0,
      pauseRoundsLeft:   s.pauseRoundsLeft,
      hotStreak:         s.consecutiveMLWins,
      coldStreak:        s.consecutiveMLLosses,
      suppressedRules:   Object.entries(s.ruleStats)
                           .filter(([,v]) => v.suppressed).map(([k]) => k),
      ruleStats:         s.ruleStats,
      adaptiveConfig:    s.adaptiveConfig,
      patternCount:      Object.keys(s.patternMemory).length,
      dynamicRuleCount:  Object.keys(s.dynamicRules).length,
    };
  }

  getSLEData() { return this._getSLEData(); }

  // ══════════════════════════════════════════════════════════════════════════
  // PRIVATE — Rule Suppression
  // ══════════════════════════════════════════════════════════════════════════

  _isRuleSuppressed(ruleId) {
    const rs = this.state.ruleStats[ruleId];
    if (!rs || rs.total < 8) return false;
    return rs.suppressed === true;
  }

  _checkRuleSuppression(ruleId) {
    const rs = this.state.ruleStats[ruleId];
    if (!rs || rs.total < 8) return;
    const wr = rs.wins / rs.total;
    if (wr < RULE_DEGRADED_THRESH) {
      if (!rs.suppressed) {
        rs.suppressed = true;
        console.log(`[SLE:${this.section}] Rule ${ruleId} suppressed (WR: ${(wr*100).toFixed(0)}%)`);
      }
    } else if (rs.suppressed && wr >= 0.52) {
      // Recovered
      rs.suppressed = false;
      console.log(`[SLE:${this.section}] Rule ${ruleId} un-suppressed (WR: ${(wr*100).toFixed(0)}%)`);
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PRIVATE — Pattern Mining (Dynamic Rule Discovery)
  // ══════════════════════════════════════════════════════════════════════════

  _mineNewRules() {
    const pm      = this.state.patternMemory;
    let newFound  = 0;
    let trapFound = 0;

    for (const [seq, data] of Object.entries(pm)) {
      const total = data.wins + data.losses;
      if (total < MIN_PATTERN_SAMPLES) continue;

      const wr    = data.wins / total;

      // Determine dominant bet color
      const gBets = data.bets?.green || 0;
      const rBets = data.bets?.red   || 0;
      const domBet = gBets >= rBets ? 'green' : 'red';

      // ── New POSITIVE rule ──────────────────────────────────────────────
      if (wr >= WIN_RATE_FIRE && !this.state.dynamicRules[seq] && !this._positiveKeys.has(seq)) {
        this.state.dynamicRules[seq] = { bet: domBet, wr, samples: total };
        this._positiveKeys.add(seq);
        this.state.newRulesDiscovered++;
        newFound++;
        console.log(`[SLE:${this.section}] 🆕 New rule discovered: ${seq.toUpperCase()} → ${domBet} (WR: ${(wr*100).toFixed(0)}%, n=${total})`);
      }

      // ── LOSS TRAP ────────────────────────────────────────────────────────
      const lossRate = 1 - wr;
      if (lossRate >= LOSS_RATE_BLOCK && !this._trapKeys.has(seq)) {
        // Only trap if we actually bet into this sequence (not just observed)
        if (gBets + rBets >= MIN_PATTERN_SAMPLES) {
          this.state.lossTraps.push(seq);
          this._trapKeys.add(seq);
          trapFound++;
          console.log(`[SLE:${this.section}] 🚫 Loss trap added: ${seq.toUpperCase()} (loss rate: ${(lossRate*100).toFixed(0)}%, n=${total})`);
        }
      }

      // ── Update existing dynamic rule win rate ──────────────────────────
      if (this.state.dynamicRules[seq]) {
        this.state.dynamicRules[seq].wr      = wr;
        this.state.dynamicRules[seq].samples = total;
        // Remove if degraded
        if (wr < 0.50 && total >= 15) {
          delete this.state.dynamicRules[seq];
          this._positiveKeys.delete(seq);
          console.log(`[SLE:${this.section}] 🗑️ Removed degraded rule: ${seq.toUpperCase()}`);
        }
      }
    }

    // Keep loss traps list bounded (max 40 traps)
    if (this.state.lossTraps.length > 40) {
      const trimmed = this.state.lossTraps.slice(-40);
      this.state.lossTraps = trimmed;
      this._trapKeys = new Set(trimmed);
    }

    if (newFound > 0 || trapFound > 0) {
      console.log(`[SLE:${this.section}] Mining complete: +${newFound} rules, +${trapFound} traps`);
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PRIVATE — Adaptive Config
  // Adjusts section thresholds based on observed rule performance
  // ══════════════════════════════════════════════════════════════════════════

  _updateAdaptiveConfig() {
    const rs  = this.state.ruleStats;
    const ac  = this.state.adaptiveConfig;

    // Rule A: streak reversal — if losing, increase reversal threshold
    if (rs.A.total >= 10) {
      const wr = rs.A.wins / rs.A.total;
      if (wr < 0.55) {
        ac.streakReversalMin = Math.min(10, (ac.streakReversalMin || 7) + 1);
        console.log(`[SLE:${this.section}] streakReversalMin ↑ → ${ac.streakReversalMin}`);
      } else if (wr > 0.75 && (ac.streakReversalMin || 7) > 6) {
        ac.streakReversalMin = Math.max(6, (ac.streakReversalMin || 7) - 1);
        console.log(`[SLE:${this.section}] streakReversalMin ↓ → ${ac.streakReversalMin}`);
      }
    }

    // Rule G: volume bias — if losing, raise the bias % required
    if (rs.G.total >= 10) {
      const wr = rs.G.wins / rs.G.total;
      if (wr < 0.55) {
        ac.volumeBias = Math.min(0.82, (ac.volumeBias || 0.70) + 0.03);
        console.log(`[SLE:${this.section}] volumeBias ↑ → ${ac.volumeBias}`);
      } else if (wr > 0.72) {
        ac.volumeBias = Math.max(0.62, (ac.volumeBias || 0.70) - 0.02);
        console.log(`[SLE:${this.section}] volumeBias ↓ → ${ac.volumeBias}`);
      }
    }

    // Rule B: streak continuation — if losing, tighten range
    if (rs.B.total >= 10) {
      const wr = rs.B.wins / rs.B.total;
      if (wr < 0.52) {
        ac.streakContMin = Math.min(5, (ac.streakContMin || 3) + 1);
        ac.domBiasB      = Math.min(0.70, (ac.domBiasB || 0.60) + 0.03);
        console.log(`[SLE:${this.section}] Rule B tightened: contMin=${ac.streakContMin}, biasB=${ac.domBiasB}`);
      }
    }

    // Choppy detection: if chop is frequently occurring before losses, tighten it
    const recentLossPct = this.state.recentResults.slice(-10).filter(r => !r).length / 10;
    if (recentLossPct > 0.55 && this.state.totalLearned > 20) {
      ac.choppyAltRatio = Math.max(0.65, (ac.choppyAltRatio || 0.80) - 0.03);
      console.log(`[SLE:${this.section}] Choppy ratio relaxed → ${ac.choppyAltRatio} (recent loss rate: ${(recentLossPct*100).toFixed(0)}%)`);
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PRIVATE — Persistence
  // ══════════════════════════════════════════════════════════════════════════

  _loadState() {
    try {
      const raw = localStorage.getItem(SLE_KEY(this.section));
      return raw ? { ...this._freshState(), ...JSON.parse(raw) } : this._freshState();
    } catch { return this._freshState(); }
  }

  _loadTradeLog() {
    try {
      const raw = localStorage.getItem(TRADE_KEY(this.section));
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }

  _save() {
    try {
      localStorage.setItem(SLE_KEY(this.section), JSON.stringify(this.state));
      // Save trade log separately (can get large)
      localStorage.setItem(TRADE_KEY(this.section), JSON.stringify(this.tradeLog.slice(-300)));
    } catch (e) {
      console.warn(`[SLE] Save failed for ${this.section}:`, e.message);
    }
  }

  reset() {
    this.state    = this._freshState();
    this.tradeLog = [];
    this._rebuildIndex();
    this._save();
    console.log(`[SLE:${this.section}] Reset complete.`);
  }

  exportData() {
    return { state: this.state, tradeLog: this.tradeLog, section: this.section };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Global SLE Manager — one engine per section
// ══════════════════════════════════════════════════════════════════════════════
class SLEManager {
  constructor() {
    this.engines = {
      parity: new SelfLearningEngine('parity'),
      sapre:  new SelfLearningEngine('sapre'),
      becone: new SelfLearningEngine('becone'),
      emerd:  new SelfLearningEngine('emerd'),
    };
    this.onUpdate = null; // callback(section, sleData)
  }

  get(section) { return this.engines[section]; }

  // Called by main.js after every settled trade
  learn(section, { history, ruleFired, betColor, isWin, isViolet, stake }) {
    const eng = this.engines[section];
    if (!eng) return;
    const result = eng.recordTrade({ history, ruleFired, betColor, isWin, isViolet, stake });
    if (this.onUpdate) this.onUpdate(section, eng.getSLEData());
    return result;
  }

  // Called by decision engine to get enhanced signal
  enhance(section, history, ruleDecision) {
    const eng = this.engines[section];
    if (!eng) return ruleDecision;
    return eng.analyzeSignal(history, ruleDecision);
  }

  // Get adaptive config for a section
  getAdaptiveConfig(section, baseConfig) {
    const eng = this.engines[section];
    if (!eng) return baseConfig;
    return eng.getAdaptiveConfig(baseConfig);
  }

  // Reset a section's learning
  resetSection(section) {
    if (this.engines[section]) {
      this.engines[section].reset();
      if (this.onUpdate) this.onUpdate(section, this.engines[section].getSLEData());
    }
  }

  // Reset all sections
  resetAll() {
    for (const s of Object.keys(this.engines)) this.resetSection(s);
  }

  // Export all data (for debugging / download)
  exportAll() {
    return Object.fromEntries(
      Object.entries(this.engines).map(([k, v]) => [k, v.exportData()])
    );
  }

  // Global dashboard summary
  getSummary() {
    const out = {};
    for (const [s, eng] of Object.entries(this.engines)) {
      out[s] = eng.getSLEData();
    }
    return out;
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────
window.SLE = new SLEManager();
console.log('[SLE] Self-Learning Engine v4 initialized — 4 sections active.');
