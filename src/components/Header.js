import React from 'react';
import './Header.css';
import DiscordButton from './DiscordButton';

function Header({ user, panelUrl, discordUrl, onLogout, active = 'server' }) {
  return (
    <header className="dashboard-header">
      <div className="container header-container">
        <div className="header-left">
          <div className="logo">
            <span className="logo-emoji">🎃</span>
            <span className="logo-text">PumpkinMC</span>
          </div>
        </div>

        <nav className="header-nav">
          <ul className="nav-links">
            <li><a href="#/" className={active === 'server' ? 'active' : ''}>My server</a></li>
            {user.isAdmin && (
              <li><a href="#admin" className={active === 'admin' ? 'active' : ''}>Admin</a></li>
            )}
            {panelUrl && (
              <li><a href={panelUrl} target="_blank" rel="noopener noreferrer">Game panel ↗</a></li>
            )}
          </ul>
        </nav>

        <div className="header-right">
          <DiscordButton url={discordUrl} />
          <div className="user-info">
            <div className="user-avatar">{user.username.charAt(0).toUpperCase()}</div>
            <span className="user-email">{user.email}</span>
          </div>
          <button className="btn btn-secondary logout-btn" onClick={onLogout}>
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}

export default Header;
