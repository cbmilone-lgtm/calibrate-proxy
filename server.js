const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const BEARER_TOKEN = process.env.BEARER_TOKEN || 'calibrate-beta-2026';

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Simple in-memory rate limiter — max 60 requests per minute per IP
const rateLimitMap = new Map();
function rateLimit(req, res, next) {
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const max = 60;

  if (!rateLimitMap.has(ip)) rateLimitMap.set(ip, []);
  const timestamps = rateLimitMap.get(ip).filter(t => now - t < windowMs);
  timestamps.push(now);
  rateLimitMap.set(ip, timestamps);

  if (timestamps.length > max) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  next();
}

// Auth middleware
function authenticate(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth || auth !== `Bearer ${BEARER_TOKEN}`) {
    return res.status(401).json({ error: 'Unauthorized. Provide `Authorization: Bearer <token>`.' });
  }
  next();
}

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'Calibrate proxy is running.' });
});

// Proxy endpoint
app.post('/api/anthropic/v1/messages', authenticate, rateLimit, async (req, res) => {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey) {
    return res.status(400).json({ error: 'Missing x-api-key header.' });
  }

  console.log(`[${new Date().toISOString()}] Request from ${req.headers['x-forwarded-for'] || 'unknown'} — model: ${req.body.model || 'unknown'}`);

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': req.headers['anthropic-version'] || '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(req.body)
    });

    const data = await response.json();

    if (!response.ok) {
      console.error(`[${new Date().toISOString()}] Anthropic error ${response.status}:`, data);
    }

    res.status(response.status).json(data);

  } catch (err) {
    console.error(`[${new Date().toISOString()}] Proxy error:`, err.message);
    res.status(500).json({ error: 'Proxy server error: ' + err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Calibrate proxy running on port ${PORT}`);
});
