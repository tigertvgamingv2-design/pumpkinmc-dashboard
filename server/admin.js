// Admin API: plan settings, users, per-user resources, node capacity.
const express = require('express');

module.exports = function adminRouter(ctx) {
  const { db, ptero, getPlan, DEFAULTS, LIMIT_RANGES, isAdmin, httpError, wrap, auth, createServerFor } = ctx;
  const r = express.Router();

  r.use(auth, (req, _res, next) => (isAdmin(req.user) ? next() : next(httpError(403, 'Admins only.'))));

  // ---- helpers -------------------------------------------------------------

  const int = (v, [min, max], label) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw httpError(400, `${label} must be a whole number from ${min} to ${max}.`);
    return n;
  };

  // Validates whichever limit fields are present in body.
  function readLimits(body) {
    const out = {};
    for (const [k, range] of Object.entries(LIMIT_RANGES)) {
      if (body[k] !== undefined && body[k] !== '') out[k] = int(body[k], range, k);
    }
    return out;
  }

  const planLimits = (plan) => Object.fromEntries(Object.keys(LIMIT_RANGES).map((k) => [k, plan[k]]));

  const findTarget = (req) => {
    const u = db.findUserById(req.params.id);
    if (!u) throw httpError(404, 'User not found.');
    return u;
  };

  const ownedServer = (u) => {
    if (!u.server || u.server.pending) throw httpError(404, 'This user has no server.');
    return u.server;
  };

  const ignore404 = (p) => p.catch((err) => { if (err.status !== 404) throw err; });

  async function panelServersById() {
    const list = await ptero.listServers();
    return new Map(list.map((s) => [s.id, s]));
  }

  function adminUser(u, live) {
    const s = u.server;
    return {
      id: u.id,
      email: u.email,
      username: u.username,
      createdAt: u.createdAt,
      banned: Boolean(u.banned),
      role: u.role || 'user',
      isAdmin: isAdmin(u),
      envAdmin: isAdmin({ email: u.email, panelAdmin: u.panelAdmin }), // can't be changed here
      linked: !u.passwordHash, // existing panel account, logs in with an API key
      server: s && !s.pending ? {
        id: s.id,
        identifier: s.identifier,
        name: live?.name || s.name,
        createdAt: s.createdAt,
        custom: Boolean(s.custom),
        missing: !live,
        status: live?.status || null,
        suspended: Boolean(live?.suspended),
        limits: live ? { ...live.limits, ...live.featureLimits } : null,
      } : (s?.pending ? { pending: true } : null),
    };
  }

  // ---- overview ------------------------------------------------------------

  r.get('/overview', wrap(async (_req, res) => {
    const users = db.listUsers();
    const [byId, nodes] = await Promise.all([panelServersById(), ptero.listNodes().catch(() => [])]);
    let memory = 0, disk = 0, suspended = 0, custom = 0;
    for (const u of users) {
      const live = u.server && byId.get(u.server.id);
      if (!live) continue;
      memory += live.limits.memory;
      disk += live.limits.disk;
      if (live.suspended) suspended++;
      if (u.server.custom) custom++;
    }
    const plan = getPlan();
    const servers = db.countServers();
    res.json({
      users: users.length,
      banned: users.filter((u) => u.banned).length,
      servers,
      suspended,
      custom,
      allocatedMemory: memory,
      allocatedDisk: disk,
      slotsLeft: plan.maxServers ? Math.max(0, plan.maxServers - servers) : null,
      plan,
      nodes,
    });
  }));

  // ---- plan settings -------------------------------------------------------

  r.get('/settings', wrap(async (_req, res) => {
    const [eggs, locations] = await Promise.all([
      ptero.listEggs().catch(() => []),
      ptero.listLocations().catch(() => []),
    ]);
    res.json({ settings: getPlan(), defaults: DEFAULTS, overridden: Object.keys(db.getSettings()), ranges: LIMIT_RANGES, eggs, locations });
  }));

  r.put('/settings', wrap(async (req, res) => {
    const b = req.body || {};
    const patch = readLimits(b);
    if (b.maxServers !== undefined) patch.maxServers = int(b.maxServers, [0, 1000000], 'Server cap');
    if (b.locationId !== undefined) patch.locationId = int(b.locationId, [1, 1e9], 'Location');
    if (b.eggId !== undefined || b.nestId !== undefined) {
      const eggId = int(b.eggId ?? getPlan().eggId, [1, 1e9], 'Egg');
      const nestId = int(b.nestId ?? getPlan().nestId, [1, 1e9], 'Nest');
      const eggs = await ptero.listEggs();
      if (eggs.length && !eggs.some((e) => e.id === eggId && e.nestId === nestId)) {
        throw httpError(400, `Egg ${eggId} doesn’t exist in nest ${nestId} on your panel.`);
      }
      Object.assign(patch, { eggId, nestId });
    }
    if (b.dockerImage !== undefined) patch.dockerImage = String(b.dockerImage).trim().slice(0, 200);
    if (b.discordUrl !== undefined) {
      const url = String(b.discordUrl).trim();
      if (url && !/^https:\/\/(discord\.gg|(www\.)?discord\.com\/invite)\/[\w-]+\/?$/i.test(url)) {
        throw httpError(400, 'Use a Discord invite link like https://discord.gg/abc123.');
      }
      patch.discordUrl = url;
    }
    if (b.signupsOpen !== undefined) patch.signupsOpen = Boolean(b.signupsOpen);
    if (b.claimsOpen !== undefined) patch.claimsOpen = Boolean(b.claimsOpen);
    db.setSettings(patch);
    res.json({ settings: getPlan() });
  }));

  r.delete('/settings', (_req, res) => {
    db.resetSettings();
    res.json({ settings: getPlan() });
  });

  // Push the current plan limits to existing free servers.
  r.post('/apply-plan', wrap(async (req, res) => {
    const includeCustom = Boolean(req.body?.includeCustom);
    const limits = planLimits(getPlan());
    let updated = 0, skipped = 0;
    const failed = [];
    for (const u of db.listUsers()) {
      const s = u.server;
      if (!s || s.pending) continue;
      if (s.custom && !includeCustom) { skipped++; continue; }
      try {
        await ptero.updateBuild(s.id, limits);
        if (s.custom) db.updateUser(u.id, { server: { ...s, custom: false } });
        updated++;
      } catch (err) {
        failed.push({ username: u.username, error: err.message });
      }
    }
    res.json({ updated, skipped, failed });
  }));

  // ---- users ---------------------------------------------------------------

  r.get('/users', wrap(async (_req, res) => {
    const byId = await panelServersById();
    const users = db.listUsers()
      .map((u) => adminUser(u, u.server && byId.get(u.server.id)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ users });
  }));

  // { banned?: bool, role?: 'admin' | 'user' }
  r.patch('/users/:id', wrap(async (req, res) => {
    const u = findTarget(req);
    const { banned, role } = req.body || {};
    if (u.id === req.user.id && (banned || role === 'user')) throw httpError(400, 'You can’t ban or demote yourself.');

    const patch = {};
    if (role !== undefined) {
      if (!['admin', 'user'].includes(role)) throw httpError(400, 'Unknown role.');
      patch.role = role;
    }
    if (banned !== undefined) {
      patch.banned = Boolean(banned);
      // Banning also suspends their server; unbanning restores it.
      if (u.server && !u.server.pending) {
        await ignore404(patch.banned ? ptero.suspend(u.server.id) : ptero.unsuspend(u.server.id));
      }
    }
    db.updateUser(u.id, patch);
    res.json({ ok: true });
  }));

  // Give a user custom resources, or { reset: true } to put them back on the plan.
  r.put('/users/:id/limits', wrap(async (req, res) => {
    const u = findTarget(req);
    const s = ownedServer(u);
    const reset = Boolean(req.body?.reset);
    const limits = reset ? planLimits(getPlan()) : readLimits(req.body || {});
    if (!Object.keys(limits).length) throw httpError(400, 'Nothing to change.');
    await ptero.updateBuild(s.id, limits);
    db.updateUser(u.id, { server: { ...s, custom: !reset } });
    res.json({ ok: true });
  }));

  r.post('/users/:id/suspend', wrap(async (req, res) => {
    const s = ownedServer(findTarget(req));
    await (req.body?.suspended === false ? ptero.unsuspend(s.id) : ptero.suspend(s.id));
    res.json({ ok: true });
  }));

  // Create a server for a user (ignores the server cap and "claims closed").
  r.post('/users/:id/server', wrap(async (req, res) => {
    const u = findTarget(req);
    if (u.server) throw httpError(409, 'This user already has a server.');
    await createServerFor(u, req.body?.name);
    res.status(201).json({ ok: true });
  }));

  r.delete('/users/:id/server', wrap(async (req, res) => {
    const u = findTarget(req);
    const s = ownedServer(u);
    await ignore404(ptero.deleteServer(s.id));
    db.updateUser(u.id, { server: null });
    res.json({ ok: true });
  }));

  // Deletes the free server and the dashboard account. The panel account is deleted too, but only if the
  // dashboard created it: accounts linked by API key existed before and may own other servers.
  r.delete('/users/:id', wrap(async (req, res) => {
    const u = findTarget(req);
    if (u.id === req.user.id) throw httpError(400, 'You can’t delete your own account here.');
    if (u.server && !u.server.pending) await ignore404(ptero.deleteServer(u.server.id));
    if (u.pteroUserId && u.passwordHash) await ignore404(ptero.deleteUser(u.pteroUserId));
    db.deleteUser(u.id);
    res.json({ ok: true });
  }));

  return r;
};
