// Wingo Color Predictor — Unified Server
// Serves static files (index.html, main.js, style.css) AND /trend API proxy
// Local:  node server.js  → http://localhost:8787
// Render: auto-uses process.env.PORT
//
// Run: node server.js

const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');

const PORT = process.env.PORT || 8787;

// ─── MIME types for static file serving ──────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json',
  '.ico':  'image/x-icon',
  '.png':  'image/png',
  '.svg':  'image/svg+xml',
};

// ─── Game → API category map ──────────────────────────────────────────────────
const CATEGORY_MAP = {
  parity: 'P',
  sapre:  'S',
  becone: 'B',
  emerd:  'E',
};

// ─── Fetch live data from upstream ───────────────────────────────────────────
function fetchUpstream(category) {
  return new Promise((resolve, reject) => {
    const url = `https://cooe02.in/win/next_period_info_noauth?category=${category}&saas_id=1`;
    const options = {
      headers: {
        'User-Agent':      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
        'Referer':         'https://cooe02.in/WinGoTrend/',
        'Origin':          'https://cooe02.in',
        'Accept':          'application/json, text/plain, */*',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    };

    https.get(url, options, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          resolve({ ok: res.statusCode === 200, status: res.statusCode, json });
        } catch (e) {
          reject(new Error(`JSON parse error: ${e.message} | body: ${body.slice(0, 300)}`));
        }
      });
    }).on('error', reject);
  });
}

// ─── Parse API response → color history ──────────────────────────────────────
function parseHistory(json) {
  const periods = json?.periods || json?.data || [];
  if (!Array.isArray(periods)) return [];

  return periods
    .map((row) => {
      if (row.is_violet) return 'v';
      if (row.is_green)  return 'g';
      if (row.is_red)    return 'r';
      const colorStr = (row.color || row.result || '').toString().toLowerCase();
      if (colorStr.startsWith('g')) return 'g';
      if (colorStr.startsWith('r')) return 'r';
      if (colorStr.startsWith('v')) return 'v';
      const num = parseInt(row.last_num ?? row.number ?? -1, 10);
      if (num === 0) return 'v';
      if (num === 5) return 'v';
      if ([1, 3, 7, 9].includes(num)) return 'g';
      if ([2, 4, 6, 8].includes(num)) return 'r';
      return null;
    })
    .filter(Boolean);
}

// ─── Serve a static file ──────────────────────────────────────────────────────
function serveFile(filePath, res) {
  const ext      = path.extname(filePath).toLowerCase();
  const mimeType = MIME[ext] || 'text/plain';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      // Fallback: serve index.html (SPA behaviour)
      fs.readFile(path.join(__dirname, 'index.html'), (err2, html) => {
        if (err2) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': mimeType });
    res.end(data);
  });
}

// ─── HTTP Server ──────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);

  // ── /trend  →  live data proxy ────────────────────────────────────────────
  if (parsedUrl.pathname === '/trend' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    const game     = parsedUrl.searchParams.get('game') || 'parity';
    const category = CATEGORY_MAP[game] || 'P';

    try {
      const { ok, status, json } = await fetchUpstream(category);
      if (!ok) {
        res.writeHead(502);
        res.end(JSON.stringify({ error: 'upstream-non-200', status }));
        return;
      }
      const history    = parseHistory(json);
      const nextPeriod = json?.next_period || null;
      res.writeHead(200);
      res.end(JSON.stringify({ history, rawCount: history.length, nextPeriod, game }));
    } catch (err) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: err.message || 'proxy-error' }));
    }
    return;
  }

  // ── /raw  →  full raw periods data (for cracker tool) ────────────────────
  if (parsedUrl.pathname === '/raw' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    const game     = parsedUrl.searchParams.get('game') || 'parity';
    const category = CATEGORY_MAP[game] || 'P';

    try {
      const { ok, status, json } = await fetchUpstream(category);
      if (!ok) { res.writeHead(502); res.end(JSON.stringify({ error: 'upstream-non-200' })); return; }
      res.writeHead(200);
      res.end(JSON.stringify({
        next_period: json.next_period,
        periods:     json.periods || [],
        game,
        category,
      }));
    } catch (err) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: err.message || 'proxy-error' }));
    }
    return;
  }

  // ── /notify_telegram (and /api/notify_telegram) → Telegram notification ────
  if ((parsedUrl.pathname === '/notify_telegram' || parsedUrl.pathname === '/api/notify_telegram') && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    const text  = parsedUrl.searchParams.get('text') || 'Alert';
    
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId   = process.env.TELEGRAM_CHAT_ID; // must be provided via environment

    if (!botToken || !chatId) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'missing-telegram-config' }));
      return;
    }

    const url = `https://api.telegram.org/bot${botToken}/sendMessage?chat_id=${chatId}&text=${encodeURIComponent(text)}`;

    https.get(url, (tgRes) => {
      let body = '';
      tgRes.on('data', (d) => body += d);
      tgRes.on('end', () => {
         res.writeHead(200);
         res.end(JSON.stringify({ success: true, api_response: body }));
      });
    }).on('error', (err) => {
       res.writeHead(500);
       res.end(JSON.stringify({ error: err.message }));
    });
    return;
  }

  let pathname = parsedUrl.pathname === '/' ? '/index.html' : parsedUrl.pathname;
  const filePath = path.join(__dirname, pathname);

  // Security: prevent directory traversal
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  serveFile(filePath, res);
});

server.listen(PORT, () => {
  console.log(`\n✅ Wingo Predictor running at http://localhost:${PORT}`);
  console.log(`   Trend API: http://localhost:${PORT}/trend?game=parity`);
  console.log(`   Sections:  parity | sapre | becone | emerd\n`);
});
