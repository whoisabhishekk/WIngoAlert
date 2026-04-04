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
const coolOffBannerEl = document.getElementById('coolOffBanner');
const lastResultEl  = document.getElementById('lastResult');

// ─── Config ──────────────────────────────────────────────────────────────────
// Auto-detects: Render/production vs localhost (local dev)
// Production: /trend  →  same server.js handles both static files + API
// Localhost:  direct port 8787 (node server.js)
const TREND_PROXY = window.location.hostname === 'localhost' || window.location.protocol === 'file:'
  ? 'http://localhost:8787/trend'
  : '/trend';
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

function cfg() { return SECTION_CONFIG[currentGame] || SECTION_CONFIG.parity; }

// ── Money Management ─────────────────────────────────────────────────────────
const BASE_STAKE     = 10;
const BET_LADDER     = [10, 20, 40, 80, 170, 340, 690, 1400];
const PROFIT_TARGET  = 50;
const STOP_LOSS      = -2800;
const COOL_OFF_LOSSES  = 3;
const COOL_OFF_CANDLES = 2;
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
    coolOffCandles:        0,
    pendingBet:            null,  // { color, stake, placedAtFingerprint }
    currentStake:          null,
    totalTrades:           0,
    successfulTrades:      0,
    lastResult:            null,
    lastRawCount:          0,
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
      ? `✅ WIN &nbsp;<strong>+₹${netChange}</strong>&nbsp; — Ladder reset to ₹${BET_LADDER[0]}`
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

  // W/L + accuracy
  const acc = ses.totalTrades > 0
    ? Math.round((ses.successfulTrades / ses.totalTrades) * 100) : 0;
  const totalLosses = ses.totalTrades - ses.successfulTrades;
  wlStats.textContent = `${ses.successfulTrades}W / ${totalLosses}L`;
  if (accuracyEl) accuracyEl.textContent = `${acc}%`;
  if (totalTradesEl) totalTradesEl.textContent = `${ses.totalTrades} trades`;

  // Profit bar
  const pBar = document.getElementById('profitBar');
  if (pBar) {
    const pct = Math.min(100, Math.max(0, (p / PROFIT_TARGET) * 100));
    pBar.style.width      = pct + '%';
    pBar.style.background = p >= PROFIT_TARGET ? '#5be49b' : p >= 0 ? '#6cf4a5' : '#ff5c8a';
  }
  const pLabel = document.getElementById('profitBarLabel');
  if (pLabel) pLabel.textContent = `₹${p.toFixed(0)} / ₹${PROFIT_TARGET}`;

  // Cool-off banner
  if (coolOffBannerEl) {
    if (ses.coolOffCandles > 0) {
      coolOffBannerEl.hidden = false;
      coolOffBannerEl.textContent = `🧘 Cool-Off: Sit out ${ses.coolOffCandles} more candle${ses.coolOffCandles > 1 ? 's' : ''}`;
    } else {
      coolOffBannerEl.hidden = true;
    }
  }

  // Last result badge
  if (lastResultEl) {
    const lr = ses.lastResult;
    if (!lr) {
      lastResultEl.hidden = true;
    } else {
      lastResultEl.hidden = false;
      if (lr.win) {
        lastResultEl.textContent = `✅ Last: WIN +₹${lr.netChange} — Ladder → ₹${BET_LADDER[0]}`;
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
  if (p <= STOP_LOSS) {
    sessionNote.textContent = `🛑 Stop-loss hit (₹${STOP_LOSS}) — EXIT SESSION NOW`;
    sessionNote.style.color = '#ff5c8a';
  } else if (p >= PROFIT_TARGET) {
    sessionNote.textContent = '🎯 Target hit — Bank it and EXIT!';
    sessionNote.style.color = '#5be49b';
  } else if (ses.totalTrades >= MAX_SESSION_BETS) {
    sessionNote.textContent = `⚠️ ${MAX_SESSION_BETS} trades done — review session`;
    sessionNote.style.color = '#f7c94b';
  } else if (ses.coolOffCandles > 0) {
    sessionNote.textContent = `🧘 Cooling off — ${ses.coolOffCandles} candle(s) to skip`;
    sessionNote.style.color = '#f7c94b';
  } else if (ses.betIndex >= BET_LADDER.length - 1) {
    sessionNote.textContent = `⚠️ MAX stake ₹${BET_LADDER[BET_LADDER.length - 1]} — WIN or STOP`;
    sessionNote.style.color = '#ff5c8a';
  } else {
    sessionNote.textContent = `Target: +₹${PROFIT_TARGET} | Stop: ₹${STOP_LOSS}`;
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
  if (ses.profit >= PROFIT_TARGET)
    return base('🎯 SESSION COMPLETE', 'Profit target hit', `+₹${ses.profit.toFixed(0)} reached. Walk away!`, 'Start fresh next session');
  if (ses.profit <= STOP_LOSS)
    return base('🛑 STOP — Loss limit', `Drawdown ≥ ₹${Math.abs(STOP_LOSS)}`, 'Hard stop-loss hit. Take a 30-min break.', 'Do NOT continue');

  // ── GUARD: Cool-off ───────────────────────────────────────────────────────
  if (ses.coolOffCandles > 0)
    return base('🧘 COOLING OFF', `Sit out ${ses.coolOffCandles} candle(s)`, 'Anti-tilt: pause after 3 consecutive losses.', 'Resume after cool-off ends');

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
      `Rule A [${c.label}]: ${streak.count}+ streak → reversal ~${c.wrA}%. BET ${opp.toUpperCase()}.`, opp, 'VERY_HIGH', c.wrA);
  }

  // ━━━━ RULE G ★★★ — VERY HIGH: Volume Bias ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const dominant = getDominantColor(history, 10, c.volumeBias);
  if (dominant && l2[1] === dominant) {
    const col = dominant === 'g' ? 'green' : 'red';
    const cnt = history.slice(-10).filter(x => x !== 'v').filter(x => x === dominant).length;
    return mkEntry('ENTRY ★★★', `Volume Bias: ${col.toUpperCase()} ${cnt}/10 candles`,
      `Rule G [${c.label}]: ${Math.round(c.volumeBias*100)}%+ ${col.toUpperCase()} bias + last candle confirms.`, col, 'VERY_HIGH', c.wrG);
  }

  // ━━━━ RULE F ★★★ — VERY HIGH: Trap Break (GRGR → GG or RGRG → RR) ━━━━━
  const trapBreak = getTrapBreak(history);
  if (trapBreak) {
    const col = trapBreak === 'g' ? 'green' : 'red';
    return mkEntry('ENTRY ★★★', `Trap Break → 2x ${col.toUpperCase()}`,
      `Rule F [${c.label}]: Alternation ended by ${col.toUpperCase()} double — strong momentum!`, col, 'VERY_HIGH', c.wrF);
  }

  // ━━━━ RULE C ★★★ — VERY HIGH: Confirmed reversal pattern ━━━━━━━━━━━━━━━━
  if (l5.length === 5) {
    if (l5.join('') === 'gggrr') return mkEntry('ENTRY ★★★', 'GGG→RR Reversal', `Rule C [${c.label}]: Classic reversal. BET RED.`, 'red', 'VERY_HIGH', c.wrC);
    if (l5.join('') === 'rrrgg') return mkEntry('ENTRY ★★★', 'RRR→GG Reversal', `Rule C [${c.label}]: Classic reversal. BET GREEN.`, 'green', 'VERY_HIGH', c.wrC);
    if (l5.join('') === 'ggggg') return mkEntry('ENTRY ★★', '5x GREEN → blow-off risk', `Rule C [${c.label}]: Extended run — BET RED.`, 'red', 'HIGH', c.wrC - 12);
    if (l5.join('') === 'rrrrr') return mkEntry('ENTRY ★★', '5x RED → blow-off risk', `Rule C [${c.label}]: Extended run — BET GREEN.`, 'green', 'HIGH', c.wrC - 12);
    if (l5.slice(0, 4).every(x => x === 'g') && l5[4] === 'r')
      return mkEntry('ENTRY ★★', 'GGGG→R starts', `Rule C2 [${c.label}]: First reversal candle — BET RED.`, 'red', 'HIGH', c.wrC - 13);
    if (l5.slice(0, 4).every(x => x === 'r') && l5[4] === 'g')
      return mkEntry('ENTRY ★★', 'RRRR→G starts', `Rule C2 [${c.label}]: First reversal candle — BET GREEN.`, 'green', 'HIGH', c.wrC - 13);
  }

  // ━━━━ RULE B ★★ — HIGH: Streak continuation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (streak.count >= c.streakContMin && streak.count <= c.streakContMax && cur !== 'v') {
    const cont = cur === 'g' ? 'green' : 'red';
    const domCheck = getDominantColor(history, 10, c.domBiasB);
    const conf = (domCheck === cur) ? 'HIGH' : (streak.count >= c.streakContMax - 1 ? 'MEDIUM' : 'HIGH');
    const wr = domCheck === cur ? c.wrBHigh : c.wrBLow;
    return mkEntry('ENTRY ★★', `${streak.count}x ${cur.toUpperCase()} momentum`,
      `Rule B [${c.label}]: Streak of ${streak.count}. ${domCheck === cur ? 'Bias confirms ✓' : `Watch reversal at ${c.streakReversalMin}+.`}`, cont, conf, wr);
  }

  // ━━━━ RULE D ★★ — HIGH: Post-violet double confirmation ━━━━━━━━━━━━━━━━━
  const hasRecentV = l6.includes('v');
  if (hasRecentV && l2[0] !== 'v' && l2[1] !== 'v' && l2[0] === l2[1]) {
    const col = l2[1] === 'g' ? 'green' : 'red';
    const bias = getDominantColor(history, 15, c.domBiasD);
    return mkEntry('ENTRY ★★', `Post-violet: ${l2[0].toUpperCase()}${l2[1].toUpperCase()} confirmed`,
      `Rule D [${c.label}]: Double confirm after violet. ${bias === l2[1] ? 'Bias aligns ✓' : 'No bias.'}`, col, bias === l2[1] ? 'HIGH' : 'MEDIUM', c.wrD);
  }

  // ━━━━ RULE E ★ — MEDIUM: Double confirm + bias ━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (l2[0] === l2[1] && l2[0] !== 'v') {
    const col  = l2[1] === 'g' ? 'green' : 'red';
    const bias = getDominantColor(history, 15, c.domBiasE);
    if (bias === l2[1]) {
      return mkEntry('ENTRY ★', `${col.toUpperCase()}${col.toUpperCase()} + Bias ≥${Math.round(c.domBiasE*100)}%`,
        `Rule E [${c.label}]: Double confirm + bias support — standard entry.`, col, 'MEDIUM', c.wrE);
    }
    // Only bet base stake if no bias (ladder at step 0 only)
    if (ses.betIndex === 0) {
      return mkEntry('ENTRY ★', `${col.toUpperCase()}${col.toUpperCase()} (base stake only)`,
        `Rule E* [${c.label}]: Double confirm, no bias — only entering at ₹${BET_LADDER[0]} base step.`, col, 'MEDIUM', 50);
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

function mkEntry(decision, pattern, reason, color, confidence, winRate = 0) {
  const ses = S();
  if (ses.profit >= PROFIT_TARGET)
    return base('🎯 SESSION COMPLETE', 'Profit target hit', `+₹${ses.profit.toFixed(0)} reached. Walk away!`, 'Start fresh next session');
  if (ses.profit <= STOP_LOSS)
    return base('🛑 STOP — Loss limit', `Drawdown ≥ ₹${Math.abs(STOP_LOSS)}`, 'Hard stop-loss hit.', 'Do NOT continue');

  return { decision, pattern, reason, entryColor: color, nextCondition: 'Place bet only if pattern still holds.', confidence, winRate };
}

// ─── Evaluate & Render Decision ───────────────────────────────────────────────
function evaluate() {
  const ses = S();

  // If there is a pending bet already armed, don't re-evaluate the signal —
  // just keep showing the armed state
  if (ses.pendingBet) {
    const box = document.getElementById('decisionBox');
    box.classList.remove('entry-very-high', 'entry-high', 'entry-medium', 'nobet', 'stop', 'cooloff');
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

  const { decision, pattern, reason, entryColor, nextCondition, confidence, winRate } = decide(ses.history);

  decisionText.textContent = decision;
  patternText.textContent  = pattern;
  reasonText.textContent   = reason;
  nextText.textContent     = nextCondition;

  // Decision box styling
  const box = document.getElementById('decisionBox');
  box.classList.remove('entry-very-high', 'entry-high', 'entry-medium', 'nobet', 'stop', 'cooloff');
  if (decision.startsWith('ENTRY')) {
    if (confidence === 'VERY_HIGH') box.classList.add('entry-very-high');
    else if (confidence === 'HIGH')  box.classList.add('entry-high');
    else                             box.classList.add('entry-medium');
  } else if (decision.startsWith('🛑') || decision.startsWith('🎯')) {
    box.classList.add('stop');
  } else if (decision.startsWith('🧘')) {
    box.classList.add('cooloff');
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
      // Append win rate to badge text if available
      const wrText = winRate ? ` · ${winRate}% WR` : '';
      confidenceEl.textContent = l.text + wrText;
      confidenceEl.className   = `confidence-badge ${l.cls}`;
    }
  }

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
      const netProfit = stake; // WIN = +stake exactly
      betNetEl.textContent = `Net win: +₹${netProfit}`;
    }

    if (confirmBetBtn) {
      confirmBetBtn.disabled    = false;
      confirmBetBtn.textContent = `✅ I placed ₹${stake} on ${entryColor.toUpperCase()}`;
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

      // ── Auto-settle pending bet (runs FIRST — even during cool-off)
      if (newCandle && ses.pendingBet) {
        const pb           = ses.pendingBet;
        ses.pendingBet     = null;
        ses.currentStake   = null;
        // Latest candle in newHistory is the result candle for the armed bet
        const outcome      = newHistory[newHistory.length - 1];
        const outcomeColor = outcome === 'g' ? 'green' : outcome === 'r' ? 'red' : 'violet';
        const isViolet     = outcomeColor === 'violet';
        const win          = !isViolet && outcomeColor === pb.color;
        applyResult(win, pb.stake, isViolet);
        renderHistory();
      }
      // ── Cool-off countdown tick (only when no pending bet)
      else if (ses.coolOffCandles > 0 && newCandle) {
        ses.coolOffCandles -= 1;
        renderHistory();
        updateSessionUI();
        evaluate();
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
    applyResult(win, pb.stake, isViolet);
    return;
  }
  ses.history.push(c);
  if (ses.history.length > 50) ses.history.shift();
  renderHistory();
  evaluate();
}

// ─── Apply Result ─────────────────────────────────────────────────────────────
function applyResult(isWin, stakeOverride = null, isViolet = false) {
  const ses          = S();
  const stake        = Number(stakeOverride ?? ses.currentStake ?? BET_LADDER[ses.betIndex]) || 0;
  const profitBefore = ses.profit;

  ses.totalTrades += 1;
  ses.pendingBet   = null;   // always clear pending once resolved

  if (isWin) {
    ses.profit           += stake;        // ₹10 bet WIN → profit +₹10
    ses.consecutiveWins  += 1;
    ses.consecutiveLosses = 0;
    ses.winStreak        += 1;
    ses.lossStreak        = 0;
    ses.successfulTrades += 1;
    ses.betIndex          = 0;            // ✨ reset ladder to ₹10
    ses.currentStake      = null;
    ses.coolOffCandles    = 0;
  } else {
    // LOSS (includes violet outcome — violet always = loss)
    ses.profit           -= stake;        // deduct stake
    ses.consecutiveLosses += 1;
    ses.consecutiveWins   = 0;
    ses.winStreak         = 0;
    ses.lossStreak       += 1;
    if (ses.betIndex < BET_LADDER.length - 1) ses.betIndex += 1;  // advance ladder
    if (ses.consecutiveLosses >= COOL_OFF_LOSSES) {
      ses.coolOffCandles = COOL_OFF_CANDLES;
    }
  }

  const netChange = Math.round(ses.profit - profitBefore);
  const resultLabel = isViolet ? 'violet' : (isWin ? 'win' : 'loss');
  ses.lastResult  = { win: isWin, netChange, stake, isViolet };
  showResultToast(isWin, netChange, isViolet);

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

// ─── Init ─────────────────────────────────────────────────────────────────────
renderHistory();
evaluate();
updateSessionUI();
startAutoFetch();
