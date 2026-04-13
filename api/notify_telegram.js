// Vercel Serverless Function — Telegram notifier
// Endpoint: /api/notify_telegram?text=Hello

const https = require('https');

module.exports = async function handler(req, res) {
  // CORS headers — allow browser calls from anywhere
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN || '8652104877:AAGXIPJ32v69-5vmDITKusJlciKh1DjSxuQ';
  const chatId   = process.env.TELEGRAM_CHAT_ID   || '5084168636';
  const text     = req.query.text || 'Alert';

  if (!botToken || !chatId) {
    res.status(500).json({ error: 'missing-telegram-config' });
    return;
  }

  const url = `https://api.telegram.org/bot${botToken}/sendMessage?chat_id=${chatId}&text=${encodeURIComponent(text)}`;

  https.get(url, (tgRes) => {
    let body = '';
    tgRes.on('data', (d) => (body += d));
    tgRes.on('end', () => {
      res.status(200).json({ success: true, api_response: body });
    });
  }).on('error', (err) => {
    res.status(500).json({ error: err.message });
  });
};
