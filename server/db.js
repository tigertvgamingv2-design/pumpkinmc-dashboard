// Tiny JSON-file store. Fine for a few thousand users; swap for SQLite/Postgres later.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let state = { users: [], settings: {} };

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) state = { users: [], settings: {}, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
}

function save() {
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

load();

module.exports = {
  findUserByEmail: (email) => state.users.find((u) => u.email === email.toLowerCase()),
  findUserByUsername: (name) => state.users.find((u) => u.username.toLowerCase() === name.toLowerCase()),
  findUserById: (id) => state.users.find((u) => u.id === id),
  listUsers: () => state.users,
  insertUser(user) { state.users.push(user); save(); return user; },
  updateUser(id, patch) {
    const u = state.users.find((x) => x.id === id);
    Object.assign(u, patch);
    save();
    return u;
  },
  deleteUser(id) {
    state.users = state.users.filter((u) => u.id !== id);
    save();
  },
  countServers: () => state.users.filter((u) => u.server).length,

  // Admin-editable settings (override the .env defaults).
  getSettings: () => state.settings,
  setSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    save();
    return state.settings;
  },
  resetSettings() {
    state.settings = {};
    save();
  },
};
