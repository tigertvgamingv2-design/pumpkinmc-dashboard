import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './AdminPanel.css';
import Header from '../components/Header';
import { api } from '../services/api';

// Fields shown when editing a plan or a user's resources.
const LIMIT_FIELDS = [
  { key: 'memory', label: 'RAM', unit: 'MB' },
  { key: 'disk', label: 'Storage', unit: 'MB' },
  { key: 'cpu', label: 'CPU', unit: '%', hint: '100 = 1 core, 0 = unlimited' },
  { key: 'swap', label: 'Swap', unit: 'MB', hint: '-1 = unlimited' },
  { key: 'backups', label: 'Backups', unit: '' },
  { key: 'databases', label: 'Databases', unit: '' },
  { key: 'allocations', label: 'Ports', unit: '' },
  { key: 'io', label: 'Disk I/O weight', unit: '', hint: '10–1000' },
];

const gb = (mb) => (mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

function useAsync(fn, deps) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await fn(), error: '', loading: false });
    } catch (err) {
      setState((s) => ({ ...s, error: err.message, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

function Toast({ toast }) {
  if (!toast) return null;
  return <div className={`admin-toast ${toast.error ? 'error' : ''}`}>{toast.text}</div>;
}

// ---------------------------------------------------------------------------

function Overview({ notify }) {
  const { data, error, loading, reload } = useAsync(() => api.admin.overview(), []);

  const toggle = async (key) => {
    try {
      await api.admin.saveSettings({ [key]: !data.plan[key] });
      notify(`${key === 'signupsOpen' ? 'Sign-ups' : 'Server claims'} ${data.plan[key] ? 'closed' : 'opened'}.`);
      reload();
    } catch (err) { notify(err.message, true); }
  };

  if (loading && !data) return <div className="spinner center" />;
  if (error) return <div className="dash-error">{error}</div>;

  const tiles = [
    ['👥', data.users, 'Users', data.banned ? `${data.banned} banned` : null],
    ['🖥️', data.servers, 'Free servers', data.suspended ? `${data.suspended} suspended` : null],
    ['🧠', gb(data.allocatedMemory), 'RAM given out', data.custom ? `${data.custom} with custom resources` : null],
    ['💾', gb(data.allocatedDisk), 'Storage given out', null],
    ['🎟️', data.slotsLeft ?? '∞', 'Slots left', data.plan.maxServers ? `cap ${data.plan.maxServers}` : 'no cap'],
  ];

  return (
    <>
      <div className="admin-tiles">
        {tiles.map(([icon, value, label, sub]) => (
          <div className="admin-tile" key={label}>
            <span className="admin-tile-icon">{icon}</span>
            <div>
              <div className="admin-tile-value">{value}</div>
              <div className="admin-tile-label">{label}</div>
              {sub && <div className="admin-tile-sub">{sub}</div>}
            </div>
          </div>
        ))}
      </div>

      <div className="admin-grid">
        <section className="admin-card">
          <h3>Switches</h3>
          <label className="switch-row">
            <span>
              <strong>Sign-ups open</strong>
              <small>New people can create accounts.</small>
            </span>
            <input type="checkbox" checked={data.plan.signupsOpen} onChange={() => toggle('signupsOpen')} />
          </label>
          <label className="switch-row">
            <span>
              <strong>Server claims open</strong>
              <small>Users can claim a free server. Admins can still give one.</small>
            </span>
            <input type="checkbox" checked={data.plan.claimsOpen} onChange={() => toggle('claimsOpen')} />
          </label>
        </section>

        <section className="admin-card">
          <h3>Node capacity</h3>
          {!data.nodes.length && <p className="muted">No nodes found.</p>}
          {data.nodes.map((n) => {
            const memMax = n.memory * (1 + (n.memoryOverallocate || 0) / 100);
            const diskMax = n.disk * (1 + (n.diskOverallocate || 0) / 100);
            return (
              <div className="node" key={n.id}>
                <div className="node-head">
                  <strong>{n.name}</strong>
                  {n.maintenance && <span className="badge badge-warning">Maintenance</span>}
                </div>
                <Meter label="RAM" used={n.allocatedMemory} max={memMax} />
                <Meter label="Disk" used={n.allocatedDisk} max={diskMax} />
                {n.allocatedMemory != null && (
                  <p className="muted small">
                    Room for about <strong>{Math.max(0, Math.floor((memMax - n.allocatedMemory) / data.plan.memory))}</strong> more
                    free servers by RAM.
                  </p>
                )}
              </div>
            );
          })}
        </section>
      </div>
    </>
  );
}

function Meter({ label, used, max }) {
  if (used == null) return <div className="muted small">{label}: allocation not reported by this panel version</div>;
  const pct = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div className="stat">
      <div className="stat-header">
        <span className="stat-name">{label}</span>
        <span className="stat-amount">{gb(used)} / {gb(max)} allocated</span>
      </div>
      <div className="progress-bar">
        <div className={`progress-fill ${pct > 85 ? 'warning' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function LimitsForm({ initial, onSubmit, submitLabel, busy, compact }) {
  const [values, setValues] = useState(() => Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, initial?.[f.key] ?? ''])));
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  return (
    <form
      className={`limits-form ${compact ? 'compact' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])));
      }}
    >
      <div className="limits-grid">
        {LIMIT_FIELDS.map((f) => (
          <label key={f.key} className="limit-field">
            <span>{f.label}{f.unit && <em> ({f.unit})</em>}</span>
            <input type="number" value={values[f.key]} onChange={set(f.key)} />
            <small>
              {f.unit === 'MB' && values[f.key] !== '' ? `= ${gb(Number(values[f.key]))}` : f.hint || '\u00a0'}
            </small>
          </label>
        ))}
      </div>
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  );
}

function StatusBadge({ server }) {
  if (!server) return <span className="badge badge-muted">No server</span>;
  if (server.pending) return <span className="badge badge-warning">Creating…</span>;
  if (server.missing) return <span className="badge badge-error">Missing on panel</span>;
  if (server.suspended) return <span className="badge badge-error">Suspended</span>;
  if (server.status === 'installing') return <span className="badge badge-warning">Installing</span>;
  if (server.status === 'install_failed') return <span className="badge badge-error">Install failed</span>;
  return <span className="badge badge-success">Active</span>;
}

function Users({ me, notify }) {
  const { data, error, loading, reload } = useAsync(() => api.admin.users(), []);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(null);

  const users = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.users || []).filter((u) => {
      if (q && !u.username.toLowerCase().includes(q) && !u.email.includes(q)) return false;
      if (filter === 'server') return u.server && !u.server.pending;
      if (filter === 'noserver') return !u.server;
      if (filter === 'custom') return u.server?.custom;
      if (filter === 'banned') return u.banned;
      if (filter === 'admins') return u.isAdmin;
      return true;
    });
  }, [data, query, filter]);

  const act = async (u, fn, message, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(u.id);
    try {
      await fn();
      notify(message);
      setEditing(null);
      await reload();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) return <div className="spinner center" />;
  if (error) return <div className="dash-error">{error}</div>;

  return (
    <section className="admin-card">
      <div className="users-toolbar">
        <input
          className="admin-input"
          placeholder="Search username or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="admin-input" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All users ({data.users.length})</option>
          <option value="server">Has server</option>
          <option value="noserver">No server</option>
          <option value="custom">Custom resources</option>
          <option value="banned">Banned</option>
          <option value="admins">Admins</option>
        </select>
        <button className="btn btn-secondary small" onClick={reload} disabled={loading}>↻ Refresh</button>
      </div>

      {!users.length && <p className="muted">No users match.</p>}

      <div className="user-list">
        {users.map((u) => {
          const s = u.server;
          const hasServer = s && !s.pending && !s.missing;
          const isMe = u.id === me.id;
          return (
            <div className={`user-row ${u.banned ? 'banned' : ''}`} key={u.id}>
              <div className="user-main">
                <div className="user-avatar small">{u.username.charAt(0).toUpperCase()}</div>
                <div className="user-text">
                  <div className="user-name">
                    {u.username}
                    {u.isAdmin && <span className="badge badge-admin">Admin</span>}
                    {u.banned && <span className="badge badge-error">Banned</span>}
                    {u.linked && <span className="badge badge-muted" title="Existing game panel account, logs in with an API key">Panel</span>}
                    {isMe && <span className="muted small"> (you)</span>}
                  </div>
                  <div className="muted small">{u.email} · joined {new Date(u.createdAt).toLocaleDateString()}</div>
                </div>
              </div>

              <div className="user-server">
                <StatusBadge server={s} />
                {s?.limits && (
                  <div className="muted small">
                    {gb(s.limits.memory)} RAM · {gb(s.limits.disk)} disk · {s.limits.cpu || '∞'}% CPU
                    {s.custom && <span className="badge badge-custom">Custom</span>}
                  </div>
                )}
              </div>

              <div className="user-actions">
                {hasServer && (
                  <>
                    <button className="btn btn-secondary small" disabled={busy === u.id}
                      onClick={() => setEditing(editing === u.id ? null : u.id)}>
                      {editing === u.id ? 'Close' : 'Resources'}
                    </button>
                    <button className="btn btn-secondary small" disabled={busy === u.id}
                      onClick={() => act(u, () => api.admin.suspend(u.id, !s.suspended),
                        `${u.username}'s server ${s.suspended ? 'unsuspended' : 'suspended'}.`)}>
                      {s.suspended ? 'Unsuspend' : 'Suspend'}
                    </button>
                  </>
                )}
                {!s && (
                  <button className="btn btn-secondary small" disabled={busy === u.id}
                    onClick={() => act(u, () => api.admin.giveServer(u.id), `Created a server for ${u.username}.`)}>
                    Give server
                  </button>
                )}
                {!isMe && !u.envAdmin && (
                  <button className="btn btn-secondary small" disabled={busy === u.id}
                    onClick={() => act(u, () => api.admin.updateUser(u.id, { role: u.isAdmin ? 'user' : 'admin' }),
                      `${u.username} is ${u.isAdmin ? 'no longer an admin' : 'now an admin'}.`,
                      u.isAdmin ? null : `Make ${u.username} an admin? They'll be able to manage every user and server.`)}>
                    {u.isAdmin ? 'Remove admin' : 'Make admin'}
                  </button>
                )}
                {!isMe && (
                  <button className="btn btn-secondary small" disabled={busy === u.id}
                    onClick={() => act(u, () => api.admin.updateUser(u.id, { banned: !u.banned }),
                      `${u.username} ${u.banned ? 'unbanned' : 'banned'}.`,
                      u.banned ? null : `Ban ${u.username}? They'll be logged out and their server suspended.`)}>
                    {u.banned ? 'Unban' : 'Ban'}
                  </button>
                )}
                {s && !s.pending && (
                  <button className="btn btn-danger small" disabled={busy === u.id}
                    onClick={() => act(u, () => api.admin.deleteServer(u.id), `Deleted ${u.username}'s server.`,
                      `Delete ${u.username}'s server? All their worlds and files are erased permanently.`)}>
                    Delete server
                  </button>
                )}
                {!isMe && (
                  <button className="btn btn-danger small" disabled={busy === u.id}
                    onClick={() => act(u, () => api.admin.deleteUser(u.id), `Deleted ${u.username}.`,
                      u.linked
                        ? `Remove ${u.username} from the dashboard? Their free server is deleted. Their game panel account and any other servers are kept.`
                        : `Delete ${u.username} completely? This removes their server, their panel account and their dashboard account. It can't be undone.`)}>
                    Delete user
                  </button>
                )}
              </div>

              {editing === u.id && hasServer && (
                <div className="user-edit">
                  <p className="muted small">
                    Changes apply to {u.username}'s server right away. A restart may be needed for RAM changes to take effect.
                  </p>
                  <LimitsForm
                    compact
                    initial={s.limits}
                    busy={busy === u.id}
                    submitLabel="Save resources"
                    onSubmit={(limits) => act(u, () => api.admin.setLimits(u.id, limits), `Updated ${u.username}'s resources.`)}
                  />
                  {s.custom && (
                    <button className="btn btn-secondary small" disabled={busy === u.id}
                      onClick={() => act(u, () => api.admin.resetLimits(u.id), `${u.username} is back on the free plan.`)}>
                      Reset to free plan
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function PlanSettings({ notify, onSaved }) {
  const { data, error, loading, reload } = useAsync(() => api.admin.settings(), []);
  const [busy, setBusy] = useState(false);
  const [includeCustom, setIncludeCustom] = useState(false);
  const [placement, setPlacement] = useState(null);
  const [discordUrl, setDiscordUrl] = useState('');

  useEffect(() => {
    if (data) {
      setDiscordUrl(data.settings.discordUrl || '');
      setPlacement({
        egg: `${data.settings.nestId}:${data.settings.eggId}`,
        locationId: data.settings.locationId,
        maxServers: data.settings.maxServers,
        dockerImage: data.settings.dockerImage || '',
      });
    }
  }, [data]);

  const run = async (fn, message) => {
    setBusy(true);
    try {
      const res = await fn();
      notify(typeof message === 'function' ? message(res) : message);
      onSaved();
      await reload();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <div className="spinner center" />;
  if (error) return <div className="dash-error">{error}</div>;

  const eggKnown = data.eggs.some((e) => `${e.nestId}:${e.id}` === placement?.egg);

  return (
    <div className="admin-grid">
      <section className="admin-card wide">
        <h3>Free plan resources</h3>
        <p className="muted">
          What every newly claimed server gets. Existing servers keep their resources until you apply the plan below.
        </p>
        <LimitsForm
          key={JSON.stringify(data.settings)}
          initial={data.settings}
          busy={busy}
          submitLabel="Save plan"
          onSubmit={(limits) => run(() => api.admin.saveSettings(limits), 'Plan saved. New servers will get these resources.')}
        />
      </section>

      <section className="admin-card">
        <h3>Server type & placement</h3>
        {placement && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const [nestId, eggId] = placement.egg.split(':').map(Number);
              run(() => api.admin.saveSettings({
                nestId, eggId,
                locationId: Number(placement.locationId),
                maxServers: Number(placement.maxServers),
                dockerImage: placement.dockerImage,
              }), 'Settings saved.');
            }}
          >
            <label className="limit-field">
              <span>Egg (server software)</span>
              <select className="admin-input" value={placement.egg} onChange={(e) => setPlacement({ ...placement, egg: e.target.value })}>
                {!eggKnown && <option value={placement.egg}>Egg {placement.egg.split(':')[1]} (nest {placement.egg.split(':')[0]})</option>}
                {data.eggs.map((e) => (
                  <option key={`${e.nestId}:${e.id}`} value={`${e.nestId}:${e.id}`}>{e.nestName} → {e.name} (#{e.id})</option>
                ))}
              </select>
            </label>
            <label className="limit-field">
              <span>Location</span>
              <select className="admin-input" value={placement.locationId}
                onChange={(e) => setPlacement({ ...placement, locationId: e.target.value })}>
                {!data.locations.some((l) => l.id === Number(placement.locationId)) && (
                  <option value={placement.locationId}>Location {placement.locationId}</option>
                )}
                {data.locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}{l.description ? ` – ${l.description}` : ''} (#{l.id})</option>
                ))}
              </select>
            </label>
            <label className="limit-field">
              <span>Server cap <em>(0 = no cap)</em></span>
              <input className="admin-input" type="number" min="0" value={placement.maxServers}
                onChange={(e) => setPlacement({ ...placement, maxServers: e.target.value })} />
            </label>
            <label className="limit-field">
              <span>Docker image <em>(blank = egg default)</em></span>
              <input className="admin-input" value={placement.dockerImage}
                onChange={(e) => setPlacement({ ...placement, dockerImage: e.target.value })} />
            </label>
            <button className="btn btn-primary" type="submit" disabled={busy}>Save</button>
          </form>
        )}
      </section>

      <section className="admin-card">
        <h3>Discord</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api.admin.saveSettings({ discordUrl }), 'Discord link saved.');
          }}
        >
          <label className="limit-field">
            <span>Invite link <em>(blank = hide the button)</em></span>
            <input className="admin-input" value={discordUrl} placeholder="https://discord.gg/..."
              onChange={(e) => setDiscordUrl(e.target.value)} />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy}>Save</button>
        </form>
      </section>

      <section className="admin-card">
        <h3>Update existing servers</h3>
        <p className="muted">
          Push the current plan resources to every free server that's already been claimed.
        </p>
        <label className="check-row">
          <input type="checkbox" checked={includeCustom} onChange={(e) => setIncludeCustom(e.target.checked)} />
          Also reset users I gave custom resources
        </label>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => {
            if (!window.confirm('Apply the current plan to all existing free servers?')) return;
            run(() => api.admin.applyPlan(includeCustom), (r) =>
              `Updated ${r.updated} server${r.updated === 1 ? '' : 's'}` +
              (r.skipped ? `, skipped ${r.skipped} custom` : '') +
              (r.failed.length ? `, ${r.failed.length} failed (${r.failed.map((f) => f.username).join(', ')})` : '') + '.');
          }}
        >
          Apply plan to existing servers
        </button>

        <h3 className="spaced">Defaults</h3>
        <p className="muted">
          {data.overridden.length
            ? `You've changed ${data.overridden.length} setting${data.overridden.length === 1 ? '' : 's'} here. Resetting goes back to the values in .env.`
            : 'Everything is using the values from .env.'}
        </p>
        <button className="btn btn-secondary" disabled={busy || !data.overridden.length}
          onClick={() => window.confirm('Reset all plan settings to the .env defaults?') &&
            run(() => api.admin.resetSettings(), 'Settings reset to .env defaults.')}>
          Reset to .env defaults
        </button>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

const TABS = [
  ['overview', 'Overview'],
  ['users', 'Users'],
  ['plan', 'Free plan'],
];

function AdminPanel({ user, onLogout }) {
  const [tab, setTab] = useState('overview');
  const [config, setConfig] = useState(null);
  const [toast, setToast] = useState(null);

  const loadConfig = useCallback(() => { api.config().then(setConfig).catch(() => {}); }, []);
  useEffect(() => { loadConfig(); }, [loadConfig]);

  const notify = useCallback((text, error = false) => {
    setToast({ text, error });
    clearTimeout(notify.t);
    notify.t = setTimeout(() => setToast(null), 4000);
  }, []);

  return (
    <div className="dashboard-container">
      <Header user={user} panelUrl={config?.panelUrl} discordUrl={config?.discordUrl} onLogout={onLogout} active="admin" />
      <main className="dashboard-main">
        <div className="container">
          <div className="admin-head">
            <h1>Admin</h1>
            <div className="admin-tabs" role="tablist">
              {TABS.map(([key, label]) => (
                <button key={key} role="tab" aria-selected={tab === key}
                  className={`admin-tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {tab === 'overview' && <Overview notify={notify} />}
          {tab === 'users' && <Users me={user} notify={notify} />}
          {tab === 'plan' && <PlanSettings notify={notify} onSaved={loadConfig} />}
        </div>
      </main>
      <Toast toast={toast} />
    </div>
  );
}

export default AdminPanel;
