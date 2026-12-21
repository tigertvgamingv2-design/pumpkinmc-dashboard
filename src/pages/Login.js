import React, { useEffect, useState } from 'react';
import './Login.css';
import DiscordButton from '../components/DiscordButton';
import { api } from '../services/api';

// mode: 'login' | 'signup' | 'key'
function Login({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [panelUrl, setPanelUrl] = useState('');
  const [discordUrl, setDiscordUrl] = useState('');

  useEffect(() => {
    api.config().then((c) => {
      setPanelUrl(c.panelUrl || '');
      setDiscordUrl(c.discordUrl || '');
    }).catch(() => {});
  }, []);

  const switchTo = (next) => {
    setMode(next);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    try {
      const result =
        mode === 'signup' ? await api.register(email, username, password)
          : mode === 'key' ? await api.loginWithKey(apiKey)
            : await api.login(email, password);
      onLogin(result);
    } catch (err) {
      setError(err.message);
      setIsLoading(false);
    }
  };

  const buttonText = {
    login: ['Log in', 'Logging in...'],
    signup: ['Create account', 'Creating account...'],
    key: ['Log in with API key', 'Checking key...'],
  }[mode];

  return (
    <div className="login-container">
      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-header">
            <h1 className="pumpkin-logo">🎃 PumpkinMC</h1>
            <p className="tagline">
              {mode === 'key' ? 'Log in with your game panel account' : 'Your free 1GB Minecraft server'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="login-form">
            {error && <div className="error-message">{error}</div>}

            {mode === 'key' ? (
              <>
                <div className="key-help">
                  <p>Already have an account on the game panel? Prove it with a client API key:</p>
                  <ol>
                    <li>
                      Open{' '}
                      {panelUrl ? (
                        <a href={`${panelUrl}/account/api`} target="_blank" rel="noopener noreferrer">
                          Account → API Credentials ↗
                        </a>
                      ) : (
                        'Account → API Credentials'
                      )}{' '}
                      on the game panel.
                    </li>
                    <li>Create a key (any description) and copy it.</li>
                    <li>Paste it below. We only use it to check who you are and never save it.</li>
                  </ol>
                </div>
                <div className="form-group">
                  <label htmlFor="apiKey">Client API key</label>
                  <input
                    id="apiKey"
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="ptlc_..."
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                </div>
              </>
            ) : (
              <>
                {mode === 'signup' && (
                  <div className="form-group">
                    <label htmlFor="username">Username</label>
                    <input
                      id="username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Choose your username"
                      autoComplete="username"
                      required
                    />
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="email">Email</label>
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="your@email.com"
                    autoComplete="email"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="password">Password</label>
                  <input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    minLength={mode === 'signup' ? 8 : undefined}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                  />
                </div>
              </>
            )}

            <button type="submit" className="btn btn-primary login-btn" disabled={isLoading}>
              {isLoading ? (
                <>
                  <span className="spinner-small"></span>
                  {buttonText[1]}
                </>
              ) : (
                buttonText[0]
              )}
            </button>
          </form>

          <div className="login-footer">
            {mode === 'key' ? (
              <p>
                No panel account?
                <button type="button" className="toggle-btn" onClick={() => switchTo('signup')}>Sign up</button>
              </p>
            ) : (
              <>
                <p>
                  {mode === 'signup' ? 'Already have an account?' : "Don't have an account?"}
                  <button type="button" className="toggle-btn" onClick={() => switchTo(mode === 'signup' ? 'login' : 'signup')}>
                    {mode === 'signup' ? 'Log in' : 'Sign up'}
                  </button>
                </p>
              </>
            )}
            <div className="login-divider"><span>or</span></div>
            {mode === 'key' ? (
              <button type="button" className="btn btn-secondary key-btn" onClick={() => switchTo('login')}>
                Log in with email &amp; password
              </button>
            ) : (
              <button type="button" className="btn btn-secondary key-btn" onClick={() => switchTo('key')}>
                🔑 Already on the game panel? Log in with API key
              </button>
            )}
            <DiscordButton url={discordUrl} className="full" />
          </div>

          <div className="features">
            <div className="feature-item">
              <span className="feature-icon">⚡</span>
              <span>1GB RAM free</span>
            </div>
            <div className="feature-item">
              <span className="feature-icon">🛡️</span>
              <span>No card needed</span>
            </div>
            <div className="feature-item">
              <span className="feature-icon">🎮</span>
              <span>Ready in a minute</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Login;
