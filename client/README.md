# SandCards Client

Frontend web application for **CS372-Honors-SandCards**, built with React 19, Vite, Tailwind CSS, Socket.IO Client, and PeerJS.

## Live Deployment

* **Production App (Vercel):** <https://cs-372-honors-sand-cards.vercel.app/>

## Scripts

Run these commands inside `client/`:

* `npm install` — Install frontend dependencies
* `npm run dev` — Start the Vite development server (defaults to `http://localhost:5173`)
* `npm run build` — Build the production bundle into `dist/`
* `npm run preview` — Preview the production build locally
* `npm run lint` — Run ESLint across the client codebase
* `npm test` — Run all Vitest tests once (`vitest run`)
* `npm run test:unit` — Run unit tests (`vitest run tests/unit`)
* `npm run test:integration` — Run integration tests (`vitest run tests/integration`)

## Project Layout

* `src/components/` — Core UI and tabletop components:
  * `Lobby.jsx` — Create a new table or join/resume an existing room by code
  * `Room.jsx` — Room container, Socket.IO event wiring, PeerJS audio controls, and host/dealer actions
  * `Table.jsx` — Shared card table surface with drag-and-drop card positioning and flipping
  * `Hand.jsx` — Private player hand view and card play actions
  * `PlayerSeats.jsx` — Seated player list, host/dealer badges, and microphone mute indicators
  * `Card.jsx` — Playing card rendering (`@letele/playing-cards`)
  * `Scoreboard.jsx` — Custom player score tracking (controlled by the designated Dealer)
  * `ActionLog.jsx` — Real-time chronological room activity feed
* `src/App.jsx` & `src/main.jsx` — Application root and entry point
* `src/index.css` — Global and Tailwind CSS styles
* `public/` — Static assets (`favicon.svg`, `icons.svg`)
* `tests/unit/` — Component unit tests (`ActionLog.test.jsx`, `App.test.jsx`, `Card.test.jsx`, `Hand.test.jsx`, `Lobby.test.jsx`, `PlayerSeats.test.jsx`, `Room.test.jsx`, `Scoreboard.test.jsx`, `Table.test.jsx`)
* `tests/integration/` — End-to-end flow tests (`lobby-to-room.test.jsx`, `gameplay-sync.test.jsx`, `dealer-host-scoreboard.test.jsx`)
* `tests/setup.js` — Vitest test environment setup
* `vercel.json` — Vercel SPA routing and deployment configuration