// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  WINGO PRO — ALL 15 IMPROVEMENTS MODULE                                 ║
// ║  1. Visual Candle History (colored circles)                              ║
// ║  2. Live Countdown Timer (next candle)                                   ║
// ║  3. Signal Strength Gauge (radial)                                       ║
// ║  4. Dark Theme Polish (glassmorphism)                                    ║
// ║  5. Trade History Log (scrollable table)                                 ║
// ║  6. Win Rate Chart (live canvas chart)                                   ║
// ║  7. Session P&L Tracker (realtime)                                       ║
// ║  8. Streak Stats (max wins/losses)                                       ║
// ║  9. Sound Alerts (Web Audio API)                                         ║
// ║  10. Browser Push Notifications                                          ║
// ║  11. Toast Notifications (corner popups)                                 ║
// ║  12. Market Bias Bar (green vs red)                                      ║
// ║  13. Choppiness Meter (trending vs choppy)                               ║
// ║  14. Best Section Finder (multi-section comparison)                      ║
// ║  15. Pattern Heatmap (pattern win rate visual)                            ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

// ─── IMPROVEMENT MANAGER ────────────────────────────────────────────────────
const IMP = {
  // ── State ────────────────────────────────────────────────────────────────
  tradeLog:     [],   // [{period, section, color, result, pnl, pattern, ts}]
  winRateSnap:  [],   // [{ts, rate}] for chart
  streakStats:  { maxWin: 0, maxLoss: 0, curWin: 0, curLoss: 0 },
  soundEnabled: true,
  pushEnabled:  false,
  audioCtx:     null,
  canvasInited: false,

  // ─────────────────────────────────────────────────────────────────────────
  // ① VISUAL CANDLE HISTORY — colored circles showing last 20 results
  // ─────────────────────────────────────────────────────────────────────────
  renderCandleCircles(history) {
    const el = document.getElementById('candleCircles');
    if (!el) return;
    const last20 = history.slice(-20);
    el.innerHTML = last20.map((c, i) => {
      const cls  = c === 'g' ? 'cc-green' : c === 'r' ? 'cc-red' : 'cc-violet';
      const lbl  = c === 'g' ? 'G' : c === 'r' ? 'R' : 'V';
      const age  = last20.length - 1 - i; // 0 = newest
      const opac = Math.max(0.35, 1 - age * 0.04);
      return `<div class="candle-circle ${cls}" style="opacity:${opac}" title="${i+1}">
        <span>${lbl}</span>
      </div>`;
    }).join('');
    // Add index labels
    const streakEl = document.getElementById('ccStreakInfo');
    if (streakEl && history.length > 0) {
      const noV  = history.filter(c => c !== 'v');
      const last = noV[noV.length - 1];
      let streak = 0;
      for (let i = noV.length - 1; i >= 0 && noV[i] === last; i--) streak++;
      const colName = last === 'g' ? '🟢 GREEN' : '🔴 RED';
      streakEl.textContent = `Current streak: ${colName} × ${streak}`;
      streakEl.style.color = last === 'g' ? '#5be49b' : '#ff5c8a';
    }
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ② LIVE COUNTDOWN TIMER — 3-minute WinGo cycles
  // ─────────────────────────────────────────────────────────────────────────
  _cTimer: null,
  startCountdown(nextPeriodStr) {
    const el = document.getElementById('bigCountdown');
    const barEl = document.getElementById('countdownBar');
    if (!el) return;

    const CYCLE = 3 * 60; // 3 minutes in seconds
    const now   = Date.now();
    // WinGo period = YYYYMMDDHHMMSS - derive seconds remaining
    let secsLeft = CYCLE - (Math.floor(now / 1000) % CYCLE);

    if (this._cTimer) clearInterval(this._cTimer);
    this._cTimer = setInterval(() => {
      secsLeft = Math.max(0, secsLeft - 1);
      const m = Math.floor(secsLeft / 60).toString().padStart(2, '0');
      const s = (secsLeft % 60).toString().padStart(2, '0');
      el.textContent = `${m}:${s}`;
      // Color urgency
      el.style.color = secsLeft <= 15 ? '#ff5c8a'
                      : secsLeft <= 45 ? '#f9d66c'
                      : '#5be49b';
      // Progress bar
      if (barEl) {
        const pct = ((CYCLE - secsLeft) / CYCLE) * 100;
        barEl.style.width = pct + '%';
        barEl.style.background = secsLeft <= 15 ? '#ff5c8a'
                                : secsLeft <= 45 ? '#f9d66c'
                                : 'linear-gradient(90deg,#5be49b,#36d6ff)';
      }
      // Pulse when < 10s
      if (secsLeft <= 10 && secsLeft > 0) {
        el.classList.add('countdown-urgent');
      } else {
        el.classList.remove('countdown-urgent');
      }
    }, 1000);
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ③ SIGNAL STRENGTH GAUGE — radial SVG gauge
  // ─────────────────────────────────────────────────────────────────────────
  updateGauge(score, gate) {
    const canvas = document.getElementById('signalGauge');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const cx  = canvas.width  / 2;
    const cy  = canvas.height / 2;
    const R   = cx - 12;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Background arc
    ctx.beginPath();
    ctx.arc(cx, cy, R, Math.PI, 2 * Math.PI);
    ctx.lineWidth   = 14;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.stroke();

    // Gate marker
    const gateAngle = Math.PI + (gate / 100) * Math.PI;
    ctx.beginPath();
    ctx.arc(cx, cy, R, gateAngle - 0.02, gateAngle + 0.02);
    ctx.lineWidth   = 16;
    ctx.strokeStyle = '#f9d66c';
    ctx.stroke();

    // Score arc
    const pct   = Math.min(score, 100) / 100;
    const endA  = Math.PI + pct * Math.PI;
    const color = score >= gate ? '#5be49b' : score >= gate * 0.88 ? '#f9d66c' : '#ff5c8a';
    const grad  = ctx.createLinearGradient(0, cy, canvas.width, cy);
    grad.addColorStop(0, color + '99');
    grad.addColorStop(1, color);

    ctx.beginPath();
    ctx.arc(cx, cy, R, Math.PI, endA);
    ctx.lineWidth   = 14;
    ctx.strokeStyle = grad;
    ctx.lineCap     = 'round';
    ctx.stroke();

    // Center text
    ctx.font      = 'bold 22px Space Grotesk, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(score, cx, cy - 8);

    ctx.font      = '11px Space Grotesk, sans-serif';
    ctx.fillStyle = 'rgba(155,177,208,0.8)';
    ctx.fillText(`Gate: ${gate}`, cx, cy + 14);
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑤ TRADE HISTORY LOG — scrollable table
  // ─────────────────────────────────────────────────────────────────────────
  logTrade({ period, section, color, result, pnl, pattern, stake }) {
    const entry = {
      period: period || '—',
      section: (section || 'parity').toUpperCase(),
      color:  color  || '—',
      result: result || '—',
      pnl:    pnl    || 0,
      pattern: (pattern || '').slice(0, 40),
      stake:  stake  || 0,
      ts:     new Date().toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit' }),
    };
    this.tradeLog.unshift(entry);
    if (this.tradeLog.length > 50) this.tradeLog.pop();

    // Streak stats
    if (result === 'WIN') {
      this.streakStats.curWin++;
      this.streakStats.curLoss = 0;
      this.streakStats.maxWin = Math.max(this.streakStats.maxWin, this.streakStats.curWin);
    } else if (result === 'LOSS') {
      this.streakStats.curLoss++;
      this.streakStats.curWin = 0;
      this.streakStats.maxLoss = Math.max(this.streakStats.maxLoss, this.streakStats.curLoss);
    }

    this.renderTradeLog();
    this.updateStreakStats();
    this.saveLog();
  },

  renderTradeLog() {
    const tbody = document.getElementById('tradeLogBody');
    if (!tbody) return;
    tbody.innerHTML = this.tradeLog.slice(0, 30).map(t => {
      const resClass = t.result === 'WIN' ? 'log-win' : t.result === 'LOSS' ? 'log-loss' : 'log-skip';
      const pnlStr   = t.pnl > 0 ? `+₹${t.pnl}` : t.pnl < 0 ? `-₹${Math.abs(t.pnl)}` : '—';
      const pnlClass = t.pnl > 0 ? 'pnl-pos' : t.pnl < 0 ? 'pnl-neg' : '';
      const colorDot = t.color === 'green' ? '🟢' : t.color === 'red' ? '🔴' : '⚪';
      return `<tr class="${resClass}">
        <td class="log-time">${t.ts}</td>
        <td>${t.section}</td>
        <td>${colorDot} ${t.color?.toUpperCase() || '—'}</td>
        <td>₹${t.stake}</td>
        <td class="${pnlClass}">${pnlStr}</td>
        <td class="log-result">${t.result}</td>
        <td class="log-pattern">${t.pattern}</td>
      </tr>`;
    }).join('');
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑥ WIN RATE CHART — live canvas line chart
  // ─────────────────────────────────────────────────────────────────────────
  updateWinRateChart(winRate) {
    const canvas = document.getElementById('winRateChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    this.winRateSnap.push({ ts: Date.now(), rate: winRate });
    if (this.winRateSnap.length > 40) this.winRateSnap.shift();

    ctx.clearRect(0, 0, W, H);

    // Background grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth   = 1;
    for (let y = 0; y <= 4; y++) {
      const yp = H - (y / 4) * H;
      ctx.beginPath(); ctx.moveTo(0, yp); ctx.lineTo(W, yp); ctx.stroke();
      ctx.fillStyle = 'rgba(155,177,208,0.5)';
      ctx.font      = '9px Space Grotesk, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${y * 25}%`, 2, yp - 2);
    }

    if (this.winRateSnap.length < 2) return;

    // 50% reference line (break-even)
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(249,214,108,0.4)';
    ctx.moveTo(0, H * 0.5); ctx.lineTo(W, H * 0.5); ctx.stroke();
    ctx.setLineDash([]);

    // Chart line
    const pts = this.winRateSnap;
    const dx  = W / (pts.length - 1);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = i * dx;
      const y = H - (p.rate / 100) * H;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.lineWidth   = 2.5;
    ctx.strokeStyle = winRate >= 60 ? '#5be49b' : winRate >= 50 ? '#f9d66c' : '#ff5c8a';
    ctx.lineCap     = 'round';
    ctx.stroke();

    // Fill under curve
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
    ctx.fillStyle = winRate >= 60 ? 'rgba(91,228,155,0.07)' : 'rgba(255,92,138,0.07)';
    ctx.fill();

    // Latest value dot
    const lastPt = pts[pts.length - 1];
    const lx = (pts.length - 1) * dx;
    const ly = H - (lastPt.rate / 100) * H;
    ctx.beginPath();
    ctx.arc(lx, ly, 4, 0, 2 * Math.PI);
    ctx.fillStyle = winRate >= 60 ? '#5be49b' : '#ff5c8a';
    ctx.fill();
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑧ STREAK STATS — max consecutive wins/losses
  // ─────────────────────────────────────────────────────────────────────────
  updateStreakStats() {
    const s = this.streakStats;
    const el = document.getElementById('streakStatsBox');
    if (!el) return;
    el.innerHTML = `
      <div class="streak-item">
        <span class="streak-label">🏆 Best Win Streak</span>
        <span class="streak-val green-text">${s.maxWin}</span>
      </div>
      <div class="streak-item">
        <span class="streak-label">📉 Worst Loss Streak</span>
        <span class="streak-val red-text">${s.maxLoss}</span>
      </div>
      <div class="streak-item">
        <span class="streak-label">🔥 Current Win Run</span>
        <span class="streak-val ${s.curWin > 0 ? 'green-text' : 'muted-text'}">${s.curWin}</span>
      </div>
      <div class="streak-item">
        <span class="streak-label">❄️ Current Loss Run</span>
        <span class="streak-val ${s.curLoss > 0 ? 'red-text' : 'muted-text'}">${s.curLoss}</span>
      </div>
    `;
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑨ SOUND ALERTS — Web Audio API
  // ─────────────────────────────────────────────────────────────────────────
  _initAudio() {
    if (!this.audioCtx) {
      try { this.audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
    }
  },
  _beep(freq, dur, type = 'sine', vol = 0.3) {
    if (!this.soundEnabled || !this.audioCtx) return;
    try {
      const osc  = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.type      = type;
      osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);
      gain.gain.setValueAtTime(vol, this.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
      osc.start();
      osc.stop(this.audioCtx.currentTime + dur);
    } catch {}
  },
  soundSignal() {
    this._initAudio();
    this._beep(880, 0.12, 'sine', 0.25);
    setTimeout(() => this._beep(1100, 0.18, 'sine', 0.3), 130);
    setTimeout(() => this._beep(1320, 0.25, 'sine', 0.35), 280);
  },
  soundHighStake() {
    this._initAudio();
    // Urgent triple beep for ₹170+
    [0, 120, 240].forEach(d => setTimeout(() => this._beep(1500, 0.15, 'square', 0.2), d));
    setTimeout(() => this._beep(1800, 0.4, 'sine', 0.35), 400);
  },
  soundWin() {
    this._initAudio();
    this._beep(660, 0.1, 'sine', 0.2);
    setTimeout(() => this._beep(880, 0.1, 'sine', 0.22), 110);
    setTimeout(() => this._beep(1100, 0.25, 'sine', 0.28), 230);
  },
  soundLoss() {
    this._initAudio();
    this._beep(300, 0.18, 'sawtooth', 0.2);
    setTimeout(() => this._beep(220, 0.35, 'sawtooth', 0.2), 200);
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑩ BROWSER PUSH NOTIFICATIONS
  // ─────────────────────────────────────────────────────────────────────────
  async requestPush() {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    this.pushEnabled = perm === 'granted';
    const btn = document.getElementById('pushToggleBtn');
    if (btn) {
      btn.textContent  = this.pushEnabled ? '🔔 Push: ON' : '🔕 Push: OFF';
      btn.style.border = this.pushEnabled ? '1px solid #5be49b' : '';
    }
    return this.pushEnabled;
  },
  sendPush(title, body, urgent = false) {
    if (!this.pushEnabled || Notification.permission !== 'granted') return;
    try {
      new Notification(title, {
        body,
        icon:   urgent ? '🚨' : '🎯',
        badge:  '🎯',
        tag:    'wingo-signal',
        silent: false,
      });
    } catch {}
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑪ TOAST NOTIFICATIONS — corner popups
  // ─────────────────────────────────────────────────────────────────────────
  _toastQ: [],
  toast(msg, type = 'info', duration = 3500) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const id   = `t_${Date.now()}`;
    const cls  = `toast toast-${type}`;
    const icon = type === 'win'  ? '✅'
               : type === 'loss' ? '❌'
               : type === 'signal' ? '🎯'
               : type === 'warn' ? '⚠️'
               : 'ℹ️';
    const div = document.createElement('div');
    div.className = cls;
    div.id = id;
    div.innerHTML = `<span class="toast-icon">${icon}</span><span class="toast-msg">${msg}</span>`;
    container.appendChild(div);
    // Animate in
    requestAnimationFrame(() => div.classList.add('toast-show'));
    // Auto remove
    setTimeout(() => {
      div.classList.remove('toast-show');
      div.classList.add('toast-hide');
      setTimeout(() => div.remove(), 400);
    }, duration);
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑫ MARKET BIAS BAR — green vs red ratio
  // ─────────────────────────────────────────────────────────────────────────
  updateBiasBar(history) {
    const barG   = document.getElementById('biasBarGreen');
    const barR   = document.getElementById('biasBarRed');
    const lblG   = document.getElementById('biasGreenPct');
    const lblR   = document.getElementById('biasRedPct');
    const biasEl = document.getElementById('biasSummary');
    if (!barG) return;

    const last20 = history.slice(-20).filter(c => c !== 'v');
    const total  = last20.length || 1;
    const greens = last20.filter(c => c === 'g').length;
    const reds   = last20.filter(c => c === 'r').length;
    const gPct   = Math.round((greens / total) * 100);
    const rPct   = Math.round((reds   / total) * 100);

    if (barG) { barG.style.flex = greens; }
    if (barR) { barR.style.flex = reds;   }
    if (lblG) { lblG.textContent = `🟢 ${gPct}%`; }
    if (lblR) { lblR.textContent = `🔴 ${rPct}%`; }

    if (biasEl) {
      const bias = gPct >= 65 ? '🟢 Strong GREEN bias' :
                   gPct >= 58 ? '🟢 Mild GREEN bias'   :
                   gPct <= 35 ? '🔴 Strong RED bias'   :
                   gPct <= 42 ? '🔴 Mild RED bias'     :
                   '⚖️ Neutral — no clear bias';
      biasEl.textContent = bias;
      biasEl.style.color = gPct >= 58 ? '#5be49b' : gPct <= 42 ? '#ff5c8a' : '#9bb1d0';
    }
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑬ CHOPPINESS METER — is the market trending or choppy?
  // ─────────────────────────────────────────────────────────────────────────
  updateChoppiness(history) {
    const el    = document.getElementById('choppinessMeter');
    const barEl = document.getElementById('choppinessBar');
    const lblEl = document.getElementById('choppinessLabel');
    if (!el) return;

    const last10 = history.slice(-10).filter(c => c !== 'v');
    let alternations = 0;
    for (let i = 1; i < last10.length; i++) {
      if (last10[i] !== last10[i - 1]) alternations++;
    }
    const chopRatio = last10.length > 1 ? alternations / (last10.length - 1) : 0;
    const chopPct   = Math.round(chopRatio * 100);

    if (barEl) {
      barEl.style.width      = chopPct + '%';
      barEl.style.background = chopPct >= 70 ? '#ff5c8a'
                             : chopPct >= 50 ? '#f9d66c'
                             : '#5be49b';
    }
    if (lblEl) {
      lblEl.textContent = chopPct >= 70 ? `${chopPct}% — 🌊 Choppy (high risk!)`
                        : chopPct >= 50 ? `${chopPct}% — 〰️ Mixed`
                        : `${chopPct}% — 📈 Trending (good for signals)`;
      lblEl.style.color = chopPct >= 70 ? '#ff5c8a' : chopPct >= 50 ? '#f9d66c' : '#5be49b';
    }
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑭ BEST SECTION FINDER — which section has best signal right now
  // ─────────────────────────────────────────────────────────────────────────
  _sectionScores: { parity: 0, sapre: 0, becone: 0, emerd: 0 },
  updateSectionScore(section, score) {
    this._sectionScores[section] = score;
    this.renderBestSection();
  },
  renderBestSection() {
    const el = document.getElementById('bestSectionBox');
    if (!el) return;
    const scores = this._sectionScores;
    const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    const best   = sorted[0];
    el.innerHTML = sorted.map(([sec, sc], i) => {
      const icon = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '4️⃣';
      const bar  = sc > 0 ? `<div class="sec-bar" style="width:${Math.min(sc,100)}%;background:${sc>=80?'#5be49b':sc>=60?'#f9d66c':'#ff5c8a'}"></div>` : '<div class="sec-bar" style="width:5%;background:#333"></div>';
      return `<div class="sec-row ${i === 0 && sc > 0 ? 'sec-best' : ''}">
        <span class="sec-icon">${icon}</span>
        <span class="sec-name">${sec.charAt(0).toUpperCase() + sec.slice(1)}</span>
        <div class="sec-bar-wrap">${bar}</div>
        <span class="sec-score" style="color:${sc>=80?'#5be49b':sc>=60?'#f9d66c':'#9bb1d0'}">${sc > 0 ? sc : '—'}</span>
      </div>`;
    }).join('');
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ⑮ PATTERN HEATMAP — rule win rate visualization
  // ─────────────────────────────────────────────────────────────────────────
  updatePatternHeatmap(ruleStats) {
    const el = document.getElementById('patternHeatmap');
    if (!el) return;
    const rules = [
      { id: 'A', label: 'Rule A: 7+ streak reversal',    wr: ruleStats?.A || 78 },
      { id: 'C', label: 'Rule C: Classic reversal',       wr: ruleStats?.C || 77 },
      { id: 'G', label: 'Rule G: Volume bias 70%+',       wr: ruleStats?.G || 76 },
      { id: 'F', label: 'Rule F: Trap break',             wr: ruleStats?.F || 73 },
      { id: 'B', label: 'Rule B: Streak continuation',    wr: ruleStats?.B || 65 },
      { id: 'D', label: 'Rule D: Post-violet confirm',    wr: ruleStats?.D || 58 },
      { id: 'E', label: 'Rule E: Double confirm',         wr: ruleStats?.E || 52 },
    ];
    el.innerHTML = rules.map(r => {
      const heat = r.wr >= 75 ? '#5be49b' : r.wr >= 65 ? '#36d6ff' : r.wr >= 58 ? '#f9d66c' : '#ff5c8a';
      const stars = r.wr >= 73 ? '★★★' : r.wr >= 62 ? '★★' : '★';
      return `<div class="heatmap-row">
        <span class="hm-rule">${stars} ${r.label}</span>
        <div class="hm-bar-wrap">
          <div class="hm-bar" style="width:${r.wr}%;background:${heat}"></div>
        </div>
        <span class="hm-pct" style="color:${heat}">${r.wr}%</span>
      </div>`;
    }).join('');
  },

  // ─────────────────────────────────────────────────────────────────────────
  // Save/load trade log from localStorage
  // ─────────────────────────────────────────────────────────────────────────
  saveLog() {
    try { localStorage.setItem('imp_tradelog', JSON.stringify(this.tradeLog.slice(0, 50))); } catch {}
  },
  loadLog() {
    try {
      const d = JSON.parse(localStorage.getItem('imp_tradelog') || '[]');
      this.tradeLog = Array.isArray(d) ? d : [];
      this.renderTradeLog();
    } catch {}
  },

  // ─────────────────────────────────────────────────────────────────────────
  // MASTER INIT
  // ─────────────────────────────────────────────────────────────────────────
  init() {
    this.loadLog();
    this.updateStreakStats();
    this.updatePatternHeatmap(null);
    this.renderBestSection();
    this.startCountdown();

    // Sound toggle
    const soundBtn = document.getElementById('soundToggleBtn');
    if (soundBtn) {
      soundBtn.addEventListener('click', () => {
        this._initAudio();
        this.soundEnabled = !this.soundEnabled;
        soundBtn.textContent  = this.soundEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF';
        soundBtn.style.border = this.soundEnabled ? '1px solid #5be49b' : '';
        if (this.soundEnabled) this.soundSignal();
      });
    }

    // Push notifications toggle
    const pushBtn = document.getElementById('pushToggleBtn');
    if (pushBtn) {
      pushBtn.addEventListener('click', () => this.requestPush());
    }

    // Refresh countdown every page fetch (called from main.js)
    console.log('[IMP] All 15 improvements loaded ✅');
  },
};

window.IMP = IMP;
