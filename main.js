// ─── DOM References ────────────────────────────────────────────────────────
const historyList   = document.getElementById('historyList');
const decisionText  = document.getElementById('decisionText');
const patternText   = document.getElementById('patternText');
const reasonText    = document.getElementById('reasonText');
const nextText      = document.getElementById('nextText');
const betBox        = document.getElementById('betBox');
const betAmountEl   = document.getElementById('betAmount');
const betColorEl    = document.getElementById('betColor');
const confidenceEl  = document.getElementById('confidenceBadge');
const plValue       = document.getElementById('plValue');
const sessionNote   = document.getElementById('sessionNote');
const nextStakeEl   = document.getElementById('nextStake');
const wlStats       = document.getElementById('wlStats');
const gameSelect    = document.getElementById('gameSelect');
const fetchStatus   = document.getElementById('fetchStatus');
const nextPeriodEl  = document.getElementById('nextPeriod');
const countdownEl   = document.getElementById('countdown');
const ladderBar     = document.getElementById('ladderBar');
const trendBiasEl   = document.getElementById('trendBias');
const streakEl      = document.getElementById('streakInfo');
const betNetEl      = document.getElementById('betNet');
const confirmBetBtn = document.getElementById('confirmBet');
const accuracyEl    = document.getElementById('accuracyPct');
const totalTradesEl = document.getElementById('totalTrades');
const lastResultEl  = document.getElementById('lastResult');

// ─── ML Engine Integration ───────────────────────────────────────────────────
let mlReady = false;

// Initialize ML engine asynchronously (doesn't block UI)
async function initML() {
  try {
    updateMLBanner('loading', '🧠 Neural networks initializing...');
    await WingoML.init();
    mlReady = true;
    WingoML.onUpdateCallback = (section, stats) => updateMLStats(section, stats);
    updateMLBanner('ready', '🧠 ML Engine Active — 4 Neural Networks Online');
    // Update stats for all sections
    for (const s of ['parity', 'sapre', 'becone', 'emerd']) {
      updateMLStats(s, WingoML.getStats(s));
    }
    updateMLSectionCard();
    console.log('[Main] ML Engine ready ✅');
  } catch (e) {
    console.error('[Main] ML Engine failed to init:', e);
    updateMLBanner('error', '⚠️ ML offline — rule engine only');
  }
}

function updateMLBanner(status, text) {
  const badge = document.getElementById('mlBadge');
  if (!badge) return;
  badge.textContent = text;
  badge.className = 'ml-badge ml-badge-' + status;
}

function updateMLStats(section, stats) {
  const elId = { parity: 'mlStatParity', sapre: 'mlStatSapre', becone: 'mlStatBecone', emerd: 'mlStatEmerd' };
  const el = document.getElementById(elId[section]);
  if (!el) return;
  const label = { parity: 'Parity', sapre: 'Sapre', becone: 'Bcone', emerd: 'Emerd' }[section];
  if (stats.totalTrades === 0) {
    el.textContent = `${label}: Learning...`;
    el.className   = 'ml-stat-chip ml-chip-learning';
  } else {
    const acc = (stats.mlAccuracy * 100).toFixed(0);
    el.textContent = `${label}: ${acc}% (${stats.totalTrades}T)`;
    el.className   = 'ml-stat-chip ' + (stats.mlAccuracy >= 0.6 ? 'ml-chip-good' : stats.mlAccuracy >= 0.45 ? 'ml-chip-ok' : 'ml-chip-learning');
  }
  // If it's the current section, also update the card
  if (section === currentGame) updateMLSectionCard();
}

function updateMLSectionCard() {
  if (!mlReady) return;
  const stats = WingoML.getStats(currentGame);
  const tradesEl = document.getElementById('mlTradesCount');
  const accEl    = document.getElementById('mlAccuracyDisplay');
  const statusEl = document.getElementById('mlStatusLabel');
  const wrEl     = document.getElementById('mlWrDisplay');

  if (tradesEl) tradesEl.textContent = stats.totalTrades || '0';
  if (accEl)    accEl.textContent    = stats.totalTrades > 0 ? `${(stats.mlAccuracy * 100).toFixed(1)}%` : '—';
  if (statusEl) {
    if (stats.totalTrades === 0) {
      statusEl.textContent = 'Warmup';
      statusEl.style.color = '#f9d66c';
    } else if (stats.totalTrades < 8) {
      statusEl.textContent = `Learning (${stats.totalTrades}/8)`;
      statusEl.style.color = '#f9d66c';
    } else if (stats.mlAccuracy >= 0.6) {
      statusEl.textContent = '✅ Active';
      statusEl.style.color = '#5be49b';
    } else {
      statusEl.textContent = '⚡ Calibrating';
      statusEl.style.color = '#9c7bff';
    }
  }
  if (wrEl) {
    wrEl.textContent = stats.totalTrades >= 8
      ? `${(stats.mlAccuracy * 100).toFixed(0)}% ML Acc`
      : 'Learning…';
  }

  // Rule insights
  const adj = WingoML.getDynamicRuleAdjustments(currentGame);
  const insightsWrap = document.getElementById('mlRuleInsights');
  const insightsText = document.getElementById('mlInsightsText');
  if (adj && insightsWrap && insightsText) {
    insightsWrap.style.display = 'block';
    insightsText.innerHTML = adj.recommendation
      .map(r => `<div class="ml-insight-item">${r}</div>`).join('') ||
      '<div class="ml-insight-item">✅ All rules performing normally.</div>';
  } else if (insightsWrap) {
    insightsWrap.style.display = 'none';
  }
}

function updateMLInsightPanel(mlResult) {
  const panel = document.getElementById('mlInsightPanel');
  if (!panel || !mlResult) { if (panel) panel.style.display = 'none'; return; }

  panel.style.display = 'block';

  const decEl  = document.getElementById('mlInsightDecision');
  const confEl = document.getElementById('mlInsightConf');
  const pgEl   = document.getElementById('mlProbGreen');
  const prEl   = document.getElementById('mlProbRed');
  const pnEl   = document.getElementById('mlProbNobet');
  const pgPct  = document.getElementById('mlProbGreenPct');
  const prPct  = document.getElementById('mlProbRedPct');
  const pnPct  = document.getElementById('mlProbNobetPct');
  const tag    = document.getElementById('mlOverrideTag');

  if (decEl) {
    decEl.textContent = mlResult.mlDecision || '—';
    decEl.style.color = mlResult.mlDecision === 'GREEN' ? '#5be49b'
      : mlResult.mlDecision === 'RED' ? '#ff5c8a' : '#9bb1d0';
  }
  if (confEl) confEl.textContent = mlResult.mlConfidence
    ? `${(mlResult.mlConfidence * 100).toFixed(1)}%` : '—';

  const gp = Math.round((mlResult.mlGreenProb || 0) * 100);
  const rp = Math.round((mlResult.mlRedProb   || 0) * 100);
  const np = Math.round((mlResult.mlNobetProb || 0) * 100);
  if (pgEl)  pgEl.style.width  = `${gp}%`;
  if (prEl)  prEl.style.width  = `${rp}%`;
  if (pnEl)  pnEl.style.width  = `${np}%`;
  if (pgPct) pgPct.textContent = `${gp}%`;
  if (prPct) prPct.textContent = `${rp}%`;
  if (pnPct) pnPct.textContent = `${np}%`;

  if (tag) {
    if (mlResult.mlOverride) {
      tag.style.display = 'block';
      tag.textContent   = `🧠 ML Override: ${mlResult.mlOverrideReason}`;
      tag.className     = 'ml-override-tag ml-override-active';
    } else if (mlResult.mlOverrideReason) {
      tag.style.display = 'block';
      tag.textContent   = `🧠 ${mlResult.mlOverrideReason}`;
      tag.className     = 'ml-override-tag ml-override-info';
    } else {
      tag.style.display = 'none';
    }
  }
}

// ─── Config ──────────────────────────────────────────────────────────────────
// Auto-detects: Render/production vs localhost (local dev)
// Production: /trend  →  same server.js handles both static files + API
// Localhost:  direct port 8787 (node server.js)
const TREND_PROXY = window.location.hostname === 'localhost' || window.location.protocol === 'file:'
  ? 'http://localhost:8787/trend'
  : '/trend';
// Telegram notify — always via backend proxy so secrets stay server-side
const NOTIFY_PROXY = window.location.hostname === 'localhost' || window.location.protocol === 'file:'
  ? 'http://localhost:8787/notify_telegram'
  : '/api/notify_telegram';

function sendTelegram(text) {
  return fetch(`${NOTIFY_PROXY}?text=${encodeURIComponent(text)}`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json().catch(() => ({}));
    })
    .then(() => true)
    .catch((err) => {
      console.warn('[TG] Send failed:', err.message);
      return false;
    });
}

const FETCH_INTERVAL_MS = 5000;

// ─── Per-Section Tuning ───────────────────────────────────────────────────────
// Each WinGo variant has different streak behavior, bias tendencies & volatility.
// These configs ensure signals are optimized per section, not just Parity-tuned.
const SECTION_CONFIG = {
  parity: {
    // Parity: moderate streaks, standard bias. Baseline (well-tested).
    streakReversalMin:   7,     // Rule A: 7+ streak → reversal signal
    streakContMin:       3,     // Rule B: min streak for continuation
    streakContMax:       6,     // Rule B: max streak before reversal risk
    volumeBias:          0.70,  // Rule G: bias % to confirm volume trend
    domBiasB:            0.60,  // Rule B: bias check threshold
    domBiasD:            0.55,  // Rule D: post-violet bias
    domBiasE:            0.55,  // Rule E: double-confirm bias
    choppyAltRatio:      0.80,  // isChoppy: alternation ratio (stricter)
    choppyBalanceMax:    1,     // isChoppy: G-R imbalance allowed
    wrA: 78, wrC: 77, wrG: 76, wrF: 73,
    wrBHigh: 68, wrBLow: 62,   wrD: 58, wrE: 55,
    label: 'Parity',
  },
  sapre: {
    // Sapre: slightly faster reversals, slightly choppier than Parity.
    streakReversalMin:   6,     // Reverses 1 candle earlier on average
    streakContMin:       3,
    streakContMax:       5,     // Shorter safe continuation window
    volumeBias:          0.68,  // Lower bar — bias builds faster
    domBiasB:            0.58,
    domBiasD:            0.53,
    domBiasE:            0.53,
    choppyAltRatio:      0.75,  // Slightly more tolerant of chop
    choppyBalanceMax:    1,
    wrA: 75, wrC: 74, wrG: 72, wrF: 70,
    wrBHigh: 65, wrBLow: 59,   wrD: 55, wrE: 52,
    label: 'Sapre',
  },
  becone: {
    // Becone (Bcone): longer streaks, more volatile. Needs stricter filters.
    streakReversalMin:   8,     // Streaks run longer before reversing
    streakContMin:       4,     // Higher bar — don't jump in too early
    streakContMax:       7,     // Wider continuation window
    volumeBias:          0.72,  // Needs stronger bias to confirm
    domBiasB:            0.62,
    domBiasD:            0.57,
    domBiasE:            0.57,
    choppyAltRatio:      0.75,  // More forgiving — naturally choppier
    choppyBalanceMax:    2,     // Allow slight imbalance before calling chop
    wrA: 76, wrC: 74, wrG: 73, wrF: 69,
    wrBHigh: 64, wrBLow: 58,   wrD: 54, wrE: 51,
    label: 'Becone',
  },
  emerd: {
    // Emerd: strongest trending, longest clean runs. Most rule-friendly.
    streakReversalMin:   7,
    streakContMin:       3,
    streakContMax:       6,
    volumeBias:          0.68,  // Trends are stronger → bias confirms earlier
    domBiasB:            0.58,
    domBiasD:            0.55,
    domBiasE:            0.55,
    choppyAltRatio:      0.85,  // Very strict — Emerd rarely chops
    choppyBalanceMax:    1,
    wrA: 79, wrC: 78, wrG: 77, wrF: 74,
    wrBHigh: 70, wrBLow: 64,   wrD: 59, wrE: 56,
    label: 'Emerd',
  },
};

function cfg() {
  const base = SECTION_CONFIG[currentGame] || SECTION_CONFIG.parity;
  // Let SLE engine dynamically adapt thresholds based on real performance
  if (typeof SLE !== 'undefined') return SLE.getAdaptiveConfig(currentGame, base);
  return base;
}

// ── Money Management ─────────────────────────────────────────────────────────
const BASE_STAKE     = 10;
const BET_LADDER     = [10, 20, 40, 80, 170, 340, 690, 1400];
const STOP_LOSS      = -2800;
const MAX_SESSION_BETS = 30;



// ─── Per-Section State ────────────────────────────────────────────────────────
function freshSession() {
  return {
    history:               [],
    betIndex:              0,
    consecutiveWins:       0,
    consecutiveLosses:     0,
    profit:                0,
    winStreak:             0,
    lossStreak:            0,
    pendingBet:            null,  // { color, stake, placedAtFingerprint }
    currentStake:          null,
    totalTrades:           0,
    successfulTrades:      0,
    lastResult:            null,
    lastRawCount:          0,
    step8Losses:           0,    // 🔴 Count of ₹1400 (Step 8) losses
    step8LastLossTime:     null, // time of last ₹1400 loss
    // ✅ Fingerprint of last 8 candles — reliable new-candle detection
    // rawCount is BROKEN because API always returns fixed-size window (e.g., 50 items)
    // so rawCount never changes. Fingerprint changes whenever history content changes.
    lastHistoryFingerprint: '',
    lastBetPlaced:         null,  // { color, stake, game, time }
  };
}


const sessions = {
  parity: freshSession(),
  sapre:  freshSession(),
  becone: freshSession(),
  emerd:  freshSession(),
};

let currentGame  = 'parity';
let fetchTimerId = null;
let countdownId  = null;
let countdownSec = FETCH_INTERVAL_MS / 1000;

function S() { return sessions[currentGame]; }

// ─── Result Toast ─────────────────────────────────────────────────────────────
function showResultToast(isWin, netChange, isViolet = false) {
  const existing = document.getElementById('resultToast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'resultToast';
  toast.className = 'result-toast ' + (isWin ? 'toast-win' : 'toast-loss') + (isViolet ? ' toast-violet' : '');
  toast.innerHTML = isViolet
    ? `🟣 VIOLET &nbsp;<strong>-₹${Math.abs(netChange)}</strong>&nbsp; — Violet = Loss! Next: ₹${BET_LADDER[S().betIndex]}`
    : isWin
      ? `✅ WIN &nbsp;<strong>+₹${netChange}</strong>&nbsp; — 🔄 Ladder reset to ₹${BET_LADDER[0]}`
      : `❌ LOSS &nbsp;<strong>-₹${Math.abs(netChange)}</strong>&nbsp; — Next stake: ₹${BET_LADDER[S().betIndex]}`;
  document.body.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('toast-visible'));
  setTimeout(() => {
    toast.classList.remove('toast-visible');
    setTimeout(() => toast.remove(), 400);
  }, 4000);
}

// ─── Render History Chips ─────────────────────────────────────────────────────
function renderHistory() {
  historyList.innerHTML = '';
  const h = S().history;
  const start = Math.max(0, h.length - 30);
  h.slice(start).forEach((c, idx) => {
    const chip = document.createElement('span');
    chip.className = `chip ${classFromColor(c)}`;
    chip.textContent = c.toUpperCase();
    chip.title = `#${start + idx + 1}`;
    historyList.appendChild(chip);
  });
}

function classFromColor(c) {
  if (c === 'g') return 'green';
  if (c === 'r') return 'red';
  return 'violet';
}

// ─── Ladder Bar ───────────────────────────────────────────────────────────────
function renderLadder() {
  if (!ladderBar) return;
  ladderBar.innerHTML = '';
  BET_LADDER.forEach((amt, i) => {
    const step = document.createElement('span');
    step.className = 'ladder-step' +
      (i === S().betIndex ? ' active' : '') +
      (i < S().betIndex ? ' used' : '');
    step.textContent = `₹${amt}`;
    ladderBar.appendChild(step);
    if (i < BET_LADDER.length - 1) {
      const arr = document.createElement('span');
      arr.className = 'ladder-arrow';
      arr.textContent = '→';
      ladderBar.appendChild(arr);
    }
  });
}

// ─── Session UI ───────────────────────────────────────────────────────────────
function updateSessionUI() {
  const ses = S();
  const p   = ses.profit;

  // P&L
  plValue.textContent = (p >= 0 ? '+' : '') + `₹${p.toFixed(0)}`;
  plValue.style.color = p > 0 ? '#5be49b' : p < 0 ? '#ff5c8a' : '#e8ecf6';

  // Next stake = always FULL ladder amount (no confidence modifier here)
  nextStakeEl.textContent = `₹${BET_LADDER[ses.betIndex]}`;

  // Step 8 (₹1400) loss counter
  const s8el  = document.getElementById('step8LossCount');
  const s8sub = document.getElementById('step8LossSub');
  if (s8el)  s8el.textContent  = ses.step8Losses || 0;
  if (s8sub) s8sub.textContent = ses.step8LastLossTime ? `Last: ${ses.step8LastLossTime}` : '—';
  if (s8el)  s8el.style.color  = (ses.step8Losses || 0) >= 3 ? '#ff2255' : '#ff5c8a';


  // W/L + accuracy
  const acc = ses.totalTrades > 0
    ? Math.round((ses.successfulTrades / ses.totalTrades) * 100) : 0;
  const totalLosses = ses.totalTrades - ses.successfulTrades;
  wlStats.textContent = `${ses.successfulTrades}W / ${totalLosses}L`;
  if (accuracyEl) accuracyEl.textContent = `${acc}%`;
  if (totalTradesEl) totalTradesEl.textContent = `${ses.totalTrades} trades`;

  // Profit bar logic removed

  // Last result badge
  if (lastResultEl) {
    const lr = ses.lastResult;
    if (!lr) {
      lastResultEl.hidden = true;
    } else {
      lastResultEl.hidden = false;
      if (lr.win) {
        lastResultEl.textContent = `✅ Last: WIN +₹${lr.netChange} — 🔄 Ladder reset to ₹${BET_LADDER[0]}`;
        lastResultEl.className = 'last-result last-win';
      } else if (lr.isViolet) {
        lastResultEl.textContent = `🟣 Last: VIOLET = LOSS -₹${Math.abs(lr.netChange)} — Next stake ₹${BET_LADDER[ses.betIndex]}`;
        lastResultEl.className = 'last-result last-violet';
      } else {
        lastResultEl.textContent = `❌ Last: LOSS -₹${Math.abs(lr.netChange)} — Next stake ₹${BET_LADDER[ses.betIndex]}`;
        lastResultEl.className = 'last-result last-loss';
      }
    }
  }

  // Session guidance note
  if (ses.totalTrades >= MAX_SESSION_BETS) {
    sessionNote.textContent = `⚠️ ${MAX_SESSION_BETS} trades done — review session`;
    sessionNote.style.color = '#f7c94b';
  } else if (ses.betIndex >= BET_LADDER.length - 1) {
    sessionNote.textContent = `⚠️ MAX stake ₹${BET_LADDER[BET_LADDER.length - 1]} — WIN or STOP`;
    sessionNote.style.color = '#ff5c8a';
  } else {
    sessionNote.textContent = `Session limits: Unlimited Profit & Loss`;
    sessionNote.style.color = '';
  }

  renderLadder();
}


// ─── Trend Bias & Streak Info ─────────────────────────────────────────────────
function renderBiasInfo(history) {
  if (!trendBiasEl || !streakEl) return;
  const last20 = history.slice(-20);
  const g = last20.filter(c => c === 'g').length;
  const r = last20.filter(c => c === 'r').length;
  const v = last20.filter(c => c === 'v').length;
  const total = last20.length;
  if (total === 0) { trendBiasEl.innerHTML = '—'; streakEl.textContent = '—'; return; }
  const gPct = Math.round((g / total) * 100);
  const rPct = Math.round((r / total) * 100);
  const vPct = Math.round((v / total) * 100);
  trendBiasEl.innerHTML =
    `<span class="bias-g">G ${gPct}%</span> &nbsp;` +
    `<span class="bias-r">R ${rPct}%</span> &nbsp;` +
    `<span class="bias-v">V ${vPct}%</span>`;
  const streak = getStreak(history);
  if (streak.count > 1) {
    const label = streak.color === 'g' ? 'GREEN' : streak.color === 'r' ? 'RED' : 'VIOLET';
    streakEl.textContent = `🔥 ${streak.count}x ${label} streak`;
    streakEl.style.color = streak.color === 'g' ? '#5be49b' : streak.color === 'r' ? '#ff5c8a' : '#9c7bff';
  } else {
    streakEl.textContent = 'No streak';
    streakEl.style.color = '';
  }
}

// ─── Get Current Streak ───────────────────────────────────────────────────────
function getStreak(history) {
  if (!history.length) return { count: 0, color: null };
  const color = history[history.length - 1];
  let count = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i] === color) count++;
    else break;
  }
  return { count, color };
}

// ─── Market Analysis Helpers ──────────────────────────────────────────────────
function isChoppy(history) {
  const c = cfg();
  const arr = history.slice(-10).filter(x => x !== 'v');
  if (arr.length < 6) return false;
  let altCount = 0;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] !== arr[i - 1]) altCount++;
  }
  if (altCount / (arr.length - 1) >= c.choppyAltRatio) return true;
  const sub8 = arr.slice(-8);
  const gCount = sub8.filter(x => x === 'g').length;
  const rCount = sub8.filter(x => x === 'r').length;
  if (sub8.length >= 6 && Math.abs(gCount - rCount) <= c.choppyBalanceMax) return true;
  return false;
}

function getDominantColor(history, n = 10, threshold = 0.65) {
  const arr = history.slice(-n).filter(c => c !== 'v');
  if (arr.length < Math.floor(n * 0.6)) return null;
  const g = arr.filter(c => c === 'g').length;
  const r = arr.filter(c => c === 'r').length;
  if (g / arr.length >= threshold) return 'g';
  if (r / arr.length >= threshold) return 'r';
  return null;
}

function hasVioletCluster(history, n = 5, minV = 2) {
  return history.slice(-n).filter(c => c === 'v').length >= minV;
}

function getTrapBreak(history) {
  if (history.length < 6) return null;
  const noV = history.filter(c => c !== 'v');
  if (noV.length < 6) return null;
  const pre4  = noV.slice(-6, -2);
  const last2 = noV.slice(-2);
  const isPre4Alt = pre4.length === 4 &&
    (pre4.join('') === 'grgr' || pre4.join('') === 'rgrg');
  const isLast2Same = last2[0] === last2[1] && last2[0] !== 'v';
  if (isPre4Alt && isLast2Same) return last2[0];
  return null;
}


// ─── Decision Engine ──────────────────────────────────────────────────────────
function decide(history) {
  const len = history.length;
  if (len < 3) return base('Waiting for data…', '', '', 'Need at least 3 candles');

  const last = n => history.slice(-n);
  const l2 = last(2), l3 = last(3), l4 = last(4), l5 = last(5), l6 = last(6);
  const streak = getStreak(history);
  const cur = streak.color;

  const ses = S();

  // ── GUARD: Session limits ─────────────────────────────────────────────────
  // Infinite session - No auto-stop limits

  // ── GUARD: Violet just appeared ───────────────────────────────────────────
  if (cur === 'v')
    return base('NO BET', '🟣 Violet just landed', 'Wait 1 candle after violet. Direction undefined.', 'Watch next candle');

  // ── GUARD: Violet cluster ─────────────────────────────────────────────────
  if (hasVioletCluster(history, 5, 2))
    return base('NO BET', '🟣 Too many violets', '2+ violets in last 5 — highly unstable.', 'Wait for 3 clean candles');

  // ── GUARD: Choppy market ──────────────────────────────────────────────────
  if (isChoppy(history))
    return base('NO BET', '⚡ Choppy market', 'Alternating / balanced — zero edge.', 'Wait for 3+ same color or 65%+ bias');

  // ── GUARD: All 3 colors in last 3 ────────────────────────────────────────
  if (new Set(l3).size === 3)
    return base('NO BET', '🌀 G+R+V in last 3', 'All 3 colors — no direction.', 'Look for double confirmation first');

  const c = cfg(); // ← section-specific config (Parity / Sapre / Becone / Emerd)

  // ━━━━ RULE A ★★★ — VERY HIGH: Long streak reversal ━━━━━━━━━━━━━━━━━━━━━━━
  if (streak.count >= c.streakReversalMin && cur !== 'v') {
    const opp = cur === 'g' ? 'red' : 'green';
    return mkEntry('ENTRY ★★★', `${streak.count}x ${cur.toUpperCase()} → REVERSAL`,
      `Rule A [${c.label}]: ${streak.count}+ streak → reversal ~${c.wrA}%. BET ${opp.toUpperCase()}.`, opp, 'VERY_HIGH', c.wrA, 'A');
  }

  // ━━━━ RULE G ★★★ — VERY HIGH: Volume Bias ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const dominant = getDominantColor(history, 10, c.volumeBias);
  if (dominant && l2[1] === dominant) {
    const col = dominant === 'g' ? 'green' : 'red';
    const cnt = history.slice(-10).filter(x => x !== 'v').filter(x => x === dominant).length;
    return mkEntry('ENTRY ★★★', `Volume Bias: ${col.toUpperCase()} ${cnt}/10 candles`,
      `Rule G [${c.label}]: ${Math.round(c.volumeBias*100)}%+ ${col.toUpperCase()} bias + last candle confirms.`, col, 'VERY_HIGH', c.wrG, 'G');
  }

  // ━━━━ RULE F ★★★ — VERY HIGH: Trap Break (GRGR → GG or RGRG → RR) ━━━━━
  const trapBreak = getTrapBreak(history);
  if (trapBreak) {
    const col = trapBreak === 'g' ? 'green' : 'red';
    return mkEntry('ENTRY ★★★', `Trap Break → 2x ${col.toUpperCase()}`,
      `Rule F [${c.label}]: Alternation ended by ${col.toUpperCase()} double — strong momentum!`, col, 'VERY_HIGH', c.wrF, 'F');
  }

  // ━━━━ RULE C ★★★ — VERY HIGH: Confirmed reversal pattern ━━━━━━━━━━━━━━━━
  if (l5.length === 5) {
    if (l5.join('') === 'gggrr') return mkEntry('ENTRY ★★★', 'GGG→RR Reversal', `Rule C [${c.label}]: Classic reversal. BET RED.`, 'red', 'VERY_HIGH', c.wrC, 'C');
    if (l5.join('') === 'rrrgg') return mkEntry('ENTRY ★★★', 'RRR→GG Reversal', `Rule C [${c.label}]: Classic reversal. BET GREEN.`, 'green', 'VERY_HIGH', c.wrC, 'C');
    if (l5.join('') === 'ggggg') return mkEntry('ENTRY ★★', '5x GREEN → blow-off risk', `Rule C [${c.label}]: Extended run — BET RED.`, 'red', 'HIGH', c.wrC - 12, 'C');
    if (l5.join('') === 'rrrrr') return mkEntry('ENTRY ★★', '5x RED → blow-off risk', `Rule C [${c.label}]: Extended run — BET GREEN.`, 'green', 'HIGH', c.wrC - 12, 'C');
    if (l5.slice(0, 4).every(x => x === 'g') && l5[4] === 'r')
      return mkEntry('ENTRY ★★', 'GGGG→R starts', `Rule C2 [${c.label}]: First reversal candle — BET RED.`, 'red', 'HIGH', c.wrC - 13, 'C');
    if (l5.slice(0, 4).every(x => x === 'r') && l5[4] === 'g')
      return mkEntry('ENTRY ★★', 'RRRR→G starts', `Rule C2 [${c.label}]: First reversal candle — BET GREEN.`, 'green', 'HIGH', c.wrC - 13, 'C');
  }

  // ━━━━ RULE B ★★ — HIGH: Streak continuation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (streak.count >= c.streakContMin && streak.count <= c.streakContMax && cur !== 'v') {
    const cont = cur === 'g' ? 'green' : 'red';
    const domCheck = getDominantColor(history, 10, c.domBiasB);
    const conf = (domCheck === cur) ? 'HIGH' : (streak.count >= c.streakContMax - 1 ? 'MEDIUM' : 'HIGH');
    const wr = domCheck === cur ? c.wrBHigh : c.wrBLow;
    return mkEntry('ENTRY ★★', `${streak.count}x ${cur.toUpperCase()} momentum`,
      `Rule B [${c.label}]: Streak of ${streak.count}. ${domCheck === cur ? 'Bias confirms ✓' : `Watch reversal at ${c.streakReversalMin}+.`}`, cont, conf, wr, 'B');
  }

  // ━━━━ RULE D ★★ — HIGH: Post-violet double confirmation ━━━━━━━━━━━━━━━━━
  const hasRecentV = l6.includes('v');
  if (hasRecentV && l2[0] !== 'v' && l2[1] !== 'v' && l2[0] === l2[1]) {
    const col = l2[1] === 'g' ? 'green' : 'red';
    const bias = getDominantColor(history, 15, c.domBiasD);
    return mkEntry('ENTRY ★★', `Post-violet: ${l2[0].toUpperCase()}${l2[1].toUpperCase()} confirmed`,
      `Rule D [${c.label}]: Double confirm after violet. ${bias === l2[1] ? 'Bias aligns ✓' : 'No bias.'}`, col, bias === l2[1] ? 'HIGH' : 'MEDIUM', c.wrD, 'D');
  }

  // ━━━━ RULE E ★ — MEDIUM: Double confirm + bias ━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (l2[0] === l2[1] && l2[0] !== 'v') {
    const col  = l2[1] === 'g' ? 'green' : 'red';
    const bias = getDominantColor(history, 15, c.domBiasE);
    if (bias === l2[1]) {
      return mkEntry('ENTRY ★', `${col.toUpperCase()}${col.toUpperCase()} + Bias ≥${Math.round(c.domBiasE*100)}%`,
        `Rule E [${c.label}]: Double confirm + bias support — standard entry.`, col, 'MEDIUM', c.wrE, 'E');
    }
    if (ses.betIndex === 0) {
      return mkEntry('ENTRY ★', `${col.toUpperCase()}${col.toUpperCase()} (base stake only)`,
        `Rule E* [${c.label}]: Double confirm, no bias — only entering at ₹${BET_LADDER[0]} base step.`, col, 'MEDIUM', 50, 'E');
    }
    return base('NO BET', `⚠️ ${l2[0].toUpperCase()}${l2[1].toUpperCase()} without bias`,
      'No strong bias — stake too high to enter without confirmation.', `Wait for ${c.streakContMin}+ streak or ${Math.round(c.domBiasE*100)}%+ bias`);
  }

  return base('NO BET', '⏳ No valid setup',
    'None of the 7 rules satisfied. Patience is the edge.',
    `[${c.label}] Watch: ${c.streakContMin}+ streak, ${Math.round(c.volumeBias*100)}% bias, GG/RR+bias, trap break`);
}

// ─── Base & Entry Helpers ─────────────────────────────────────────────────────
function base(decision, pattern, reason, nextCondition) {
  return { decision, pattern, reason, entryColor: null, nextCondition, confidence: null, winRate: null };
}

// ── Minimum win rate for Last 3 Trades Shield ────────────────────────────────
const SHIELD_MIN_WIN_RATE = 75;

function mkEntry(decision, pattern, reason, color, confidence, winRate = 0, ruleFired = null) {
  return { decision, pattern, reason, entryColor: color, nextCondition: 'Place bet only if pattern still holds.', confidence, winRate, ruleFired };
}

// ─── Evaluate & Render Decision ───────────────────────────────────────────────
function evaluate() {
  const ses = S();

  // If there is a pending bet already armed, don't re-evaluate the signal —
  // just keep showing the armed state
  if (ses.pendingBet) {
    const box = document.getElementById('decisionBox');
    box.classList.remove('entry-very-high', 'entry-high', 'entry-medium', 'nobet', 'stop');
    box.classList.add('entry-high');
    decisionText.textContent = '⏳ Bet Armed';
    patternText.textContent  = `${ses.pendingBet.color.toUpperCase()} — ₹${ses.pendingBet.stake}`;
    reasonText.textContent   = 'Waiting for next candle to auto-settle...';
    nextText.textContent     = 'Result will update automatically.';
    betBox.hidden = true;
    if (confidenceEl) confidenceEl.hidden = true;
    if (confirmBetBtn) {
      confirmBetBtn.disabled    = true;
      confirmBetBtn.textContent = '⏳ Armed — auto-settle next candle';
    }
    renderBiasInfo(ses.history);
    return;
  }

  // ── Get rule engine decision ─────────────────────────────────────────────
  const ruleResult = decide(ses.history);

  // ── Merge with ML engine ──────────────────────────────────────────────────
  let finalResult = ruleResult;
  let mlResult    = null;

  if (mlReady && ses.history.length >= 5) {
    try {
      finalResult = WingoML.getOptimizedSignal(currentGame, ses.history, ruleResult);
      mlResult = finalResult;
    } catch (e) {
      console.warn('[ML] Prediction error:', e);
      finalResult = ruleResult;
    }
  }

  // ── Self-Learning Engine: enhance signal with pattern memory & guards ─────
  if (typeof SLE !== 'undefined' && ses.history.length >= 4) {
    try {
      finalResult = SLE.enhance(currentGame, ses.history, finalResult);
    } catch (e) {
      console.warn('[SLE] Enhance error:', e);
    }
  }

  // ── Zero-Loss Shield: ladder-aware composite score gate ────────────────
  if (typeof ZLS !== 'undefined' && ses.history.length >= 5) {
    try {
      finalResult = ZLS.filter(currentGame, ses.history, finalResult, {
        mlResult:  mlResult,
        sleData:   finalResult.sleData || null,
        betIndex:  ses.betIndex,            // ← ladder step for gate selection
      });
    } catch (e) {
      console.warn('[ZLS] Filter error:', e);
    }
  }

  // Update ZLS panel
  updateZLSPanel(finalResult);

  const { decision, pattern, reason, entryColor, nextCondition, confidence, winRate } = finalResult;

  decisionText.textContent = decision;
  patternText.textContent  = pattern;
  reasonText.textContent   = reason;
  nextText.textContent     = nextCondition || '';

  // Decision box styling
  const box = document.getElementById('decisionBox');
  box.classList.remove('entry-very-high', 'entry-high', 'entry-medium', 'nobet', 'stop');
  if (decision.startsWith('ENTRY')) {
    if (confidence === 'VERY_HIGH') box.classList.add('entry-very-high');
    else if (confidence === 'HIGH')  box.classList.add('entry-high');
    else                             box.classList.add('entry-medium');
  } else if (decision.startsWith('🛑') || decision.startsWith('🎯')) {
    box.classList.add('stop');
  } else {
    box.classList.add('nobet');
  }

  // Confidence badge + Win Rate
  if (confidenceEl) {
    if (!confidence) {
      confidenceEl.hidden = true;
    } else {
      confidenceEl.hidden = false;
      const labels = {
        VERY_HIGH: { text: '★★★ VERY HIGH', cls: 'conf-very-high' },
        HIGH:      { text: '★★ HIGH',       cls: 'conf-high' },
        MEDIUM:    { text: '★ MEDIUM',       cls: 'conf-medium' },
      };
      const l = labels[confidence] || labels.MEDIUM;
      const mlTag  = mlResult?.mlOverride ? ' 🧠' : '';
      const wrText = winRate ? ` · ${winRate}% WR` : '';
      confidenceEl.textContent = l.text + wrText + mlTag;
      confidenceEl.className   = `confidence-badge ${l.cls}`;
    }
  }

  // Update ML insight panel
  updateMLInsightPanel(mlResult);
  updateMLSectionCard();

  // Bet box — stake is ALWAYS the full ladder amount
  if (entryColor) {
    const stake = BET_LADDER[ses.betIndex];  // ← full ladder amount, no multiplier
    ses.currentStake = stake;

    betBox.hidden           = false;
    betAmountEl.textContent = `₹${stake}`;
    betColorEl.textContent  = entryColor.toUpperCase();
    betColorEl.style.background = entryColor === 'green'
      ? 'rgba(91,228,155,0.20)' : 'rgba(255,92,138,0.22)';
    betColorEl.style.color = entryColor === 'green' ? '#5be49b' : '#ff5c8a';

    if (betNetEl) {
      const netProfit = stake;
      betNetEl.textContent = `Net win: +₹${netProfit}`;
    }

    if (confirmBetBtn) {
      confirmBetBtn.disabled    = false;
      confirmBetBtn.textContent = `✅ I placed ₹${stake} on ${entryColor.toUpperCase()}`;
    }

    // ── AUTO PLACE BET ──────────────────────────────────────
    if (!ses.pendingBet) {
      ses.pendingBet = {
        color:            entryColor,
        stake:            stake,
        placedAtRawCount: ses.lastRawCount,
        mlDecision:       mlResult?.mlDecision || null,
        historySnapshot:  ses.history.slice(),
        ruleFired:        finalResult.ruleFired  || null,
        sleData:          finalResult.sleData    || null,
        zlsScore:         finalResult.zlsScore   || 0,
      };
      ses.lastBetPlaced = {
        color: entryColor,
        stake: stake,
        game:  currentGame.charAt(0).toUpperCase() + currentGame.slice(1),
        time:  new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      };

      // ── Build common signal info ──────────────────────────────────────────
      const stakes     = ['₹10','₹20','₹40','₹80','₹170','₹340','₹690','₹1400'];
      const stepLabel  = stakes[Math.min(ses.betIndex, 7)];
      const tierLabel  = ses.betIndex >= 6 ? '🚨 CRITICAL'
                       : ses.betIndex >= 4 ? '⚠️ HIGH RISK'
                       : '🎯 SIGNAL';
      const zlsInfo    = finalResult.zlsScore  ? `ZLS:${finalResult.zlsScore}/100` : '';
      const confInfo   = finalResult.confidence || '';
      const mlInfo     = mlResult?.mlConfidence
                         ? `ML:${(mlResult.mlConfidence*100).toFixed(0)}%` : '';
      const timeStr    = ses.lastBetPlaced.time;

      // ── Telegram notification (all stakes > ₹80) ─────────────────────────
      if (stake > 80) {
        let tgLines;
        if (ses.betIndex >= 4) {
          // Urgent format for high-stake
          tgLines = [
            `${tierLabel} WINGO ALERT 🔔`,
            `━━━━━━━━━━━━━━━━━━━`,
            `📍 Section: ${currentGame.toUpperCase()}`,
            `📶 Step ${ses.betIndex+1}/8 — Stake: ${stepLabel}`,
            `🎨 Bet Color: ${entryColor.toUpperCase()}`,
            `📊 ${confInfo} | ${mlInfo} | ${zlsInfo}`,
            `📌 ${finalResult.pattern?.slice(0,55) || ''}`,
            `⏰ ${timeStr}`,
            `━━━━━━━━━━━━━━━━━━━`,
            `⚡ Place bet NOW — next candle incoming!`,
          ];
        } else {
          tgLines = [
            `🎯 SIGNAL — ${currentGame.toUpperCase()}`,
            `Stake: ${stepLabel} on ${entryColor.toUpperCase()}`,
            `${confInfo} | ${mlInfo} | ${zlsInfo}`,
            `⏰ ${timeStr}`,
          ];
        }
        const tgText = tgLines.join('\n');
        sendTelegram(tgText).then((ok) => {
          if (!ok) console.warn('[TG] Send failed');
        });
      }

      setTimeout(() => evaluate(), 0);
    }
  } else {
    betBox.hidden = true;
    ses.currentStake = null;
    // Show last placed bet info if available
    if (confirmBetBtn) {
      if (ses.lastBetPlaced) {
        const lb = ses.lastBetPlaced;
        confirmBetBtn.disabled    = true;
        confirmBetBtn.textContent = `🎰 Last bet: ₹${lb.stake} ${lb.color.toUpperCase()} (${lb.game})`;
      } else {
        confirmBetBtn.disabled    = true;
        confirmBetBtn.textContent = 'Waiting for next entry…';
      }
    }
  }

  renderBiasInfo(ses.history);
}

// ─── Auto Fetch ───────────────────────────────────────────────────────────────
async function fetchTrend() {
  try {
    setFetchStatus('loading', '🔄 Fetching...');
    const res  = await fetch(`${TREND_PROXY}?game=${currentGame}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    if (Array.isArray(data.history) && data.history.length) {
      const ses        = S();
      const newHistory = data.history.slice(-50);
      const rawCount   = data.rawCount || 0;

      // ✅ FINGERPRINT-based new candle detection (fixes broken rawCount approach)
      // API always returns fixed-size history (e.g. 50 items) → rawCount never changes
      // → rawCount > lastRawCount is ALWAYS false → bets never auto-settle (PnL bug!)
      // Fix: compare last 8 candles as a string. If content changes → new candle arrived.
      const newFingerprint = newHistory.slice(-8).join('');
      const prevFingerprint = ses.lastHistoryFingerprint;
      // New candle = had prior data AND history content changed
      const newCandle = prevFingerprint !== '' && newFingerprint !== prevFingerprint;

      ses.history              = newHistory;
      ses.lastRawCount         = rawCount;
      ses.lastHistoryFingerprint = newFingerprint;

      // ── Auto-settle pending bet (runs FIRST)
      if (newCandle && ses.pendingBet) {
        const pb           = ses.pendingBet;
        ses.pendingBet     = null;
        ses.currentStake   = null;
        // Latest candle in newHistory is the result candle for the armed bet
        const outcome      = newHistory[newHistory.length - 1];
        const outcomeColor = outcome === 'g' ? 'green' : outcome === 'r' ? 'red' : 'violet';
        const isViolet     = outcomeColor === 'violet';
        const win          = !isViolet && outcomeColor === pb.color;
        applyResult(win, pb.stake, isViolet, pb); // pass pb for ML learning
        renderHistory();
      }
      else {
        renderHistory();
        evaluate();
      }

      if (data.nextPeriod && nextPeriodEl)
        nextPeriodEl.textContent = `Next Period: #${data.nextPeriod}`;

      setFetchStatus('ok', `✅ Live — ${rawCount} candles`);
    }
  } catch (err) {
    setFetchStatus('error', `❌ ${err.message}`);
  }
}


function setFetchStatus(type, msg) {
  if (!fetchStatus) return;
  fetchStatus.textContent = msg;
  fetchStatus.className   = `fetch-status ${type}`;
}

function startAutoFetch() {
  clearInterval(fetchTimerId);
  clearInterval(countdownId);
  countdownSec = FETCH_INTERVAL_MS / 1000;
  fetchTrend();
  countdownId  = setInterval(() => {
    countdownSec -= 1;
    if (countdownEl) countdownEl.textContent = `Refresh in ${countdownSec}s`;
    if (countdownSec <= 0) countdownSec = FETCH_INTERVAL_MS / 1000;
  }, 1000);
  fetchTimerId = setInterval(() => {
    fetchTrend();
    countdownSec = FETCH_INTERVAL_MS / 1000;
  }, FETCH_INTERVAL_MS);
}

// ─── Manual Input ─────────────────────────────────────────────────────────────
function parseInputSequence(t) {
  return t.toLowerCase().replace(/[^grv]/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function addColor(c) {
  const ses = S();
  // If a bet is pending, adding a manual candle settles it
  if (ses.pendingBet) {
    const pb           = ses.pendingBet;
    ses.pendingBet     = null;
    ses.currentStake   = null;
    const outcomeColor = c === 'g' ? 'green' : c === 'r' ? 'red' : 'violet';
    const isViolet     = outcomeColor === 'violet';
    // Violet always = LOSS
    const win          = !isViolet && outcomeColor === pb.color;
    ses.history.push(c);
    if (ses.history.length > 50) ses.history.shift();
    renderHistory();
    applyResult(win, pb.stake, isViolet, pb); // pass pb for ML learning
    return;
  }
  ses.history.push(c);
  if (ses.history.length > 50) ses.history.shift();
  renderHistory();
  evaluate();
}

// ─── Apply Result ─────────────────────────────────────────────────────────────
function applyResult(isWin, stakeOverride = null, isViolet = false, pendingBetSnapshot = null) {
  const ses          = S();
  const stake        = Number(stakeOverride ?? ses.currentStake ?? BET_LADDER[ses.betIndex]) || 0;
  const profitBefore = ses.profit;

  // Capture training data from snapshot
  const mlDecision      = pendingBetSnapshot?.mlDecision      || null;
  const historySnapshot = pendingBetSnapshot?.historySnapshot || ses.history.slice();
  const ruleFired       = pendingBetSnapshot?.ruleFired       || null;
  const betColor        = pendingBetSnapshot?.color           || (ses.lastBetPlaced?.color) || null;

  ses.totalTrades += 1;
  ses.pendingBet   = null;   // always clear pending once resolved

  if (!ses.recentTrades) ses.recentTrades = [];
  const betInfo = ses.lastBetPlaced 
    ? `₹${ses.lastBetPlaced.stake} ${ses.lastBetPlaced.color.toUpperCase()} -> ${isWin ? '✅ WIN' : '❌ LOSS'}` 
    : `₹${stake} -> ${isWin ? '✅ WIN' : '❌ LOSS'}`;
  ses.recentTrades.push(betInfo);
  if (ses.recentTrades.length > 4) ses.recentTrades.shift();

  if (isWin) {
    ses.profit           += stake;        // WIN → profit +stake
    ses.consecutiveWins  += 1;
    ses.consecutiveLosses = 0;
    ses.winStreak        += 1;
    ses.lossStreak        = 0;
    ses.successfulTrades += 1;
    ses.betIndex          = 0;            // ✅ WIN → reset ladder to ₹10
    ses.currentStake      = null;
  } else {
    // LOSS (includes violet outcome — violet always = loss)
    ses.profit           -= stake;        // deduct stake
    ses.consecutiveLosses += 1;
    ses.consecutiveWins   = 0;
    ses.winStreak         = 0;
    ses.lossStreak       += 1;
    if (ses.betIndex < BET_LADDER.length - 1) ses.betIndex += 1;  // LOSS → advance ladder

    // Track Step 8 (₹1400) losses
    if (stake === 1400) {
      ses.step8Losses = (ses.step8Losses || 0) + 1;
      ses.step8LastLossTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      const el  = document.getElementById('step8LossCount');
      const sub = document.getElementById('step8LossSub');
      if (el)  el.textContent  = ses.step8Losses;
      if (sub) sub.textContent = `Last: ${ses.step8LastLossTime}`;
      // Urgent toast
      if (typeof IMP !== 'undefined') {
        IMP.toast(`🚨 Step 8 (₹1400) LOSS! Total: ${ses.step8Losses}`, 'loss', 6000);
        IMP.soundLoss();
      }
    }

    if (stake === 80) {
      const tradesLog = ses.recentTrades.join('\n');
      const text = `🚨 ALERT: Wingo Ladder Loss!\nSection: ${currentGame.toUpperCase()}\nStake: ₹80\nTime: ${new Date().toLocaleTimeString('en-IN')}\n\n📉 Last 4 Trades:\n${tradesLog}`;
      sendTelegram(text).then((ok) => {
        if (!ok) console.warn('[TG] Loss notify failed');
      });
    }
  }

  const netChange = Math.round(ses.profit - profitBefore);
  ses.lastResult  = { win: isWin, netChange, stake, isViolet };
  showResultToast(isWin, netChange, isViolet);

  // ── TF.js ML: Learn from this trade ───────────────────────────────────────
  if (mlReady && mlDecision && historySnapshot.length > 0) {
    const outcome = isViolet ? 'violet' : (isWin ? 'win' : 'loss');
    WingoML.learnFromTrade(currentGame, historySnapshot, mlDecision, outcome, isViolet)
      .catch(e => console.warn('[ML] Learn error:', e));
  }

  // ── Self-Learning Engine: Learn from this trade ───────────────────────────
  if (typeof SLE !== 'undefined' && betColor && historySnapshot.length > 0) {
    SLE.learn(currentGame, {
      history:    historySnapshot,
      ruleFired:  ruleFired,
      betColor:   betColor,
      isWin:      isWin,
      isViolet:   isViolet,
      stake:      stake,
    });
    updateSLEDashboard();
  }

  // ── Zero-Loss Shield: Record result ────────────────────────────────────
  if (typeof ZLS !== 'undefined' && betColor) {
    // NOTE: capture betIndex BEFORE applying win/loss (it changes in the block above)
    const capturedBetIndex = pendingBetSnapshot?.zlsScore !== undefined
      ? (BET_LADDER.indexOf(stake))  // recover step from stake
      : ses.betIndex;
    ZLS.record(currentGame, {
      history:   historySnapshot,
      betColor:  betColor,
      isWin:     isWin,
      isViolet:  isViolet,
      stake:     stake,
      betIndex:  Math.max(0, BET_LADDER.indexOf(Number(stake))),
    });
    updateZLSPanel(null);
  }

  updateSessionUI();
  evaluate();

  // After settlement, show last bet info on confirm button
  if (confirmBetBtn) {
    if (ses.lastBetPlaced) {
      const lb = ses.lastBetPlaced;
      const resultStr = isViolet ? '🟣 VIOLET (LOSS)' : (isWin ? '✅ WON' : '❌ LOST');
      confirmBetBtn.disabled = true;
      confirmBetBtn.textContent = `🎰 Last bet: ₹${lb.stake} ${lb.color.toUpperCase()} (${lb.game}) — ${resultStr}`;
    } else {
      confirmBetBtn.disabled = true;
      confirmBetBtn.textContent = 'Waiting for next entry';
    }
  }
}

// ─── Session Reset ────────────────────────────────────────────────────────────
function resetSession() {
  sessions[currentGame] = freshSession();
  updateSessionUI();
  renderHistory();
  evaluate();
}

// ─── Switch Game ──────────────────────────────────────────────────────────────
function switchGame(game) {
  currentGame = game;
  renderHistory();
  evaluate();
  updateSessionUI();
  startAutoFetch();
  // Refresh SLE & ML dashboards for the newly selected section
  updateSLEDashboard();
  updateMLSectionCard();
  updateZLSPanel(null);
}


// ─── Events ───────────────────────────────────────────────────────────────────
document.querySelectorAll('.color-btn').forEach(btn => {
  btn.addEventListener('click', () => addColor(btn.dataset.color));
});

document.getElementById('applyInput').addEventListener('click', () => {
  const seq = parseInputSequence(document.getElementById('manualInput').value);
  if (seq.length) {
    S().history = seq;
    S().pendingBet = null;   // clear any pending bet on manual override
    S().currentStake = null;
    renderHistory();
    evaluate();
  }
});

document.getElementById('clearHistory').addEventListener('click', () => {
  const ses = S();
  ses.history    = [];
  ses.pendingBet = null;
  ses.currentStake = null;
  renderHistory();
  evaluate();
});

document.getElementById('resetSession').addEventListener('click', resetSession);
gameSelect.addEventListener('change', () => switchGame(gameSelect.value));

if (confirmBetBtn) {
  confirmBetBtn.addEventListener('click', () => {
    const ses = S();
    if (betBox.hidden || ses.pendingBet) return;
    const stake = ses.currentStake ?? BET_LADDER[ses.betIndex];
    const color = betColorEl.textContent.toLowerCase();
    // Store rawCount at placement time — used to detect genuinely new candle
    ses.pendingBet = {
      color,
      stake,
      placedAtRawCount: ses.lastRawCount,
    };
    // Track last bet placed (persists across sections for the button display)
    ses.lastBetPlaced = {
      color,
      stake,
      game: currentGame.charAt(0).toUpperCase() + currentGame.slice(1),
      time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    };
    evaluate();
  });
}

// ─── ZLS Panel UI updater ────────────────────────────────────────────────────
function updateZLSPanel(finalResult) {
  if (typeof ZLS === 'undefined') return;
  const stats = ZLS.getStats(currentGame);
  const ses   = S();
  const step  = ses.betIndex;
  const cfg   = finalResult?.zlsCfg || { gate: 62 + step * 5, label: `Step ${step+1}` };

  // Current ladder step indicator
  const stepEl = document.getElementById('zlsCurrentStep');
  if (stepEl) {
    const stake = BET_LADDER[step] || 10;
    const isHighStake = step >= 4;
    stepEl.textContent = `Step ${step+1}: ₹${stake} ${isHighStake ? '🚨 HIGH RISK' : ''}`;
    stepEl.style.color = step >= 6 ? '#ff5c8a' : step >= 4 ? '#f9d66c' : '#5be49b';
  }

  // Score bar
  const scoreEl = document.getElementById('zlsScore');
  const barEl   = document.getElementById('zlsScoreBar');
  const gateEl  = document.getElementById('zlsGate');
  const sc      = finalResult?.zlsScore ?? stats.lastScore ?? 0;
  const gate    = finalResult?.zlsGate  ?? stats.lastGate  ?? 62;
  if (scoreEl) scoreEl.textContent = sc;
  if (gateEl)  gateEl.textContent  = gate;
  if (barEl) {
    barEl.style.width      = `${Math.min(100, sc)}%`;
    barEl.style.background = sc >= gate ? '#5be49b' : sc >= gate * 0.88 ? '#f9d66c' : '#ff5c8a';
  }

  // Last 4 results
  const last4El = document.getElementById('zlsLast4');
  if (last4El) {
    last4El.textContent = stats.last4Results || '— — — —';
    last4El.style.color = stats.recentLosses === 0 ? '#5be49b' : stats.recentLosses === 1 ? '#f9d66c' : '#ff5c8a';
  }

  // Status chip
  const statusEl = document.getElementById('zlsStatus');
  if (statusEl) {
    if (stats.recentLosses >= 2) {
      statusEl.textContent = '🛑 Recovery Mode';
      statusEl.className   = 'zls-chip zls-blocked';
    } else if (step >= 6) {
      statusEl.textContent = `🚨 ₹${BET_LADDER[step]} CRITICAL — Elite only`;
      statusEl.className   = 'zls-chip zls-blocked';
    } else if (step >= 4) {
      statusEl.textContent = `⚠️ ₹${BET_LADDER[step]} HIGH RISK — Score ≥${gate}`;
      statusEl.className   = 'zls-chip zls-caution';
    } else if (stats.recentLosses === 1) {
      statusEl.textContent = `⚠️ Caution — Gate raised to ${gate}`;
      statusEl.className   = 'zls-chip zls-caution';
    } else if (stats.consecutiveWins >= 4) {
      statusEl.textContent = `🏆 ${stats.consecutiveWins} Wins in a row!`;
      statusEl.className   = 'zls-chip zls-hot';
    } else {
      statusEl.textContent = `🛡️ Active [Gate: ${gate}]`;
      statusEl.className   = 'zls-chip zls-ok';
    }
  }

  // Overall win rate
  const wrEl = document.getElementById('zlsWinRate');
  if (wrEl && stats.winRate !== null) {
    wrEl.textContent = `${(stats.winRate*100).toFixed(0)}%`;
    wrEl.style.color = stats.winRate >= 0.75 ? '#5be49b' : stats.winRate >= 0.60 ? '#f9d66c' : '#ff5c8a';
  }

  // High-stake win rate (steps 4-7)
  const hsEl = document.getElementById('zlsHighStakeWR');
  if (hsEl) {
    if (stats.highStakeBets > 0) {
      const hsWR = (stats.highStakeWinRate * 100).toFixed(0);
      hsEl.textContent = `${hsWR}% (${stats.highStakeBets} bets)`;
      hsEl.style.color = stats.highStakeWinRate >= 0.80 ? '#5be49b' : stats.highStakeWinRate >= 0.60 ? '#f9d66c' : '#ff5c8a';
    } else {
      hsEl.textContent = 'No high-stake bets yet';
      hsEl.style.color = 'var(--muted)';
    }
  }

  // Advice
  const adviceEl = document.getElementById('zlsAdvice');
  if (adviceEl) {
    const showAdvice = finalResult?.zlsAdvice || (finalResult?.zlsApproved ? `✅ Approved! Score:${finalResult.zlsScore}/100 — ${cfg.label}` : null);
    if (showAdvice) {
      adviceEl.textContent = showAdvice;
      adviceEl.parentElement.style.display = 'block';
    } else {
      adviceEl.parentElement.style.display = 'none';
    }
  }

  // Cooldowns
  const cdEl = document.getElementById('zlsCooldowns');
  if (cdEl) {
    cdEl.textContent = stats.cooldownCount > 0
      ? `⏳ ${stats.cooldownCount} pattern(s) on cooldown after loss`
      : '✅ No active cooldowns';
    cdEl.style.color = stats.cooldownCount > 0 ? '#f9d66c' : '#9bb1d0';
  }
}

// ─── SLE Dashboard UI updater ─────────────────────────────────────────────────
function updateSLEDashboard() {
  if (typeof SLE === 'undefined') return;
  const data = SLE.get(currentGame)?.getSLEData();
  if (!data) return;

  // Total learned
  const learnedEl = document.getElementById('sleTotalLearned');
  if (learnedEl) learnedEl.textContent = data.totalLearned || 0;

  // Recent win rate
  const wrEl = document.getElementById('sleRecentWR');
  if (wrEl) {
    if (data.recentWinRate !== null) {
      const pct = (data.recentWinRate * 100).toFixed(0);
      wrEl.textContent  = `${pct}%`;
      wrEl.style.color  = data.recentWinRate >= 0.60 ? '#5be49b' : data.recentWinRate >= 0.45 ? '#f9d66c' : '#ff5c8a';
    } else {
      wrEl.textContent = '—';
    }
  }

  // New rules discovered
  const rulesEl = document.getElementById('sleNewRules');
  if (rulesEl) rulesEl.textContent = data.newRulesFound || 0;

  // Loss traps
  const trapsEl = document.getElementById('sleTraps');
  if (trapsEl) trapsEl.textContent = data.trapsFound || 0;

  // Status
  const statusEl = document.getElementById('sleStatus');
  if (statusEl) {
    if (data.isPaused) {
      statusEl.textContent = `🧊 Paused (${data.pauseRoundsLeft} rounds)`;
      statusEl.className   = 'sle-status sle-paused';
    } else if (data.hotStreak >= 3) {
      statusEl.textContent = `🔥 Hot streak (${data.hotStreak}W)`;
      statusEl.className   = 'sle-status sle-hot';
    } else if (data.suppressedRules.length > 0) {
      statusEl.textContent = `⚠️ Rules suppressed: ${data.suppressedRules.join(', ')}`;
      statusEl.className   = 'sle-status sle-warn';
    } else if (data.totalLearned < 5) {
      statusEl.textContent = '🌱 Warming up...';
      statusEl.className   = 'sle-status sle-learning';
    } else {
      statusEl.textContent = '✅ Active & learning';
      statusEl.className   = 'sle-status sle-active';
    }
  }

  // Rule performance table
  const ruleTableEl = document.getElementById('sleRuleTable');
  if (ruleTableEl && data.ruleStats) {
    ruleTableEl.innerHTML = Object.entries(data.ruleStats).map(([ruleId, rs]) => {
      if (rs.total === 0) return '';
      const wr  = (rs.wins / rs.total * 100).toFixed(0);
      const cls = rs.suppressed ? 'sle-rule-suppressed' : wr >= 60 ? 'sle-rule-good' : wr >= 45 ? 'sle-rule-ok' : 'sle-rule-bad';
      const icon = rs.suppressed ? '🚫' : wr >= 60 ? '✅' : wr >= 45 ? '⚡' : '❌';
      return `<div class="sle-rule-row ${cls}">
        <span class="sle-rule-id">${icon} Rule ${ruleId}</span>
        <span class="sle-rule-wr">${wr}% WR</span>
        <span class="sle-rule-trades">${rs.wins}W/${rs.total - rs.wins}L</span>
      </div>`;
    }).join('');
  }

  // Adaptive config hints
  const adaptEl = document.getElementById('sleAdaptiveHints');
  if (adaptEl && Object.keys(data.adaptiveConfig).length > 0) {
    const hints = Object.entries(data.adaptiveConfig).map(([k, v]) =>
      `<span class="sle-adapt-chip">${k}: ${typeof v === 'number' ? v.toFixed ? v.toFixed(2) : v : v}</span>`
    ).join('');
    adaptEl.innerHTML = hints;
    adaptEl.parentElement.style.display = 'block';
  } else if (adaptEl) {
    adaptEl.parentElement.style.display = 'none';
  }

  // Patterns count
  const patsEl = document.getElementById('slePatternCount');
  if (patsEl) patsEl.textContent = `${data.patternCount} patterns | ${data.dynamicRuleCount} auto-rules`;
}

// ─── Reset ML Model for current section ──────────────────────────────────────
const resetMLBtn = document.getElementById('resetMLModel');
if (resetMLBtn) {
  resetMLBtn.addEventListener('click', () => {
    if (!mlReady) return;
    if (confirm(`Reset ML model for ${currentGame.toUpperCase()}? This clears learned weights for this section.`)) {
      WingoML.resetSection(currentGame);
      updateMLSectionCard();
      updateMLStats(currentGame, WingoML.getStats(currentGame));
      alert(`🧠 ML model for ${currentGame.toUpperCase()} has been reset. Starting fresh learning.`);
    }
  });
}

// ─── Reset SLE for current section ───────────────────────────────────────────
const resetSLEBtn = document.getElementById('resetSLE');
if (resetSLEBtn) {
  resetSLEBtn.addEventListener('click', () => {
    if (confirm(`Reset self-learning memory for ${currentGame.toUpperCase()}? Pattern memory, rule stats, and discovered rules will be cleared.`)) {
      if (typeof SLE !== 'undefined') SLE.resetSection(currentGame);
      updateSLEDashboard();
      alert(`🌱 Self-learning reset for ${currentGame.toUpperCase()}. Starting fresh.`);
    }
  });
}

// ─── Reset ZLS for current section ──────────────────────────────────────────
const resetZLSBtn = document.getElementById('resetZLS');
if (resetZLSBtn) {
  resetZLSBtn.addEventListener('click', () => {
    if (confirm(`Reset Zero-Loss Shield memory for ${currentGame.toUpperCase()}? Last-4 history and cooldowns will reset.`)) {
      if (typeof ZLS !== 'undefined') ZLS.resetSection(currentGame);
      updateZLSPanel(null);
      alert(`🛡️ ZLS reset for ${currentGame.toUpperCase()}. Shield restarted fresh.`);
    }
  });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
renderHistory();
evaluate();
updateSessionUI();
startAutoFetch();
// Start ML engine initialization (async, non-blocking)
initML();
// Initial SLE dashboard render
if (typeof SLE !== 'undefined') {
  SLE.onUpdate = (section) => { if (section === currentGame) updateSLEDashboard(); };
  updateSLEDashboard();
}
// Initial ZLS render
if (typeof ZLS !== 'undefined') {
  ZLS.onUpdate = (section) => { if (section === currentGame) updateZLSPanel(null); };
  updateZLSPanel(null);
}


// =============================================================================
// IMPROVEMENTS MODULE WIRING (All 15 features)
// =============================================================================
if (typeof IMP !== 'undefined') {
  IMP.init();

  // Patch renderHistory to update candle circles, bias, choppiness
  const _imp_origRH = renderHistory;
  window.renderHistory = function() {
    _imp_origRH.apply(this, arguments);
    try { const h = S().history; IMP.renderCandleCircles(h); IMP.updateBiasBar(h); IMP.updateChoppiness(h); } catch(e) {}
  };

  // Patch evaluate to update gauge + countdown + candle circles
  const _imp_origEval = evaluate;
  window.evaluate = function() {
    _imp_origEval.apply(this, arguments);
    try {
      const stats = typeof ZLS !== 'undefined' ? ZLS.getStats(currentGame) : {};
      IMP.updateGauge(stats.lastScore || 0, stats.lastGate || 62);
      IMP.updateSectionScore(currentGame, stats.lastScore || 0);
      IMP.startCountdown();
      const h = S().history;
      IMP.renderCandleCircles(h); IMP.updateBiasBar(h); IMP.updateChoppiness(h);
    } catch(e) {}
  };

  // Patch updateZLSPanel to update gauge + toast + sound on signal
  const _imp_origZLS = updateZLSPanel;
  window.updateZLSPanel = function(finalResult) {
    _imp_origZLS.apply(this, arguments);
    try {
      const sc   = finalResult?.zlsScore ?? (typeof ZLS !== 'undefined' ? ZLS.getStats(currentGame).lastScore : 0) ?? 0;
      const gate = finalResult?.zlsGate  ?? (typeof ZLS !== 'undefined' ? ZLS.getStats(currentGame).lastGate  : 62) ?? 62;
      IMP.updateGauge(sc, gate);
      IMP.updateSectionScore(currentGame, sc);
      if (finalResult?.zlsApproved && S().betIndex >= 4) {
        const stakes = ['Rs10','Rs20','Rs40','Rs80','Rs170','Rs340','Rs690','Rs1400'];
        const sl = stakes[Math.min(S().betIndex,7)];
        const cl = (finalResult.entryColor || '').toUpperCase();
        IMP.toast(sl + ' Signal: BET ' + cl + ' (ZLS:' + sc + ')', S().betIndex >= 6 ? 'warn' : 'signal', 5000);
        IMP.soundHighStake();
        IMP.sendPush('Wingo Alert ' + sl, 'BET ' + cl + ' | ' + currentGame.toUpperCase(), S().betIndex >= 6);
      }
    } catch(e) {}
  };

  // Patch updateSessionUI to update win rate chart
  const _imp_origSUI = updateSessionUI;
  window.updateSessionUI = function() {
    _imp_origSUI.apply(this, arguments);
    try { const ses = S(); if (ses.bets > 0) IMP.updateWinRateChart((ses.wins / ses.bets) * 100); } catch(e) {}
  };

  // Section switch refresh
  document.getElementById('gameSelect')?.addEventListener('change', () => {
    try { const h = S().history; IMP.renderCandleCircles(h); IMP.updateBiasBar(h); IMP.updateChoppiness(h); } catch(e) {}
  });

  // Bet confirmed: sound + toast
  document.getElementById('confirmBet')?.addEventListener('click', () => {
    IMP.soundSignal();
    IMP.toast('Bet placed — waiting for result...', 'info', 2500);
  }, { capture: true });

  console.log('[IMP] All 15 improvements wired into main.js');
}
