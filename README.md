# CS372-Honors-SandCards

A real-time multiplayer card table web application built with React, Vite, Node.js, Express, Socket.IO, PeerJS, and PostgreSQL (via Prisma). Players can create or join rooms, manage private hands and shared table cards, track scores with host/dealer roles, persist/restore sessions, and use audio chat.

## Live Deployment

* **Frontend (Vercel):** <https://cs-372-honors-sand-cards.vercel.app/>
* **Backend API & Socket Server (Render):** <https://sandcards.onrender.com>

> **Note:** The backend runs on Render's free tier and spins down after 15 minutes of inactivity. The first request or room creation after an idle period may take **30–60 seconds** while the server wakes up.

## Project Structure

* `client/` — React + Vite frontend, UI components, and Vitest unit/integration tests
* `server/` — Node.js + Express + Socket.IO backend, Prisma schema/migrations, and Jest test suite
* `docker-compose.yml` — Local PostgreSQL (`postgres:16-alpine`) and containerized `server` service setup

## Tech Stack

* **Frontend:** React 19, Vite, Tailwind CSS (`@tailwindcss/vite`), Socket.IO Client, PeerJS, `@letele/playing-cards`, Vitest
* **Backend:** Node.js (ES modules), Express, Socket.IO, Prisma ORM, PostgreSQL, Jest, Supertest
* **DevOps & Hosting:** Docker & Docker Compose, Vercel (`client`), Render (`server`)

## Local Development

### 1. Start PostgreSQL (and optionally the Server) with Docker Compose

From the repository root:

```bash
docker compose up -d postgres
```

Or run both PostgreSQL and the containerized server:

```bash
docker compose up --build
```

By default, `docker-compose.yml` starts PostgreSQL on port `5432` (`sandcards` / `sandcards_dev` / `sandcards`) and the server on port `4000` (running `npx prisma migrate deploy && node index.js`).

### 2. Server & Client Setup

* See [`server/README.md`](server/README.md) for backend environment variables (`PORT`, `DATABASE_URL`, `CLIENT_ORIGIN`, `GOOGLE_CLIENT_ID`), Prisma migrations, and Jest tests.
* See [`client/README.md`](client/README.md) for frontend scripts, environment variables (`VITE_GOOGLE_CLIENT_ID` `VITE_SERVER_URL`), and Vitest tests.
## Running Tests

* **Client (Vitest):**

  ```bash
  cd client
  npm test
  ```

* **Server (Jest):**

  ```bash
  cd server
  npm test
  ```

## Subdirectory Guides

* [Client README](client/README.md)
* [Server README](server/README.md)