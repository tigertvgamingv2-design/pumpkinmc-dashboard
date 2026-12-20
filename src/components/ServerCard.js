import React, { useState } from 'react';
import './ServerCard.css';

const MB = 1024 * 1024;

const STATE_BADGE = {
  running: ['success', 'Online'],
  starting: ['warning', 'Starting'],
  stopping: ['warning', 'Stopping'],
  offline: ['error', 'Offline'],
  installing: ['warning', 'Installing'],
  install_failed: ['error', 'Install failed'],
  suspended: ['error', 'Suspended'],
  unknown: ['warning', 'Unreachable'],
};

function formatUptime(ms) {
  if (!ms) return '—';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

function Bar({ label, value, max, unit }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="stat">
      <div className="stat-header">
        <span className="stat-name">{label}</span>
        <span className="stat-amount">
          {Math.round(value)}{unit} / {max}{unit}
        </span>
      </div>
      <div className="progress-bar">
        <div className={`progress-fill ${pct > 85 ? 'warning' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ServerCard({ server, resources, onPower, onDelete, busy }) {
  const [copied, setCopied] = useState(false);

  const state = server.suspended
    ? 'suspended'
    : server.status || resources?.state || 'unknown';
  const [badge, label] = STATE_BADGE[state] || STATE_BADGE.unknown;
  const ready = !server.status && !server.suspended;
  const running = state === 'running' || state === 'starting' || state === 'stopping';

  const copyAddress = async () => {
    if (!server.address) return;
    try {
      await navigator.clipboard.writeText(server.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };

  return (
    <div className="server-card card fade-in" id="server">
      <div className="server-header">
        <div className="server-title">
          <h3>{server.name}</h3>
          <span className={`badge badge-${badge}`}>
            {state === 'installing' || state === 'starting' ? <span className="pulse-dot" /> : null}
            {label}
          </span>
        </div>
        <div className="server-actions">
          <button className="action-btn delete-btn" onClick={onDelete} title="Delete server" disabled={busy}>🗑️</button>
        </div>
      </div>

      {state === 'installing' && (
        <p className="server-note">Setting up your server. This usually takes a minute or two…</p>
      )}
      {state === 'install_failed' && (
        <p className="server-note error">Installation failed. Delete the server and claim it again, or contact support.</p>
      )}
      {state === 'suspended' && (
        <p className="server-note error">This server is suspended. Contact support for details.</p>
      )}

      <div className="server-info">
        <div className="info-row">
          <span className="label">Address</span>
          <button className="address-btn" onClick={copyAddress} disabled={!server.address} title="Copy address">
            {server.address || 'Assigning…'} <span className="copy-hint">{copied ? '✓ copied' : '⧉'}</span>
          </button>
        </div>
        <div className="info-row">
          <span className="label">Uptime</span>
          <span className="value">{formatUptime(resources?.uptimeMs)}</span>
        </div>
      </div>

      <div className="server-stats">
        <Bar label="Memory" value={(resources?.memoryBytes || 0) / MB} max={server.limits.memory} unit=" MB" />
        <Bar label="CPU" value={resources?.cpu || 0} max={server.limits.cpu || 100} unit="%" />
        <Bar label="Disk" value={(resources?.diskBytes || 0) / MB} max={server.limits.disk} unit=" MB" />
      </div>

      <div className="server-actions-full">
        {running ? (
          <>
            <button className="btn btn-secondary small" disabled={!ready || busy} onClick={() => onPower('restart')}>
              ↻ Restart
            </button>
            <button className="btn btn-danger small" disabled={!ready || busy} onClick={() => onPower(state === 'stopping' ? 'kill' : 'stop')}>
              {state === 'stopping' ? '✕ Force kill' : '■ Stop'}
            </button>
          </>
        ) : (
          <button className="btn btn-primary small" disabled={!ready || busy} onClick={() => onPower('start')}>
            ▶ Start
          </button>
        )}
        {server.panelLink && (
          <a className="btn btn-secondary small" href={server.panelLink} target="_blank" rel="noopener noreferrer">
            Console &amp; files ↗
          </a>
        )}
      </div>
    </div>
  );
}

export default ServerCard;
