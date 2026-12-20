// In-memory stand-in for Pterodactyl so the dashboard works before a panel is wired up.
// Used automatically when PTERO_URL / keys are not set.

const servers = new Map();
let nextId = 1;

const MB = 1024 * 1024;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

module.exports = {
  PANEL_URL: '',
  isConfigured: false,

  async findUserByEmail() { return null; },
  async createUser({ email, username }) {
    return { id: nextId++, email, username };
  },

  async createServer({ name, plan }) {
    const id = nextId++;
    const identifier = Math.random().toString(16).slice(2, 10);
    servers.set(id, {
      id, identifier, name, plan,
      state: 'offline',
      installedAt: Date.now() + 8000, // pretend install takes 8s
      startedAt: null,
      port: 25565 + Math.floor(Math.random() * 500),
    });
    return { id, identifier, uuid: `mock-${identifier}`, name };
  },

  async getServer(serverId) {
    const s = servers.get(serverId);
    if (!s) throw Object.assign(new Error('Server not found'), { status: 404 });
    return {
      id: s.id,
      identifier: s.identifier,
      uuid: `mock-${s.identifier}`,
      name: s.name,
      status: Date.now() < s.installedAt ? 'installing' : null,
      suspended: false,
      limits: { memory: s.plan.memory, disk: s.plan.disk, cpu: s.plan.cpu },
      address: `play.pumpkinmc.org:${s.port}`,
    };
  },

  async getResources(identifier) {
    const s = [...servers.values()].find((x) => x.identifier === identifier);
    if (!s) throw Object.assign(new Error('Server not found'), { status: 404 });
    if (s.state === 'starting' && Date.now() - s.startedAt > 4000) s.state = 'running';
    if (s.state === 'stopping') s.state = 'offline';
    const running = s.state === 'running';
    return {
      state: s.state,
      memoryBytes: running ? rand(550, 900) * MB : 0,
      cpu: running ? rand(8, 45) : 0,
      diskBytes: rand(180, 190) * MB,
      uptimeMs: running ? Date.now() - s.startedAt : 0,
    };
  },

  async power(identifier, signal) {
    const s = [...servers.values()].find((x) => x.identifier === identifier);
    if (!s) throw Object.assign(new Error('Server not found'), { status: 404 });
    if (signal === 'start' || signal === 'restart') { s.state = 'starting'; s.startedAt = Date.now(); }
    if (signal === 'stop') s.state = 'stopping';
    if (signal === 'kill') s.state = 'offline';
  },

  async deleteServer(serverId) {
    servers.delete(serverId);
  },
};
