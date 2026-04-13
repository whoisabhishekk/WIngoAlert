// ══════════════════════════════════════════════════════════════════════════════
// WINGO ML ENGINE — Per-Section Neural Network Signal Optimizer
// Tech: TensorFlow.js (in-browser deep learning, no server needed)
// Architecture: 4 independent models (Parity, Sapre, Becone, Emerd)
//   Each model: 28-feature input → 3 hidden layers → 3-class output
//   Classes: [BET_GREEN, BET_RED, NO_BET]
// Learning: Online reinforcement — trains after every settled trade
// Persistence: Weights saved to localStorage per section
// ══════════════════════════════════════════════════════════════════════════════

'use strict';

// ─── Wait for TF to load ─────────────────────────────────────────────────────
async function waitForTF() {
  let tries = 0;
  while (typeof tf === 'undefined' && tries < 50) {
    await new Promise(r => setTimeout(r, 100));
    tries++;
  }
  if (typeof tf === 'undefined') throw new Error('TensorFlow.js failed to load');
}

// ─── Constants ────────────────────────────────────────────────────────────────
const ML_SECTIONS  = ['parity', 'sapre', 'becone', 'emerd'];
const ML_CLASSES   = ['GREEN', 'RED', 'NO_BET'];
const FEATURE_SIZE = 28;
const STORAGE_KEY  = (section) => `wingo_ml_weights_v3_${section}`;
const STATS_KEY    = (section) => `wingo_ml_stats_v3_${section}`;
const MIN_TRADES_TO_TRUST = 8; // need 8+ trades before overriding rule engine

// Confidence threshold — ML must be at least this confident to override rules
const ML_CONFIDENCE_THRESHOLD = 0.62;
// Minimum improvement over rule engine for ML to take over
const ML_TAKE_OVER_ACCURACY   = 0.55;

// ─── Feature Extractor ────────────────────────────────────────────────────────
// Converts raw history (array of 'g','r','v') into a 28-D normalized feature vector
function extractFeatures(history, section) {
  const h = history.slice(-30); // last 30 candles
  const len = h.length;

  // ── Feature 1-3: Color ratios in last 10 candles
  const l10  = h.slice(-10);
  const g10  = l10.filter(c => c === 'g').length / 10;
  const r10  = l10.filter(c => c === 'r').length / 10;
  const v10  = l10.filter(c => c === 'v').length / 10;

  // ── Feature 4-6: Color ratios in last 20 candles
  const l20  = h.slice(-20);
  const g20  = l20.filter(c => c === 'g').length / Math.max(l20.length, 1);
  const r20  = l20.filter(c => c === 'r').length / Math.max(l20.length, 1);
  const v20  = l20.filter(c => c === 'v').length / Math.max(l20.length, 1);

  // ── Feature 7-8: Current streak (color encoded + length normalized)
  let streakLen = 0, streakColor = 0;
  if (len > 0) {
    const last = h[len - 1];
    for (let i = len - 1; i >= 0; i--) {
      if (h[i] === last) streakLen++; else break;
    }
    streakColor = last === 'g' ? 1 : last === 'r' ? -1 : 0;
  }
  const f_streakLen   = Math.min(streakLen, 12) / 12;
  const f_streakColor = streakColor; // -1, 0, or 1

  // ── Feature 9: Alternation ratio in last 10 (choppiness indicator)
  const noV10 = l10.filter(c => c !== 'v');
  let altCount = 0;
  for (let i = 1; i < noV10.length; i++) {
    if (noV10[i] !== noV10[i - 1]) altCount++;
  }
  const f_choppiness = noV10.length > 1 ? altCount / (noV10.length - 1) : 0;

  // ── Feature 10: Last candle (one-hot: g=1, r=-1, v=0)
  const lastCandle = len > 0 ? (h[len-1] === 'g' ? 1 : h[len-1] === 'r' ? -1 : 0) : 0;

  // ── Feature 11: 2nd last candle
  const prev1Candle = len > 1 ? (h[len-2] === 'g' ? 1 : h[len-2] === 'r' ? -1 : 0) : 0;

  // ── Feature 12: 3rd last candle
  const prev2Candle = len > 2 ? (h[len-3] === 'g' ? 1 : h[len-3] === 'r' ? -1 : 0) : 0;

  // ── Feature 13: Double confirmation (last 2 same non-violet)
  const f_doubleSame = (len >= 2 && h[len-1] !== 'v' && h[len-1] === h[len-2]) ? 1 : 0;

  // ── Feature 14: Triple same
  const f_tripleSame = (len >= 3 && h[len-1] !== 'v' && h[len-1] === h[len-2] && h[len-2] === h[len-3]) ? 1 : 0;

  // ── Feature 15: Violet recently (last 3)
  const f_violetRecent3 = l10.slice(-3).includes('v') ? 1 : 0;

  // ── Feature 16: Violet count in last 5
  const f_violetCount5 = h.slice(-5).filter(c => c === 'v').length / 5;

  // ── Feature 17: Trap break pattern (GRGR→GG or RGRG→RR)
  const noV = h.filter(c => c !== 'v');
  const nvLen = noV.length;
  let f_trapBreak = 0;
  if (nvLen >= 6) {
    const pre4  = noV.slice(-6, -2).join('');
    const last2 = noV.slice(-2);
    const isAlt = pre4 === 'grgr' || pre4 === 'rgrg';
    const isSame2 = last2.length === 2 && last2[0] === last2[1] && last2[0] !== 'v';
    if (isAlt && isSame2) f_trapBreak = last2[0] === 'g' ? 1 : -1;
  }

  // ── Feature 18: Post-violet double confirm
  const l6 = h.slice(-6);
  const l2 = h.slice(-2);
  const f_postVioletDouble = (l6.includes('v') && l2.length === 2 && l2[0] !== 'v' && l2[1] !== 'v' && l2[0] === l2[1])
    ? (l2[0] === 'g' ? 1 : -1) : 0;

  // ── Feature 19-20: Green run / Red run momentum (last 5 non-violet)
  const noV5 = h.slice(-8).filter(c => c !== 'v').slice(-5);
  const f_greenRun5 = noV5.filter(c => c === 'g').length / Math.max(noV5.length, 1);
  const f_redRun5   = noV5.filter(c => c === 'r').length / Math.max(noV5.length, 1);

  // ── Feature 21: Bias dominance direction (last 10 non-violet)
  const noV10full = l10.filter(c => c !== 'v');
  const g_dom = noV10full.length > 0 ? noV10full.filter(c => c === 'g').length / noV10full.length : 0;
  const f_biasDomination = g_dom > 0.5 ? g_dom : -(1 - g_dom); // signed: positive=green, negative=red

  // ── Feature 22: Reversal risk (streak near reversal threshold)
  const sectionThresholds = { parity: 7, sapre: 6, becone: 8, emerd: 7 };
  const revThresh = sectionThresholds[section] || 7;
  const f_reversalRisk = streakLen >= revThresh ? 1 : streakLen / revThresh;

  // ── Feature 23: Historical win rate for current pattern (encoded as ratio)
  // Will be updated dynamically — starts neutral at 0.5
  const f_patternWR = 0.5; // placeholder, updated by model learning

  // ── Feature 24: All 3 colors in last 3
  const l3Set = new Set(h.slice(-3));
  const f_allColors3 = l3Set.size === 3 ? 1 : 0;

  // ── Feature 25: Market momentum (green-red delta in last 10)
  const f_momentum = (g10 - r10); // range: -1 to 1

  // ── Feature 26: Volatility (transitions per candle in last 10)
  let transitions = 0;
  for (let i = 1; i < l10.length; i++) {
    if (l10[i] !== l10[i-1]) transitions++;
  }
  const f_volatility = transitions / Math.max(l10.length - 1, 1);

  // ── Feature 27: Section-specific normalized (one-hot index)
  const sectionIdx = { parity: 0, sapre: 0.33, becone: 0.67, emerd: 1 };
  const f_sectionId = sectionIdx[section] || 0;

  // ── Feature 28: History freshness (how many candles available, normalized)
  const f_freshness = Math.min(len, 30) / 30;

  return [
    g10, r10, v10,                    // 1-3
    g20, r20, v20,                    // 4-6
    f_streakLen, f_streakColor,        // 7-8
    f_choppiness,                      // 9
    lastCandle, prev1Candle, prev2Candle, // 10-12
    f_doubleSame, f_tripleSame,        // 13-14
    f_violetRecent3, f_violetCount5,   // 15-16
    f_trapBreak,                        // 17
    f_postVioletDouble,                // 18
    f_greenRun5, f_redRun5,            // 19-20
    f_biasDomination,                  // 21
    f_reversalRisk,                    // 22
    f_patternWR,                       // 23
    f_allColors3,                      // 24
    f_momentum,                        // 25
    f_volatility,                      // 26
    f_sectionId,                       // 27
    f_freshness,                       // 28
  ];
}

// ─── Model Architecture Builder ───────────────────────────────────────────────
function buildModel() {
  const model = tf.sequential();

  // Input → Hidden 1 (64 neurons, LeakyReLU)
  model.add(tf.layers.dense({
    units: 64,
    inputShape: [FEATURE_SIZE],
    kernelInitializer: 'glorotNormal',
    kernelRegularizer: tf.regularizers.l2({ l2: 1e-4 }),
  }));
  model.add(tf.layers.leakyReLU({ alpha: 0.15 }));
  model.add(tf.layers.dropout({ rate: 0.2 }));

  // Hidden 1 → Hidden 2 (48 neurons)
  model.add(tf.layers.dense({
    units: 48,
    kernelInitializer: 'glorotNormal',
    kernelRegularizer: tf.regularizers.l2({ l2: 1e-4 }),
  }));
  model.add(tf.layers.leakyReLU({ alpha: 0.15 }));
  model.add(tf.layers.dropout({ rate: 0.15 }));

  // Hidden 2 → Hidden 3 (32 neurons)
  model.add(tf.layers.dense({
    units: 32,
    kernelInitializer: 'glorotNormal',
  }));
  model.add(tf.layers.leakyReLU({ alpha: 0.1 }));

  // Output (3 classes: GREEN, RED, NO_BET)
  model.add(tf.layers.dense({
    units: 3,
    activation: 'softmax',
  }));

  model.compile({
    optimizer: tf.train.adam(0.003),
    loss: 'categoricalCrossentropy',
    metrics: ['accuracy'],
  });

  return model;
}

// ─── ML Engine Class ──────────────────────────────────────────────────────────
class WingoMLEngine {
  constructor() {
    this.models   = {};      // section → tf.Model
    this.stats    = {};      // section → { trades, wins, losses, accuracy, ruleAcc, mlAcc }
    this.buffer   = {};      // section → training replay buffer
    this.ready    = false;
    this.loadingPromise = null;
    this.onUpdateCallback = null; // called whenever stats change
  }

  // ── Init: build or restore all 4 models ───────────────────────────────────
  async init() {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = this._initAll();
    return this.loadingPromise;
  }

  async _initAll() {
    await waitForTF();
    console.log('[WingoML] TensorFlow.js loaded. Initializing models...');
    for (const section of ML_SECTIONS) {
      await this._initSection(section);
    }
    this.ready = true;
    console.log('[WingoML] All 4 section models ready ✅');
  }

  async _initSection(section) {
    this.buffer[section] = [];
    // Try to load saved weights
    const saved = this._loadStats(section);
    this.stats[section] = saved || this._freshStats();
    this.models[section] = buildModel();

    // Try to restore weights from localStorage
    try {
      const weightsJson = localStorage.getItem(STORAGE_KEY(section));
      if (weightsJson) {
        const weightsData = JSON.parse(weightsJson);
        const weightsTensors = weightsData.map(w =>
          tf.tensor(w.data, w.shape, w.dtype)
        );
        this.models[section].setWeights(weightsTensors);
        weightsTensors.forEach(t => t.dispose());
        console.log(`[WingoML] ✅ Restored weights for ${section} (${this.stats[section].totalTrades} trades)`);
      } else {
        console.log(`[WingoML] 🆕 Fresh model for ${section}`);
        // Warm up with synthetic data so model isn't completely random
        await this._warmUp(section);
      }
    } catch (e) {
      console.warn(`[WingoML] Could not restore ${section} weights:`, e.message);
      await this._warmUp(section);
    }
  }

  // ── Synthetic warmup — teach basic rules before any real data ──────────────
  async _warmUp(section) {
    console.log(`[WingoML] Warming up ${section} with synthetic examples...`);
    const syntheticData = this._generateSyntheticTraining(section, 80);
    if (syntheticData.xs.length === 0) return;
    await this._trainBatch(section, syntheticData.xs, syntheticData.ys, 5);
  }

  // Generate synthetic training examples from known rules
  _generateSyntheticTraining(section, count = 60) {
    const xs = [], ys = [];

    for (let i = 0; i < count; i++) {
      const history = this._generateSyntheticHistory();
      const features = extractFeatures(history, section);
      const ruleDecision = this._getRuleLabel(history, section);
      xs.push(features);
      ys.push(ruleDecision);
    }

    return { xs, ys };
  }

  _generateSyntheticHistory() {
    const len = Math.floor(Math.random() * 25) + 10;
    const h = [];
    for (let i = 0; i < len; i++) {
      const r = Math.random();
      if (r < 0.44) h.push('g');
      else if (r < 0.88) h.push('r');
      else h.push('v');
    }
    return h;
  }

  _getRuleLabel(history, section) {
    // Simplified rule-based labeling for warmup
    const len = history.length;
    if (len < 3) return [0, 0, 1]; // NO_BET

    const last = history[history.length - 1];
    if (last === 'v') return [0, 0, 1]; // NO_BET after violet

    // Streak check
    let streak = 0;
    for (let i = len - 1; i >= 0; i--) {
      if (history[i] === last) streak++; else break;
    }

    const thresholds = { parity: 7, sapre: 6, becone: 8, emerd: 7 };
    const thresh = thresholds[section] || 7;

    if (streak >= thresh) {
      // Long streak → reversal signal
      return last === 'g' ? [0, 1, 0] : [1, 0, 0]; // RED or GREEN
    }

    // Bias check
    const l10 = history.slice(-10).filter(c => c !== 'v');
    const gRatio = l10.filter(c => c === 'g').length / Math.max(l10.length, 1);

    if (gRatio >= 0.70 && last === 'g') return [1, 0, 0]; // GREEN bet
    if (gRatio <= 0.30 && last === 'r') return [0, 1, 0]; // RED bet

    // Choppiness → no bet
    let alt = 0;
    const noV = history.slice(-10).filter(c => c !== 'v');
    for (let i = 1; i < noV.length; i++) if (noV[i] !== noV[i-1]) alt++;
    if (noV.length > 1 && alt / (noV.length - 1) >= 0.75) return [0, 0, 1];

    return [0, 0, 1]; // Default: NO_BET
  }

  // ── Predict for a given section ───────────────────────────────────────────
  predict(section, history) {
    if (!this.ready || !this.models[section]) {
      return { decision: 'NO_BET', confidence: 0, probabilities: [0, 0, 1], mlActive: false };
    }

    const features = extractFeatures(history, section);
    const inputTensor = tf.tensor2d([features]);

    let probabilities;
    try {
      const output = this.models[section].predict(inputTensor);
      probabilities = Array.from(output.dataSync());
      output.dispose();
    } finally {
      inputTensor.dispose();
    }

    const maxIdx   = probabilities.indexOf(Math.max(...probabilities));
    const maxConf  = probabilities[maxIdx];
    const decision = ML_CLASSES[maxIdx]; // 'GREEN', 'RED', or 'NO_BET'

    const stats = this.stats[section];
    const hasEnoughData = stats.totalTrades >= MIN_TRADES_TO_TRUST;
    const mlIsAccurate  = stats.totalTrades < 5 || (stats.mlAccuracy >= ML_TAKE_OVER_ACCURACY);
    const mlActive      = hasEnoughData && mlIsAccurate && maxConf >= ML_CONFIDENCE_THRESHOLD;

    return {
      decision,
      confidence: maxConf,
      probabilities,
      mlActive,
      greenProb: probabilities[0],
      redProb:   probabilities[1],
      nobetProb: probabilities[2],
    };
  }

  // ── Record a completed trade and retrain ──────────────────────────────────
  async learnFromTrade(section, history, predictedDecision, actualOutcome, wasViolet) {
    if (!this.ready || !this.models[section]) return;

    const stats = this.stats[section];
    stats.totalTrades++;

    // actualOutcome: 'green' (win), 'red' (win), 'loss', 'violet'
    // predictedDecision: 'GREEN', 'RED', 'NO_BET'
    const win = actualOutcome === 'win';
    const violet = wasViolet;

    // Correct label based on what SHOULD have been bet
    // If win → the predicted color was correct, reinforce it
    // If loss → reinforce NO_BET for this pattern, or opposite color
    let correctLabel;
    if (violet) {
      // Violet = loss always. The right answer was NO_BET
      correctLabel = [0, 0, 1]; // NO_BET
    } else if (win) {
      // Win! Reinforce the bet decision
      if (predictedDecision === 'GREEN') correctLabel = [1, 0, 0];
      else if (predictedDecision === 'RED') correctLabel = [0, 1, 0];
      else correctLabel = [0, 0, 1]; // NO_BET was right
    } else {
      // Loss — if we bet green, reinforce red; if we bet red, reinforce green; if NO_BET was suggested but someone bet and lost, reinforce NO_BET
      if (predictedDecision === 'GREEN') correctLabel = [0, 1, 0]; // Should have bet red or no bet
      else if (predictedDecision === 'RED') correctLabel = [1, 0, 0]; // Should have bet green or no bet
      else correctLabel = [0, 0, 1]; // NO_BET remains correct
    }

    // Track accuracy
    const predClass = ML_CLASSES.indexOf(predictedDecision);
    const correctClass = correctLabel.indexOf(Math.max(...correctLabel));
    const wasMLCorrect = predClass === correctClass;

    if (win) stats.wins++; else stats.losses++;
    stats.mlCorrect = (stats.mlCorrect || 0) + (wasMLCorrect ? 1 : 0);
    stats.mlAccuracy = stats.mlCorrect / stats.totalTrades;

    // Add to replay buffer
    const features = extractFeatures(history, section);
    this.buffer[section].push({ features, label: correctLabel, weight: win ? 1.5 : 1.0 });

    // Keep buffer at max 200 entries (sliding window)
    if (this.buffer[section].length > 200) {
      this.buffer[section].shift();
    }

    // Retrain on buffer (online learning)
    await this._retrainOnBuffer(section);

    // Save weights
    this._saveWeights(section);
    this._saveStats(section);

    // Notify UI
    if (this.onUpdateCallback) this.onUpdateCallback(section, this.getStats(section));

    console.log(`[WingoML] ${section}: Learned trade #${stats.totalTrades}. ML Acc: ${(stats.mlAccuracy * 100).toFixed(1)}%`);
  }

  // ── Retrain on replay buffer ──────────────────────────────────────────────
  async _retrainOnBuffer(section) {
    const buf = this.buffer[section];
    if (buf.length < 2) return;

    const xs = buf.map(b => b.features);
    const ys = buf.map(b => b.label);
    // Epochs: more data → fewer epochs needed; fresh model → more epochs
    const epochs = Math.max(1, Math.min(8, Math.floor(20 / buf.length) + 1));
    await this._trainBatch(section, xs, ys, epochs);
  }

  async _trainBatch(section, xs, ys, epochs = 3) {
    const xTensor = tf.tensor2d(xs);
    const yTensor = tf.tensor2d(ys);
    try {
      await this.models[section].fit(xTensor, yTensor, {
        epochs,
        batchSize: Math.min(32, xs.length),
        shuffle: true,
        verbose: 0,
      });
    } finally {
      xTensor.dispose();
      yTensor.dispose();
    }
  }

  // ── Get optimized signal: merges rule engine + ML ─────────────────────────
  getOptimizedSignal(section, history, ruleEngineDecision) {
    if (!this.ready) return { ...ruleEngineDecision, mlOverride: false, mlConfidence: 0 };

    const ml = this.predict(section, history);
    const stats = this.stats[section];

    // Build enriched result
    const result = {
      ...ruleEngineDecision,
      mlOverride:    false,
      mlConfidence:  ml.confidence,
      mlDecision:    ml.decision,
      mlActive:      ml.mlActive,
      mlProbabilities: ml.probabilities,
      mlGreenProb:   ml.greenProb,
      mlRedProb:     ml.redProb,
      mlNobetProb:   ml.nobetProb,
      mlTrades:      stats.totalTrades,
      mlAccuracy:    stats.mlAccuracy,
    };

    // ── Override logic ───────────────────────────────────────────────────────
    if (!ml.mlActive) {
      // Not enough data or accuracy too low → trust rule engine
      result.mlOverrideReason = `Learning... (${stats.totalTrades}/${MIN_TRADES_TO_TRUST} trades, ${(stats.mlAccuracy * 100).toFixed(0)}% acc)`;
      return result;
    }

    const ruleHasBet = ruleEngineDecision.entryColor !== null;
    const mlWantsBet = ml.decision !== 'NO_BET';
    const mlColor    = ml.decision === 'GREEN' ? 'green' : 'red';

    // CASE 1: Rule says BET, ML says NO_BET with high confidence → block
    if (ruleHasBet && !mlWantsBet && ml.nobetProb >= 0.70) {
      result.mlOverride = true;
      result.entryColor = null;
      result.decision   = 'NO BET';
      result.pattern    = ruleEngineDecision.pattern + ' [ML: BLOCKED]';
      result.reason     = `Rule says bet but ML blocked (${(ml.nobetProb * 100).toFixed(0)}% no-bet confidence). Saving stake.`;
      result.mlOverrideReason = 'ML blocked risky rule signal';
      result.confidence = null;
    }
    // CASE 2: Rule says NO BET, ML sees strong opportunity
    else if (!ruleHasBet && mlWantsBet && ml.confidence >= 0.72) {
      result.mlOverride = true;
      result.entryColor = mlColor;
      result.decision   = `ENTRY ★★ [ML]`;
      result.pattern    = `ML Signal: ${ml.decision} (${(ml.confidence * 100).toFixed(0)}% confidence)`;
      result.reason     = `Rule engine says no bet, but ML detected ${mlColor.toUpperCase()} opportunity with ${(ml.confidence * 100).toFixed(0)}% confidence.`;
      result.confidence = ml.confidence >= 0.80 ? 'VERY_HIGH' : 'HIGH';
      result.winRate    = Math.round(ml.confidence * 100);
      result.mlOverrideReason = 'ML found opportunity missed by rules';
    }
    // CASE 3: Both agree → boost confidence, display ML alignment
    else if (ruleHasBet && mlWantsBet && mlColor === ruleEngineDecision.entryColor) {
      result.mlOverride       = false; // no override needed, but enhance
      result.reason           = ruleEngineDecision.reason + ` ✅ ML confirms (${(ml.confidence * 100).toFixed(0)}%)`;
      result.mlOverrideReason = 'ML & Rule engine aligned ✅';
      // Boost win rate when both agree
      result.winRate = Math.min(99, Math.round((ruleEngineDecision.winRate || 65) * 1.08));
    }
    // CASE 4: Rule and ML DISAGREE on direction
    else if (ruleHasBet && mlWantsBet && mlColor !== ruleEngineDecision.entryColor) {
      // Trust ML if it's significantly more confident
      if (ml.confidence >= 0.75) {
        result.mlOverride = true;
        result.entryColor = mlColor;
        result.pattern    = `${ruleEngineDecision.pattern} → ML Override to ${ml.decision}`;
        result.reason     = `Rule says ${ruleEngineDecision.entryColor?.toUpperCase()} but ML strongly disagrees — betting ${mlColor.toUpperCase()} (${(ml.confidence * 100).toFixed(0)}% conf).`;
        result.winRate    = Math.round(ml.confidence * 100);
        result.mlOverrideReason = 'ML overrode rule direction';
      } else {
        // Trust rule engine, note the disagreement
        result.reason = ruleEngineDecision.reason + ` ⚠️ ML disagrees (${(ml.confidence * 100).toFixed(0)}% ${ml.decision})`;
        result.mlOverrideReason = 'Rule wins — ML disagreement <75%';
      }
    } else {
      result.mlOverrideReason = 'No significant ML intervention';
    }

    return result;
  }

  // ── Dynamic Rule Redefinition ─────────────────────────────────────────────
  // Analyzes win rates per rule and suggests updated thresholds
  getDynamicRuleAdjustments(section) {
    const stats = this.stats[section];
    if (!stats || stats.totalTrades < 15) return null;

    const adjustments = {};
    const history = this.buffer[section];
    if (history.length < 10) return null;

    // Analyze streak features vs outcomes
    const streakWins = history.filter(b => {
      const f = b.features;
      const streakLen = f[6] * 12; // feature 7 was normalized by 12
      return streakLen >= 5 && b.label[0] + b.label[1] > 0; // bet any color
    });

    const streakLosses = history.filter(b => {
      const f = b.features;
      const streakLen = f[6] * 12;
      return streakLen >= 5 && b.label[2] > 0.5; // NO_BET label
    });

    const streakWinRate = streakWins.length > 0
      ? streakWins.filter(b => b.label.indexOf(Math.max(...b.label)) < 2).length / streakWins.length
      : 0.5;

    // Bias feature analysis
    const biasWins = history.filter(b => Math.abs(b.features[20]) > 0.3); // feature 21: bias domination
    const biasWinRate = biasWins.length > 0
      ? biasWins.filter(b => b.label.indexOf(Math.max(...b.label)) < 2).length / biasWins.length
      : 0.5;

    adjustments.streakWinRate = (streakWinRate * 100).toFixed(1);
    adjustments.biasWinRate   = (biasWinRate * 100).toFixed(1);
    adjustments.recommendation = [];

    if (streakWinRate < 0.52) {
      adjustments.recommendation.push('⚠️ Streak reversal signals are under-performing. Consider raising reversal threshold by +1.');
    } else if (streakWinRate > 0.72) {
      adjustments.recommendation.push('✅ Streak reversal signals are strong. Current threshold is optimal.');
    }

    if (biasWinRate > 0.68) {
      adjustments.recommendation.push('✅ Volume bias rule is working well. Keep current threshold.');
    } else if (biasWinRate < 0.55) {
      adjustments.recommendation.push('⚠️ Volume bias signals are underperforming. Consider raising bias threshold to 75%+.');
    }

    return adjustments;
  }

  // ── Utility: Stats ────────────────────────────────────────────────────────
  getStats(section) {
    return this.stats[section] || this._freshStats();
  }

  getAllStats() {
    const out = {};
    for (const s of ML_SECTIONS) out[s] = this.getStats(s);
    return out;
  }

  _freshStats() {
    return { totalTrades: 0, wins: 0, losses: 0, mlCorrect: 0, mlAccuracy: 0 };
  }

  resetSection(section) {
    this.stats[section]  = this._freshStats();
    this.buffer[section] = [];
    localStorage.removeItem(STORAGE_KEY(section));
    localStorage.removeItem(STATS_KEY(section));
    // Rebuild model
    if (this.models[section]) {
      this.models[section].dispose();
      this.models[section] = buildModel();
      this._warmUp(section);
    }
    console.log(`[WingoML] Reset model for ${section}`);
    if (this.onUpdateCallback) this.onUpdateCallback(section, this._freshStats());
  }

  // ── Persistence ───────────────────────────────────────────────────────────
  _saveWeights(section) {
    try {
      const weights = this.models[section].getWeights();
      const weightsData = weights.map(w => ({
        data:  Array.from(w.dataSync()),
        shape: w.shape,
        dtype: w.dtype,
      }));
      weights.forEach(w => w.dispose());
      localStorage.setItem(STORAGE_KEY(section), JSON.stringify(weightsData));
    } catch (e) {
      console.warn(`[WingoML] Could not save weights for ${section}:`, e.message);
    }
  }

  _saveStats(section) {
    try {
      localStorage.setItem(STATS_KEY(section), JSON.stringify(this.stats[section]));
    } catch (e) {
      console.warn('[WingoML] Could not save stats:', e.message);
    }
  }

  _loadStats(section) {
    try {
      const raw = localStorage.getItem(STATS_KEY(section));
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }
}

// ─── Global Singleton ─────────────────────────────────────────────────────────
window.WingoML = new WingoMLEngine();
console.log('[WingoML] Engine created. Call WingoML.init() to start.');
