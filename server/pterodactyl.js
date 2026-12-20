// Thin wrapper around the Pterodactyl Application + Client APIs.
// Application key (ptla_...) — create users/servers. Client key (ptlc_...) from a
// root-admin account — read live resources and send power signals for any server.

const PANEL_URL = (process.env.PTERO_URL || '').replace(/\/+$/, '');
const APP_KEY = process.env.PTERO_APP_KEY || '';
const CLIENT_KEY = process.env.PTERO_CLIENT_KEY || '';

const isConfigured = Boolean(PANEL_URL && APP_KEY && CLIENT_KEY);

class PteroError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request(kind, method, path, body) {
  const key = kind === 'application' ? APP_KEY : CLIENT_KEY;
  const res = await fetch(`${PANEL_URL}/api/${kind}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }

  if (!res.ok) {
    const detail = data?.errors?.map((e) => e.detail).join('; ') || res.statusText;
    throw new PteroError(`Pterodactyl ${method} ${path} failed: ${detail}`, res.status, data);
  }
  return data;
}

const app = (method, path, body) => request('application', method, path, body);
const client = (method, path, body) => request('client', method, path, body);

async function findUserByEmail(email) {
  const data = await app('GET', `/users?filter[email]=${encodeURIComponent(email)}`);
  return data.data.find((u) => u.attributes.email.toLowerCase() === email.toLowerCase())?.attributes || null;
}

async function createUser({ email, username, password }) {
  const data = await app('POST', '/users', {
    email,
    username,
    first_name: username,
    last_name: 'PumpkinMC',
    password,
  });
  return data.attributes;
}

async function getEgg(nestId, eggId) {
  const data = await app('GET', `/nests/${nestId}/eggs/${eggId}?include=variables`);
  return data.attributes;
}

async function createServer({ name, pteroUserId, plan }) {
  const egg = await getEgg(plan.nestId, plan.eggId);
  const environment = {};
  for (const v of egg.relationships?.variables?.data || []) {
    environment[v.attributes.env_variable] = v.attributes.default_value ?? '';
  }

  const data = await app('POST', '/servers', {
    name,
    user: pteroUserId,
    egg: plan.eggId,
    docker_image: plan.dockerImage || egg.docker_image,
    startup: egg.startup,
    environment,
    limits: {
      memory: plan.memory,
      swap: plan.swap ?? 0,
      disk: plan.disk,
      io: plan.io ?? 500,
      cpu: plan.cpu,
    },
    feature_limits: {
      databases: plan.databases,
      backups: plan.backups,
      allocations: plan.allocations ?? 1,
    },
    deploy: {
      locations: [plan.locationId],
      dedicated_ip: false,
      port_range: [],
    },
    start_on_completion: true,
  });
  return data.attributes;
}

async function getServer(serverId) {
  const data = await app('GET', `/servers/${serverId}?include=allocations`);
  const s = data.attributes;
  const alloc = s.relationships?.allocations?.data?.find((a) => a.attributes.id === s.allocation)?.attributes;
  return {
    id: s.id,
    identifier: s.identifier,
    uuid: s.uuid,
    name: s.name,
    status: s.status, // null | 'installing' | 'install_failed' | 'suspended' | 'restoring_backup'
    suspended: s.suspended,
    limits: s.limits,
    address: alloc ? `${alloc.alias || alloc.ip}:${alloc.port}` : null,
  };
}

async function getResources(identifier) {
  const data = await client('GET', `/servers/${identifier}/resources`);
  const a = data.attributes;
  return {
    state: a.current_state, // running | starting | stopping | offline
    memoryBytes: a.resources.memory_bytes,
    cpu: a.resources.cpu_absolute,
    diskBytes: a.resources.disk_bytes,
    uptimeMs: a.resources.uptime,
  };
}

async function power(identifier, signal) {
  await client('POST', `/servers/${identifier}/power`, { signal });
}

async function deleteServer(serverId) {
  await app('DELETE', `/servers/${serverId}`);
}

// Who owns this client API key? Returns the panel account, or null if the key is invalid.
// The key is used for this one request only and never stored.
async function getAccountForKey(key) {
  const res = await fetch(`${PANEL_URL}/api/client/account`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new PteroError(`Pterodactyl account lookup failed (${res.status})`, res.status);
  const a = (await res.json()).attributes;
  return { id: a.id, email: a.email, username: a.username, admin: Boolean(a.admin) };
}

// ---- admin helpers ---------------------------------------------------------

async function listAll(path) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const data = await app('GET', `${path}${sep}per_page=100&page=${page}`);
    out.push(...data.data.map((d) => d.attributes));
    const p = data.meta?.pagination;
    if (!p || p.current_page >= p.total_pages) return out;
  }
}

async function listServers() {
  return (await listAll('/servers')).map((s) => ({
    id: s.id,
    identifier: s.identifier,
    name: s.name,
    status: s.status,
    suspended: s.suspended,
    user: s.user,
    node: s.node,
    limits: s.limits,
    featureLimits: s.feature_limits,
  }));
}

// limits: any of memory, swap, disk, io, cpu, databases, backups, allocations
async function updateBuild(serverId, limits) {
  const { attributes: s } = await app('GET', `/servers/${serverId}`);
  const pick = (k, from) => (limits[k] ?? from[k]);
  await app('PATCH', `/servers/${serverId}/build`, {
    allocation: s.allocation,
    memory: pick('memory', s.limits),
    swap: pick('swap', s.limits),
    disk: pick('disk', s.limits),
    io: pick('io', s.limits),
    cpu: pick('cpu', s.limits),
    threads: s.limits.threads,
    feature_limits: {
      databases: pick('databases', s.feature_limits),
      backups: pick('backups', s.feature_limits),
      allocations: pick('allocations', s.feature_limits),
    },
  });
}

const suspend = (serverId) => app('POST', `/servers/${serverId}/suspend`);
const unsuspend = (serverId) => app('POST', `/servers/${serverId}/unsuspend`);
const deleteUser = (pteroUserId) => app('DELETE', `/users/${pteroUserId}`);

async function listNodes() {
  const nodes = await listAll('/nodes');
  return Promise.all(nodes.map(async (n) => {
    let allocated = n.allocated_resources;
    if (!allocated) {
      try { allocated = (await app('GET', `/nodes/${n.id}`)).attributes.allocated_resources; } catch { /* older panel */ }
    }
    return {
      id: n.id,
      name: n.name,
      locationId: n.location_id,
      maintenance: n.maintenance_mode,
      memory: n.memory,
      memoryOverallocate: n.memory_overallocate,
      disk: n.disk,
      diskOverallocate: n.disk_overallocate,
      allocatedMemory: allocated?.memory ?? null,
      allocatedDisk: allocated?.disk ?? null,
    };
  }));
}

async function listEggs() {
  const nests = await listAll('/nests');
  const out = [];
  for (const nest of nests) {
    for (const e of await listAll(`/nests/${nest.id}/eggs`)) {
      out.push({ id: e.id, nestId: nest.id, name: e.name, nestName: nest.name });
    }
  }
  return out;
}

async function listLocations() {
  return (await listAll('/locations')).map((l) => ({ id: l.id, name: l.short, description: l.long }));
}

module.exports = {
  PANEL_URL,
  isConfigured,
  PteroError,
  findUserByEmail,
  createUser,
  createServer,
  getServer,
  getResources,
  power,
  deleteServer,
  getAccountForKey,
  listServers,
  updateBuild,
  suspend,
  unsuspend,
  deleteUser,
  listNodes,
  listEggs,
  listLocations,
};
