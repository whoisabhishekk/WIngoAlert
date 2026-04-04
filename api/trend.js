// Vercel Serverless Function — WinGo Trend Proxy
// Auto-deployed at: /api/trend?game=parity

const https = require('https');

const CATEGORY_MAP = {
  parity: 'P',
  sapre:  'S',
  becone: 'B',
  emerd:  'E',
};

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

module.exports = async function handler(req, res) {
  // CORS headers — allow browser to call this from any origin
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const game     = req.query.game || 'parity';
  const category = CATEGORY_MAP[game] || 'P';

  try {
    const { ok, status, json } = await fetchUpstream(category);

    if (!ok) {
      res.status(502).json({ error: 'upstream-non-200', status });
      return;
    }

    const history    = parseHistory(json);
    const nextPeriod = json?.next_period || null;

    res.status(200).json({ history, rawCount: history.length, nextPeriod, game });
  } catch (err) {
    res.status(500).json({ error: err.message || 'proxy-error' });
  }
};
