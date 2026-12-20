const TOKEN_KEY = 'pumpkinmc_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

async function request(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Can’t reach PumpkinMC right now. Check your connection.');
  }
  if (!(res.headers.get('content-type') || '').includes('application/json')) {
    // Got HTML (or nothing) back: the site is served as static files and the Node backend isn't running.
    throw new Error('The PumpkinMC backend isn’t running on this site. Ask the admin to start the Node.js app.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  config: () => request('GET', '/config'),
  me: () => request('GET', '/me'),
  login: (email, password) => request('POST', '/login', { email, password }),
  register: (email, username, password) => request('POST', '/register', { email, username, password }),
  getServer: () => request('GET', '/server'),
  claimServer: (name) => request('POST', '/server', { name }),
  power: (signal) => request('POST', '/server/power', { signal }),
  deleteServer: () => request('DELETE', '/server'),
};
