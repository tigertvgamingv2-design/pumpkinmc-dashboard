// Host environment variables win, then server/.env, then the project-root .env.
require('dotenv').config({
  path: [require('path').join(__dirname, '.env'), require('path').join(__dirname, '..', '.env')],
  quiet: true,
});

const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const realPtero = require('./pterodactyl');
if (process.env.NODE_ENV === 'production' && !realPtero.isConfigured) {
  const missing = ['PTERO_URL', 'PTERO_APP_KEY', 'PTERO_CLIENT_KEY'].filter((k) => !process.env[k]);
  console.error(`Missing ${missing.join(', ')}: set them in your host's environment variables (or server/.env).`);
  process.exit(1);
}
const ptero = realPtero.isConfigured ? realPtero : require('./mock');

// Dev: 4000 (React dev server proxies to it). Production: 3000, the usual default for container hosts.
const PORT = Number(process.env.PORT) || (process.env.NODE_ENV === 'production' ? 3000 : 4000);
const PUBLIC_PANEL_URL = process.env.PUBLIC_PANEL_URL || realPtero.PANEL_URL || '';
const MAX_FREE_SERVERS = Number(process.env.MAX_FREE_SERVERS) || 0; // 0 = unlimited

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('JWT_SECRET must be set in production.');
    process.exit(1);
  }
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[warn] JWT_SECRET not set: using a random one (sessions reset on restart).');
}

// The free plan. Egg/nest/location IDs come from your panel (Admin → Nests / Locations).
const FREE_PLAN = {
  name: 'Free',
  memory: 1024, // MB
  disk: Number(process.env.FREE_DISK_MB) || 5120,
  cpu: Number(process.env.FREE_CPU_PERCENT) || 100,
  databases: 0,
  backups: Number(process.env.FREE_BACKUPS) || 1,
  nestId: Number(process.env.PTERO_NEST_ID) || 1,
  eggId: Number(process.env.PTERO_EGG_ID) || 3,
  locationId: Number(process.env.PTERO_LOCATION_ID) || 1,
  dockerImage: process.env.PTERO_DOCKER_IMAGE || undefined,
};

const app = express();
app.use(express.json({ limit: '16kb' }));

// ---- helpers ---------------------------------------------------------------

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function httpError(status, message) {
  return Object.assign(new Error(message), { status, expose: true });
}

function sign(user) {
  return jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: '7d' });
}

function publicUser(u) {
  return { id: u.id, email: u.email, username: u.username, createdAt: u.createdAt, hasServer: Boolean(u.server) };
}

function auth(req, _res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    const { sub } = jwt.verify(token, JWT_SECRET);
    req.user = db.findUserById(sub);
    if (!req.user) throw new Error();
    next();
  } catch {
    next(httpError(401, 'Please log in again.'));
  }
}

// Naive per-IP limiter for auth endpoints (10 attempts / 15 min).
const hits = new Map();
function rateLimit(req, _res, next) {
  const now = Date.now();
  const key = req.ip;
  const list = (hits.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
  list.push(now);
  hits.set(key, list);
  if (list.length > 10) return next(httpError(429, 'Too many attempts. Try again in a few minutes.'));
  next();
}

// ---- routes ----------------------------------------------------------------

app.get('/api/config', (_req, res) => {
  res.json({
    panelUrl: PUBLIC_PANEL_URL,
    mock: !realPtero.isConfigured,
    plan: { name: FREE_PLAN.name, memory: FREE_PLAN.memory, disk: FREE_PLAN.disk, cpu: FREE_PLAN.cpu, backups: FREE_PLAN.backups },
    slotsLeft: MAX_FREE_SERVERS ? Math.max(0, MAX_FREE_SERVERS - db.countServers()) : null,
  });
});

app.post('/api/register', rateLimit, wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Enter a valid email address.');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,23}$/.test(username)) {
    throw httpError(400, 'Username must be 3–24 characters: letters, numbers, dot, dash or underscore.');
  }
  if (password.length < 8) throw httpError(400, 'Password must be at least 8 characters.');
  if (db.findUserByEmail(email)) throw httpError(409, 'An account with that email already exists.');
  if (db.findUserByUsername(username)) throw httpError(409, 'That username is taken.');

  // Mirror the account on the panel so customers can also use the full Pterodactyl UI/SFTP.
  if (await ptero.findUserByEmail(email)) throw httpError(409, 'An account with that email already exists on the panel.');
  const pteroUser = await ptero.createUser({ email, username, password });

  const user = db.insertUser({
    id: crypto.randomUUID(),
    email,
    username,
    passwordHash: await bcrypt.hash(password, 10),
    pteroUserId: pteroUser.id,
    createdAt: new Date().toISOString(),
    server: null,
  });
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

app.post('/api/login', rateLimit, wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.findUserByEmail(email);
  const ok = user && (await bcrypt.compare(String(req.body.password || ''), user.passwordHash));
  if (!ok) throw httpError(401, 'Wrong email or password.');
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.post('/api/server', auth, wrap(async (req, res) => {
  if (req.user.server) throw httpError(409, 'You already have a free server.');
  if (MAX_FREE_SERVERS && db.countServers() >= MAX_FREE_SERVERS) {
    throw httpError(503, 'All free servers are taken right now. Check back soon!');
  }
  const raw = String(req.body.name || '').trim();
  const name = raw.slice(0, 40) || `${req.user.username}'s server`;

  // Reserve the slot before the slow API call so double-clicks can't create two servers.
  db.updateUser(req.user.id, { server: { pending: true } });
  try {
    const s = await ptero.createServer({ name, pteroUserId: req.user.pteroUserId, plan: FREE_PLAN });
    db.updateUser(req.user.id, {
      server: { id: s.id, identifier: s.identifier, uuid: s.uuid, name: s.name, createdAt: new Date().toISOString() },
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    db.updateUser(req.user.id, { server: null });
    throw err;
  }
}));

app.get('/api/server', auth, wrap(async (req, res) => {
  const owned = req.user.server;
  if (!owned || owned.pending) return res.json({ server: null, pending: Boolean(owned?.pending) });

  let server;
  try {
    server = await ptero.getServer(owned.id);
  } catch (err) {
    // Deleted from the panel side: free the slot so the user can claim again.
    if (err.status === 404) {
      db.updateUser(req.user.id, { server: null });
      return res.json({ server: null, pending: false });
    }
    throw err;
  }
  let resources = null;
  if (!server.status && !server.suspended) {
    try { resources = await ptero.getResources(owned.identifier); } catch { /* Wings unreachable */ }
  }
  res.json({
    server: {
      ...server,
      createdAt: owned.createdAt,
      panelLink: PUBLIC_PANEL_URL ? `${PUBLIC_PANEL_URL}/server/${server.identifier}` : null,
    },
    resources,
  });
}));

app.post('/api/server/power', auth, wrap(async (req, res) => {
  const signal = String(req.body.signal || '');
  if (!['start', 'stop', 'restart', 'kill'].includes(signal)) throw httpError(400, 'Unknown power action.');
  const owned = req.user.server;
  if (!owned || owned.pending) throw httpError(404, 'You don’t have a server yet.');
  await ptero.power(owned.identifier, signal);
  res.json({ ok: true });
}));

app.delete('/api/server', auth, wrap(async (req, res) => {
  const owned = req.user.server;
  if (!owned || owned.pending) throw httpError(404, 'You don’t have a server yet.');
  await ptero.deleteServer(owned.id);
  db.updateUser(req.user.id, { server: null });
  res.json({ ok: true });
}));

// Serve the built React app in production.
const buildDir = path.join(__dirname, '..', 'build');
if (fs.existsSync(buildDir)) {
  app.use(express.static(buildDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(buildDir, 'index.html')));
}

app.use((err, _req, res, _next) => {
  if (err.expose) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(502).json({ error: 'The game panel didn’t respond as expected. Please try again shortly.' });
});

app.listen(PORT, () => {
  console.log(`PumpkinMC API on http://localhost:${PORT}`);
  console.log(realPtero.isConfigured
    ? `Connected to panel ${realPtero.PANEL_URL}`
    : '[mock] No Pterodactyl credentials in server/.env: using simulated servers.');
});
