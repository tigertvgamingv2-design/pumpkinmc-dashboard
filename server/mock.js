// In-memory stand-in for Pterodactyl so the dashboard works before a panel is wired up.
// Used automatically when PTERO_URL / keys are not set.

const servers = new Map();
let nextId = 1;

const MB = 1024 * 1024;
const rand = (min, max) => min + Math.random() * (max - min);
const notFound = () => Object.assign(new Error('Server not found'), { status: 404 });
const byIdentifier = (identifier) => [...servers.values()].find((x) => x.identifier === identifier);

module.exports = {
  PANEL_URL: '',
  isConfigured: false,

  async findUserByEmail() { return null; },
  async createUser({ email, username }) {
    return { id: nextId++, email, username };
  },

  async createServer({ name, plan, pteroUserId }) {
    const id = nextId++;
    const identifier = Math.random().toString(16).slice(2, 10);
    servers.set(id, {
      id, identifier, name, user: pteroUserId,
      limits: { memory: plan.memory, swap: plan.swap ?? 0, disk: plan.disk, io: plan.io ?? 500, cpu: plan.cpu },
      featureLimits: { databases: plan.databases, backups: plan.backups, allocations: plan.allocations ?? 1 },
      suspended: false,
      state: 'offline',
      installedAt: Date.now() + 8000, // pretend install takes 8s
      startedAt: null,
      port: 25565 + Math.floor(Math.random() * 500),
    });
    return { id, identifier, uuid: `mock-${identifier}`, name };
  },

  async getServer(serverId) {
    const s = servers.get(serverId);
    if (!s) throw notFound();
    return {
      id: s.id,
      identifier: s.identifier,
      uuid: `mock-${s.identifier}`,
      name: s.name,
      status: Date.now() < s.installedAt ? 'installing' : null,
      suspended: s.suspended,
      limits: s.limits,
      address: `play.pumpkinmc.org:${s.port}`,
    };
  },

  async getResources(identifier) {
    const s = byIdentifier(identifier);
    if (!s) throw notFound();
    if (s.state === 'starting' && Date.now() - s.startedAt > 4000) s.state = 'running';
    if (s.state === 'stopping') s.state = 'offline';
    const running = s.state === 'running';
    return {
      state: s.state,
      memoryBytes: running ? rand(0.5, 0.85) * s.limits.memory * MB : 0,
      cpu: running ? rand(8, 45) : 0,
      diskBytes: rand(180, 190) * MB,
      uptimeMs: running ? Date.now() - s.startedAt : 0,
    };
  },

  async power(identifier, signal) {
    const s = byIdentifier(identifier);
    if (!s) throw notFound();
    if (signal === 'start' || signal === 'restart') { s.state = 'starting'; s.startedAt = Date.now(); }
    if (signal === 'stop') s.state = 'stopping';
    if (signal === 'kill') s.state = 'offline';
  },

  async deleteServer(serverId) {
    servers.delete(serverId);
  },

  // Demo: any key starting "ptlc_demo" belongs to a fake panel user; "ptlc_demoadmin" is a root admin.
  async getAccountForKey(key) {
    if (!key.startsWith('ptlc_demo')) return null;
    const admin = key.startsWith('ptlc_demoadmin');
    return admin
      ? { id: 9001, email: 'paneladmin@example.test', username: 'paneladmin', admin: true }
      : { id: 9002, email: 'paneluser@example.test', username: 'paneluser', admin: false };
  },

  // ---- admin ----
  async listServers() {
    return [...servers.values()].map((s) => ({
      id: s.id,
      identifier: s.identifier,
      name: s.name,
      status: Date.now() < s.installedAt ? 'installing' : null,
      suspended: s.suspended,
      user: s.user,
      node: 1,
      limits: s.limits,
      featureLimits: s.featureLimits,
    }));
  },

  async updateBuild(serverId, limits) {
    const s = servers.get(serverId);
    if (!s) throw notFound();
    for (const k of ['memory', 'swap', 'disk', 'io', 'cpu']) if (limits[k] != null) s.limits[k] = limits[k];
    for (const k of ['databases', 'backups', 'allocations']) if (limits[k] != null) s.featureLimits[k] = limits[k];
  },

  async suspend(serverId) {
    const s = servers.get(serverId);
    if (!s) throw notFound();
    s.suspended = true;
    s.state = 'offline';
  },
  async unsuspend(serverId) {
    const s = servers.get(serverId);
    if (!s) throw notFound();
    s.suspended = false;
  },
  async deleteUser() {},

  async listNodes() {
    const all = [...servers.values()];
    return [{
      id: 1, name: 'Demo node', locationId: 1, maintenance: false,
      memory: 32768, memoryOverallocate: 0, disk: 512000, diskOverallocate: 0,
      allocatedMemory: all.reduce((a, s) => a + s.limits.memory, 0),
      allocatedDisk: all.reduce((a, s) => a + s.limits.disk, 0),
    }];
  },
  async listEggs() {
    return [
      { id: 3, nestId: 1, name: 'Paper', nestName: 'Minecraft' },
      { id: 340, nestId: 1, name: 'Pumpkin', nestName: 'Minecraft' },
    ];
  },
  async listLocations() {
    return [{ id: 1, name: 'demo', description: 'Demo location' }];
  },
};
