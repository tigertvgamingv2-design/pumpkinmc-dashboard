import React, { useCallback, useEffect, useRef, useState } from 'react';
import './Dashboard.css';
import Header from '../components/Header';
import ServerCard from '../components/ServerCard';
import { api } from '../services/api';

const POLL_MS = 5000;

function Dashboard({ user, onLogout }) {
  const [config, setConfig] = useState(null);
  const [data, setData] = useState(null); // { server, resources }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [serverName, setServerName] = useState(`${user.username}'s server`);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const res = await api.getServer();
      if (mounted.current) {
        setData(res);
        setError('');
      }
    } catch (err) {
      if (err.status === 401) return onLogout();
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [onLogout]);

  useEffect(() => {
    mounted.current = true;
    api.config().then(setConfig).catch(() => {});
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => {
      mounted.current = false;
      clearInterval(t);
    };
  }, [refresh]);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const claim = (e) => {
    e.preventDefault();
    run(() => api.claimServer(serverName));
  };

  const power = (signal) => run(() => api.power(signal));

  const remove = () => {
    const ok = window.confirm(
      'Delete your server? All worlds, plugins and files will be permanently erased. You can claim a fresh one afterwards.'
    );
    if (ok) run(() => api.deleteServer());
  };

  const plan = config?.plan;
  const server = data?.server;
  const soldOut = config?.slotsLeft === 0;
  const paused = config && !config.claimsOpen;
  const unavailable = soldOut || paused;

  return (
    <div className="dashboard-container">
      <Header user={user} panelUrl={config?.panelUrl} discordUrl={config?.discordUrl} onLogout={onLogout} />

      <main className="dashboard-main">
        <div className="container">
          {config?.mock && (
            <div className="mock-banner">
              Demo mode: no Pterodactyl credentials are set in <code>server/.env</code>, so servers are simulated.
            </div>
          )}

          <div className="welcome-section">
            <div className="welcome-content">
              <h1>Welcome, {user.username}! 🎃</h1>
              <p>
                {server
                  ? 'Your free server is below. Share the address with your friends and start playing.'
                  : 'Claim your free 1GB Minecraft server. It takes about a minute.'}
              </p>
            </div>
          </div>

          {error && <div className="dash-error">{error}</div>}

          <div className="dash-grid">
            <section className="servers-section">
              <div className="section-header">
                <h2>Your server</h2>
              </div>

              {loading ? (
                <div className="empty-state"><div className="spinner center" /></div>
              ) : server ? (
                <ServerCard
                  server={server}
                  resources={data.resources}
                  onPower={power}
                  onDelete={remove}
                  busy={busy}
                />
              ) : data?.pending ? (
                <div className="empty-state">
                  <div className="spinner center" />
                  <h3>Creating your server…</h3>
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-icon">🎮</div>
                  <h3>{paused ? 'Free servers are paused' : soldOut ? 'Free servers are full' : 'Claim your free server'}</h3>
                  <p>
                    {unavailable
                      ? paused
                        ? 'New free servers are paused right now. Check back soon!'
                        : 'All free slots are in use right now. Check back soon!'
                      : 'One free server per account. You can rename it later in the panel.'}
                  </p>
                  {!unavailable && (
                    <form className="claim-form" onSubmit={claim}>
                      <input
                        value={serverName}
                        onChange={(e) => setServerName(e.target.value)}
                        maxLength={40}
                        placeholder="Server name"
                        aria-label="Server name"
                      />
                      <button className="btn btn-primary" type="submit" disabled={busy}>
                        {busy ? 'Claiming…' : 'Claim free server'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </section>

            <aside className="quick-info">
              <div className="info-box">
                <h3>🎃 Free plan</h3>
                <ul>
                  <li><strong>Memory:</strong> {plan ? `${plan.memory / 1024} GB` : '1 GB'}</li>
                  <li><strong>Disk:</strong> {plan ? `${(plan.disk / 1024).toFixed(0)} GB` : '—'}</li>
                  <li><strong>CPU:</strong> {plan ? `${plan.cpu}%` : '—'}</li>
                  <li><strong>Backups:</strong> {plan ? plan.backups : '—'}</li>
                  {plan?.databases > 0 && <li><strong>Databases:</strong> {plan.databases}</li>}
                  <li><strong>Price:</strong> Free</li>
                </ul>
              </div>
              <div className="info-box">
                <h3>🛠️ Full control</h3>
                <p>
                  Your account works on the game panel too. Log in there with the same email and password
                  for the console, file manager, SFTP and backups.
                </p>
                {config?.panelUrl && (
                  <div className="info-buttons">
                    <a href={config.panelUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                      Open game panel ↗
                    </a>
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Dashboard;
