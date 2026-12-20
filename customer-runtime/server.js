'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createClient } = require('@supabase/supabase-js');

const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
const APP_ORIGIN = process.env.BYTEHARBOR_APP_ORIGIN || 'https://scanzybwoy123.github.io';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SESSION_ROOT = path.resolve(process.env.BYTEHARBOR_SESSION_DIR || './data/customer-sessions');

fs.mkdirSync(SESSION_ROOT, { recursive: true });

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === APP_ORIGIN) return callback(null, true);
    return callback(new Error('Origin not allowed'));
  },
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type']
}));
app.use(express.json({ limit: '32kb' }));
app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

let supabaseAuth = null;
if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

async function requireCustomer(req, res, next) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Sign-in required.' });
  if (!supabaseAuth) return res.status(503).json({ error: 'Authentication is not configured.' });

  try {
    const { data, error } = await supabaseAuth.auth.getUser(match[1]);
    if (error || !data?.user?.id) {
      return res.status(401).json({ error: 'Your sign-in session is invalid or expired.' });
    }
    req.customer = { id: data.user.id, email: data.user.email || null };
    return next();
  } catch {
    return res.status(401).json({ error: 'Could not verify your sign-in session.' });
  }
}

app.get('/health', (_req, res) => {
  res.status(200).json({
    ok: true,
    service: 'byteharbor-customer-runtime',
    status: 'healthy'
  });
});

app.get('/ready', (_req, res) => {
  const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
  res.status(configured ? 200 : 503).json({
    ok: configured,
    service: 'byteharbor-customer-runtime',
    authenticationConfigured: configured,
    sessionStorageConfigured: fs.existsSync(SESSION_ROOT)
  });
});

app.get('/api/customer/me', requireCustomer, (req, res) => {
  res.json({ customerId: req.customer.id, email: req.customer.email });
});

// WhatsApp pairing routes will be added only after customer ownership,
// persistent session isolation, and trial activation are wired together.

app.use((err, _req, res, _next) => {
  if (err?.message === 'Origin not allowed') {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  return res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ByteHarbor customer runtime listening on port ${PORT}`);
});
