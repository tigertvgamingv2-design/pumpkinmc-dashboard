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
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('JWT_SECRET must be set in production.');
    process.exit(1);
  }
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[warn] JWT_SECRET not set: using a random one (sessions reset on restart).');
}

// The free plan. .env values are the defaults; admins can override them live (stored in db).
const env = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : Number(process.env[k]));
const DEFAULTS = {
  memory: env('FREE_MEMORY_MB', 1024),
  swap: env('FREE_SWAP_MB', 0),
  disk: env('FREE_DISK_MB', 5120),
  cpu: env('FREE_CPU_PERCENT', 100),
  io: env('FREE_IO', 500),
  backups: env('FREE_BACKUPS', 1),
  databases: env('FREE_DATABASES', 0),
  allocations: env('FREE_ALLOCATIONS', 1),
  maxServers: env('MAX_FREE_SERVERS', 0), // 0 = unlimited
  nestId: env('PTERO_NEST_ID', 1),
  eggId: env('PTERO_EGG_ID', 3),
  locationId: env('PTERO_LOCATION_ID', 1),
  dockerImage: process.env.PTERO_DOCKER_IMAGE || '',
  signupsOpen: true,
  claimsOpen: true,
  // "Join Discord" button. Blank hides it.
  discordUrl: process.env.DISCORD_URL ?? 'https://discord.com/invite/wT8XjrjKkf',
};
// [min, max] for each resource limit. cpu 0 = unlimited, swap -1 = unlimited.
const LIMIT_RANGES = {
  memory: [128, 1048576],
  swap: [-1, 1048576],
  disk: [256, 104857600],
  cpu: [0, 10000],
  io: [10, 1000],
  backups: [0, 1000],
  databases: [0, 1000],
  allocations: [1, 100],
};
const getPlan = () => ({ ...DEFAULTS, ...db.getSettings() });

// Admins: listed in ADMIN_EMAILS, promoted in the admin panel, or root admins on the game panel.
const isAdmin = (u) => ADMIN_EMAILS.includes(u.email) || u.role === 'admin' || Boolean(u.panelAdmin);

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
  return {
    id: u.id, email: u.email, username: u.username, createdAt: u.createdAt,
    hasServer: Boolean(u.server), isAdmin: isAdmin(u),
  };
}

function auth(req, _res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    const { sub } = jwt.verify(token, JWT_SECRET);
    req.user = db.findUserById(sub);
    if (!req.user) throw new Error();
  } catch {
    return next(httpError(401, 'Please log in again.'));
  }
  if (req.user.banned) return next(httpError(403, 'This account has been suspended.'));
  next();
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

// Creates the free server for a user. Used by self-claim and by admins.
async function createServerFor(user, rawName) {
  const name = String(rawName || '').trim().slice(0, 40) || `${user.username}'s server`;
  // Reserve the slot before the slow API call so double-clicks can't create two servers.
  db.updateUser(user.id, { server: { pending: true } });
  try {
    const plan = getPlan();
    const s = await ptero.createServer({
      name, pteroUserId: user.pteroUserId, plan: { ...plan, dockerImage: plan.dockerImage || undefined },
    });
    db.updateUser(user.id, {
      server: { id: s.id, identifier: s.identifier, uuid: s.uuid, name: s.name, createdAt: new Date().toISOString() },
    });
  } catch (err) {
    db.updateUser(user.id, { server: null });
    throw err;
  }
}

app.get('/api/config', (_req, res) => {
  const plan = getPlan();
  res.json({
    panelUrl: PUBLIC_PANEL_URL,
    mock: !realPtero.isConfigured,
    plan: { name: 'Free', memory: plan.memory, disk: plan.disk, cpu: plan.cpu, backups: plan.backups, databases: plan.databases },
    discordUrl: plan.discordUrl,
    signupsOpen: plan.signupsOpen,
    claimsOpen: plan.claimsOpen,
    slotsLeft: plan.maxServers ? Math.max(0, plan.maxServers - db.countServers()) : null,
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
  if (!getPlan().signupsOpen) throw httpError(403, 'Sign-ups are closed right now. Check back soon!');
  if (db.findUserByEmail(email)) throw httpError(409, 'An account with that email already exists.');
  if (db.findUserByUsername(username)) throw httpError(409, 'That username is taken.');

  // Mirror the account on the panel so customers can also use the full Pterodactyl UI/SFTP.
  if (await ptero.findUserByEmail(email)) {
    throw httpError(409, 'That email already has a game panel account. Use “Log in with API key” instead.');
  }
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
  const ok = user?.passwordHash && (await bcrypt.compare(String(req.body.password || ''), user.passwordHash));
  if (!ok) {
    if (user && !user.passwordHash) throw httpError(401, 'This account logs in with a game panel API key.');
    throw httpError(401, 'Wrong email or password.');
  }
  if (user.banned) throw httpError(403, 'This account has been suspended.');
  res.json({ token: sign(user), user: publicUser(user) });
}));

// Log in with an existing game panel account by proving it with one of its client API keys.
app.post('/api/login/key', rateLimit, wrap(async (req, res) => {
  const key = String(req.body.apiKey || '').trim();
  if (key.startsWith('ptla_')) {
    throw httpError(400, 'That’s an Application (admin) key. Use a client key from Account → API Credentials.');
  }
  if (!/^ptlc_[A-Za-z0-9]{20,}$/.test(key)) {
    throw httpError(400, 'Paste a client API key: it starts with ptlc_ (Account → API Credentials on the game panel).');
  }
  const account = await ptero.getAccountForKey(key);
  if (!account) throw httpError(401, 'That API key wasn’t accepted by the game panel.');

  const email = account.email.toLowerCase();
  let user = db.findUserByEmail(email);
  if (user && user.pteroUserId !== account.id) {
    throw httpError(409, 'That email is linked to a different panel account. Contact support.');
  }
  if (!user) {
    if (!getPlan().signupsOpen) throw httpError(403, 'Sign-ups are closed right now. Check back soon!');
    let username = account.username;
    if (db.findUserByUsername(username)) username = `${username}-${account.id}`;
    user = db.insertUser({
      id: crypto.randomUUID(),
      email,
      username,
      passwordHash: null, // panel-linked: logs in with an API key
      pteroUserId: account.id,
      panelAdmin: account.admin,
      createdAt: new Date().toISOString(),
      server: null,
    });
  } else {
    user = db.updateUser(user.id, { panelAdmin: account.admin });
  }
  if (user.banned) throw httpError(403, 'This account has been suspended.');
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.post('/api/server', auth, wrap(async (req, res) => {
  if (req.user.server) throw httpError(409, 'You already have a free server.');
  const plan = getPlan();
  if (!plan.claimsOpen) throw httpError(503, 'New free servers are paused right now. Check back soon!');
  if (plan.maxServers && db.countServers() >= plan.maxServers) {
    throw httpError(503, 'All free servers are taken right now. Check back soon!');
  }
  await createServerFor(req.user, req.body.name);
  res.status(201).json({ ok: true });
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

app.use('/api/admin', require('./admin')({
  db, ptero, getPlan, DEFAULTS, LIMIT_RANGES, isAdmin, httpError, wrap, auth, createServerFor,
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
  if (!ADMIN_EMAILS.length) console.warn('[warn] ADMIN_EMAILS is empty: nobody can open the admin panel.');
  console.log(`PumpkinMC API on http://localhost:${PORT}`);
  console.log(realPtero.isConfigured
    ? `Connected to panel ${realPtero.PANEL_URL}`
    : '[mock] No Pterodactyl credentials in server/.env: using simulated servers.');
});
