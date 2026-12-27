# Krikbuzz Live — Real-Time Cricket Match Centre with AI

A mobile-first, broadcast-grade real-time cricket match centre featuring sub-second WebSocket fan-out, gap-free reconnect replay, over-by-over predictions with live leaderboard, AI-moderated fan chat, non-blocking ball-by-ball AI commentary, strictly grounded **Ask the Match** Q&A (with Voice support), PWA offline scorecard caching, and browser wicket notifications.

## Quick Start (Local)

Prerequisites: **Node.js 20+**, **MongoDB** running locally (`mongodb://127.0.0.1:27017`).

```bash
# 1. Install dependencies
npm install
npm --prefix server install
npm --prefix client install

# 2. Configure server env (optional — works out of the box with local defaults + AI fallback)
cp server/.env.example server/.env

# 3. Start backend + frontend together
npm run dev
```

- **Web App:** http://localhost:5173
- **API & WebSocket:** http://localhost:4000 (`ws://localhost:4000/ws?matchId=demo&since=0`)
- **Demo Accounts (seeded automatically):**
  - **Admin:** `admin@krikbuzz.live` / `admin123` (unlocks `/admin` simulator console & `POST /api/matches/:id/simulate`)
  - **Fan:** `rohan@krikbuzz.live` / `fan1234` (or sign up a new fan account)

## Multi-Instance Scaling with Redis Pub/Sub (G1)

```bash
docker compose up --build
```

Runs MongoDB, Redis, and **2 API/WebSocket instances** (`localhost:4001` and `localhost:4002`) connected via Redis Pub/Sub so a ball bowled on `api-1` broadcasts instantaneously to fans connected to `api-2`.

## Testing & Verification

```bash
# Build server + client
npm run build

# Unit tests (scorecard, extras, predictions, rate limiter, moderation, AI guardrails)
npm test

# Full contract + 50-client WS fan-out (<1s) + reconnect replay test (against running server)
npm run test:load
```

## API & WebSocket Contract

| Endpoint | Method / Auth | Notes |
| :--- | :--- | :--- |
| `/api/health` | `GET` | `{ "status": "ok" }` |
| `/api/auth/signup` | `POST` | `{ email, password, name }` → `{ token, user }` (role always `fan`) |
| `/api/auth/login` | `POST` | `{ email, password }` → `{ token, user }` |
| `/api/matches` | `GET` | Match list with computed live scoreboards |
| `/api/matches/:id/balls?since=<seq>` | `GET` | `{ balls: [...] }` strictly after `seq`, ascending |
| `/ws?matchId=<id>&since=<seq>` | `WS` | Replays missed balls in order before streaming live `{ type: "ball", seq, ... }` |
| `/api/matches/:id/predictions` | `POST` (Bearer) | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); locks at over start, 1 per fan/over (`409`) |
| `/api/matches/:id/leaderboard` | `GET` | Ranked leaderboard (`+10` exact, `+3` adjacent) |
| `/api/matches/:id/chat` | `POST` (Bearer) | `{ text }`; rate-limit `5/10s` (`429`), AI moderation (`422`) |
| `/api/matches/:id/ask` | `POST` | `{ question }` → grounded `{ answer, grounded, refused, seqRange }` |
| `/api/matches/:id/simulate` | `POST` (Admin) | Advances match by 1 ball (`401`/`403` for non-admins) |

## Architecture & Walkthrough Answers

1. **How does a reconnecting fan get every missed ball without gaps or duplicates?**
   The client tracks `lastSeq` and reconnects to `/ws?matchId=demo&since=<lastSeq>`. The server places the socket into a **replaying buffer**, queries MongoDB for `{ matchId, seq: { $gt: lastSeq } }` sorted ascending, sends all missed balls in order, flushes any live balls buffered during replay (deduplicated by `seq`), and then switches the socket to live fan-out.
2. **How do we stop the AI from inventing stats?**
   The backend computes exact batting, bowling, extras, powerplay, fall-of-wickets, and run-rate aggregates deterministically from stored MongoDB balls first. Only that JSON facts payload is sent to the LLM. Every numeric value in the LLM response is post-checked against the allowed facts set — if any unverified number appears or the question is out of scope, the API falls back to a verified deterministic answer or safe refusal.
3. **What breaks first at 100,000 fans?**
   Single-process WebSocket memory/event-loop fan-out and reconnect storms hammering MongoDB for replay queries. Scaling path: horizontally scaled WS gateways using Redis Pub/Sub (included in `docker-compose.yml`), a hot Redis/in-memory ring buffer for recent balls instead of querying MongoDB per reconnect, read replicas for leaderboard/scorecard queries, and pre-serialized JSON frame fan-out (`JSON.stringify` once per ball).
