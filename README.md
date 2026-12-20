# PumpkinMC: Free Server Dashboard

Customer portal for pumpkinmc.org. Customers sign up, claim **one free 1 GB Minecraft server**, and manage it (start, stop, restart, live RAM/CPU/disk). The server is created automatically on your Pterodactyl panel.

```
React (src/)  ──/api──▶  Express (server/)  ──API keys──▶  Pterodactyl panel
```

The Pterodactyl keys are admin-level, so they stay on the backend and never reach the browser.

## Run locally

```bash
npm install
npm run dev        # API on :4000 + React on :3000 (proxied). Plain `npm start` runs only the production server.
```

Without `server/.env` it runs in **demo mode** with simulated servers, so you can try the whole flow before you connect a panel.

## Connect your Pterodactyl panel

1. `cp server/.env.example server/.env`
2. In the panel:
   - **Admin → Application API**: create a key with *Read & Write* on Users, Servers, Nests, Locations and Allocations → `PTERO_APP_KEY`.
   - **Account → API Credentials** on a *root admin* account: create a client key → `PTERO_CLIENT_KEY` (used for live stats and power buttons).
   - **Admin → Nests**: note the nest and egg IDs for the server type (e.g. Paper) → `PTERO_NEST_ID`, `PTERO_EGG_ID`.
   - **Admin → Locations**: the location of the node(s) for free servers → `PTERO_LOCATION_ID`. That node needs free allocations (ports).
3. Set `PTERO_URL`, plus a long random `JWT_SECRET`.
4. Optional: `FREE_DISK_MB`, `FREE_CPU_PERCENT`, `FREE_BACKUPS`, `MAX_FREE_SERVERS` (cap total free servers).

## What happens on signup and claim

- **Sign up**: creates a dashboard account *and* a matching Pterodactyl user with the same email and password, so customers can also use the full panel (console, files, SFTP).
- **Claim**: creates a server with 1024 MB RAM, 0 swap, and the egg's default startup/variables, deployed to your location. One per account.
- **Delete**: removes the server from the panel and frees the slot.

## Admin panel

Set `ADMIN_EMAILS` to the email(s) you signed up with, restart, then use **Admin** in the header (or go to `/#admin`).

- **Overview**: users, servers, RAM/storage given out, node capacity, switches to close sign-ups or claims.
- **Users**: search, give a user custom resources, suspend, ban (also suspends their server), make admin, give/delete a server, delete a user (server + panel account + dashboard account).
- **Free plan**: RAM, storage, CPU, swap, backups, databases, ports, egg, location, server cap. Saved live, no restart. "Apply plan to existing servers" pushes it to servers already claimed.

The `.env` values are the defaults; anything changed in the admin panel is stored in `server/data/db.json` and wins.

## Deploying

Deploy as a **Node.js app**, not a static site. The backend has to run, or sign-up returns 404.

| Setting | Value |
|---|---|
| Build command | `npm install && npm run build` |
| Start command | `npm start` (runs `node server/index.js`, which serves the API **and** the built site) |
| Port | whatever the host gives in `PORT` |
| Environment variables | `NODE_ENV=production`, `JWT_SECRET`, `PTERO_URL`, `PTERO_APP_KEY`, `PTERO_CLIENT_KEY`, `PTERO_NEST_ID`, `PTERO_EGG_ID`, `PTERO_LOCATION_ID` (see `server/.env.example`) |

In production the server refuses to start without the Pterodactyl keys, so customers can never claim simulated servers. Accounts are stored in `server/data/db.json`: put that folder on a persistent volume, or a redeploy wipes every account.

## Layout

| Path | What |
|---|---|
| `server/index.js` | API routes, auth, free-plan config |
| `server/pterodactyl.js` | Pterodactyl Application + Client API calls |
| `server/mock.js` | Simulated panel for demo mode |
| `server/db.js` | JSON-file user store |
| `src/pages/` | Login, Dashboard |
| `src/components/` | Header, ServerCard |
| `src/services/api.js` | Frontend API client |
