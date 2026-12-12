# SandCards Server

Backend REST API and real-time Socket.IO server for **CS372-Honors-SandCards**, built with Node.js, Express, Socket.IO, and Prisma ORM with PostgreSQL.

## Live Deployment

* **Connected Backend (Render):** <https://sandcards.onrender.com>
* **Health Check Endpoint (Render):** <https://sandcards.onrender.com/api/health>

> **Note:** Hosted on Render's free tier—instances spin down after 15 minutes of inactivity and may take **30–60 seconds** to wake up on the first request.

## Scripts

Run these commands inside `server/`:

* `npm install` — Install backend dependencies
* `npm run dev` — Start the development server with `nodemon` (`nodemon index.js`)
* `npm start` — Start the production server (`node index.js`)
* `npm test` — Run the Jest test suite (`cross-env NODE_OPTIONS=--experimental-vm-modules jest`)

## Environment Variables

Copy `.env.example` to `.env` (keep `.env` out of Git):

```env
PORT=4000
CLIENT_ORIGIN=http://localhost:5173
DATABASE_URL="postgresql://sandcards:sandcards_dev@localhost:5432/sandcards"
GOOGLE_CLIENT_ID=
```

* `PORT` — HTTP & WebSocket server listening port (defaults to 4000 in index.js and docker-compose.yml)
* `CLIENT_ORIGIN` — Comma-separated list of allowed frontend origins for Express and Socket.IO CORS (defaults to http://localhost:5173; https://sandcards*.vercel.app origins are also permitted in index.js)
* `DATABASE_URL` — PostgreSQL connection string used by Prisma for room and session persistence
* `GOOGLE_CLIENT_ID` — Google OAuth 2.0 Web application Client ID used by google-auth-library to verify Google ID tokens on the server

## Database & Prisma

Database schema and SQL migrations live under `prisma/`. To apply migrations and generate the Prisma client:

```bash
npx prisma migrate deploy
npx prisma generate
```

## API & Real-Time Events

### HTTP Endpoints

* `GET /api/health` — Health check returning `{"status": "ok"}`
* `POST /api/rooms/create` — Create a new room session in PostgreSQL and in-memory state, returning `roomCode` and `hostKey`
* `GET /api/rooms/:roomId` — Fetch an active room or restore a saved room snapshot from PostgreSQL

### Socket.IO Events

* **Room & Audio:** `join_room`, `leave_room`, `register_peer`, `toggle_mic`
* **Gameplay:** `shuffle_deck`, `deal_cards`, `draw_card`, `play_card`, `move_card`, `flip_card`, `pickup_card`, `reset_game`
* **Host & Dealer Controls:** `assign_dealer`, `kick_player`, `update_score`, `save_session`

## Project Layout

* `index.js` — Express server, CORS configuration, REST endpoints, and Socket.IO event handlers
* `gameLogic.js` — Deck creation, shuffling, dealing, drawing, table card positioning/flipping, and state helpers
* `routes/` — Modular route files (`api.js`, `rooms.js`)
* `prisma/` — `schema.prisma` and `migrations/`
* `tests/` — Unit and integration test suites (`gameLogic.test.js`, `integration.test.js`)
* `Dockerfile` — Container image definition for Docker Compose and Render deployment