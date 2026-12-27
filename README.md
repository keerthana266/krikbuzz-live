# Krikbuzz Live · Real-Time Cricket Match Centre with AI

A mobile-first, real-time cricket match centre engineered for sub-second ball fan-out, ordered WebSocket reconnect replay, live over predictions with automatic scoring, AI-moderated fan chat, data-grounded "Ask the match" Q&A, and offline-capable PWA scorecard.

---

## Features Implemented

### Mandatory Requirements (M1–M7)
- **M1 Auth & Roles**: Secure signup/login using `scrypt` password hashing (random 16-byte salt + `timingSafeEqual`) and signed HS256 JWT Bearer tokens. Public signup always assigns role `fan`; `admin` role is strictly enforced on the server for `POST /api/matches/:id/simulate`.
- **M2 Live Feed & Accurate Scoreboard**: Every delivery is persisted atomically inside SQLite (`node:sqlite` WAL mode) with a strictly increasing integer `seq`. Exact scoreboard calculation handles legal balls only for overs (`floor(legal/6).(legal%6)`), run rate, wides, no-balls, byes, leg-byes, strike rotation, wickets, fall of wickets, batting & bowling tables, and partnership.
- **M3 Realtime + Reconnect Replay**: Native `ws` WebSocket hub fans out every delivery immediately (<10 ms typical, well under 1 s SLA for 50+ concurrent clients). Reconnecting clients connect with `/ws?matchId=<id>&since=<lastSeq>` and receive **every missed ball in strict ascending `seq` order before live deliveries**, with zero gaps or duplicates.
- **M4 Predictions & Leaderboard**: Fans predict the next over's runs bucket (`0-5`, `6-10`, `11+`). Over locks automatically once the first ball of that over is bowled (`HTTP 409`). One prediction per user per over enforced by database `UNIQUE` constraint. Scored immediately after the over completes: **10 pts** exact, **3 pts** adjacent bucket, **0 pts** miss, updating the live leaderboard over WebSocket.
- **M5 Fan Chat**: Real-time chat per match with a sliding-window rate limiter (**5 messages per 10 seconds** → `HTTP 429`) and AI + heuristic safety moderation blocking abusive/hateful/threatening messages (`HTTP 422`).
- **M6 AI Features**:
  - **(a) Non-blocking Ball Commentary**: One-line commentary generated from the ball JSON only, executed asynchronously *after* persistence and broadcast so the LLM never delays the live feed.
  - **(b) Grounded "Ask the Match"**: Answers strictly from a computed authoritative JSON fact sheet derived from stored deliveries. Supports Gemini, Groq, or OpenRouter APIs with a **numeric hallucination guardrail** plus a deterministic grounded fallback engine. Refuses unanswerable questions (e.g., weather, predictions, personal life) cleanly.
- **M7 Product Quality**: Mobile-first responsive dark stadium UI, desktop dual-column dashboard, loading skeletons, empty states, error banners, offline fallback notice, tabular numerals, `aria-live` score announcements, keyboard-accessible modal & tabs.

### Good to Have (G1–G2)
- **G1 Horizontal WS Scaling with Redis Pub/Sub**: Set `REDIS_URL=redis://...` to synchronize WebSocket broadcasts across multiple API instances (`docker-compose.yml` spins up `api-1`, `api-2`, and `redis`).
- **G2 AI Innings Summary**: Automatically generates and broadcasts a headline + **3 grounded highlights** when each innings finishes.

### Bonus Features (+30)
- **PWA Offline Scorecard**: Installable web app (`manifest.webmanifest`) with Service Worker (`sw.js`) caching the app shell and latest scorecard snapshot so fans can view the scorecard offline.
- **Wicket Push Notifications**: Toggleable Browser Notification API alerts + subtle Web Audio chime on every wicket.
- **Voice "Ask the Match"**: One-tap microphone button powered by Web Speech API (`en-IN` locale) with graceful fallback messaging.

---

## Quick Start (Zero External Services Required)

Requires **Node.js 22+** (uses built-in `node:sqlite`, zero native compilation needed).

```bash
cd krikbuzz-live
npm run install:all
npm run build
npm start
```

Open **http://localhost:4000**.

### Development Mode (Hot Reload)
```bash
# Terminal 1 (API + WS + Simulator on :4000)
npm run dev:server

# Terminal 2 (Vite React Client on :5173, proxying /api and /ws)
npm run dev:client
```

### Seeded Accounts
| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@krikbuzz.live` | `admin123` |
| Fan | `fan@krikbuzz.live` | `fan123` |

### Optional Environment Variables (`.env`)
Copy `.env.example` to `.env` to enable:
- `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` (auto-selects first configured LLM; defaults to deterministic grounded engine if none set)
- `REDIS_URL` (enables Redis pub/sub for multi-instance WS scaling)
- `SIM_INTERVAL_MS` (default `2500` ms per ball, capped at `<= 3000` ms)
- `DEMO_OVERS` (default `6` overs per innings so fans regularly see over scoring, innings summaries, and finishes)

---

## Required API & WebSocket Contract

| Method / Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | Lists matches including always-live `demo` match |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` every ball after `seq`, ordered ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams live `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked prediction leaderboard |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` (5 msgs/10s → `429`, abuse → `422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, refused }` |
| `POST /api/matches/:id/simulate` | Bearer (`admin`) | Admin-only simulation trigger (`401`/`403` enforced) |

---

## Verification & Tests

```bash
# 1. Unit tests (scoreboard math, overs/legal balls, prediction scoring, rate limit, moderation, grounding)
npm test

# 2. Full API + WebSocket contract tests (runs on isolated in-memory DB)
npm run test:contract

# 3. 50-client concurrent WebSocket latency test (requires server running on :4000)
npm start        # in terminal 1
npm run test:load # in terminal 2 — asserts all 50 clients receive ball within 1,000 ms
```

### Multi-Instance Scaling with Redis (G1)
```bash
docker compose up --build
```
Starts `redis`, `api-1` (`:4001`, simulator enabled), and `api-2` (`:4002`, simulator disabled) synchronized over Redis pub/sub channel `krikbuzz:match:*`.

---

## Architecture Walkthrough Notes

### 1. How a reconnecting fan gets every missed ball without gaps or duplicates
Each ball receives a strictly increasing integer `seq` assigned atomically inside a SQLite transaction (`BEGIN IMMEDIATE`). The client tracks `lastSeqRef` on every ball frame and automatically reconnects to `/ws?matchId=<id>&since=<lastSeq>`.
On the server (`server/src/wsHub.js`):
1. The socket subscribes to the pub/sub bus **first** and starts buffering any concurrent live events in `client.pendingLive[]` (`client.replaying = true`).
2. It queries SQLite for `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and replays them in order, updating `client.lastSentSeq`.
3. It sends `replay_complete` with the current authoritative scoreboard snapshot.
4. It drains `pendingLive[]`, skipping any ball with `event.seq <= client.lastSentSeq`.
5. Finally, it flips `client.replaying = false` to stream live frames directly.

This eliminates the classic replay-to-live race window: no ball can slip between the SQL read and the pub/sub subscription, and no ball is delivered twice.

### 2. How we stop the AI from inventing stats
- For **ball commentary**: the LLM prompt receives ONLY the single ball JSON (`runsOffBat`, `extras`, `batsman`, `bowler`, `scoreAfterBall`), runs asynchronously after live broadcast, and falls back to template commentary if the LLM fails or times out.
- For **"Ask the match"**:
  1. We compute an authoritative **Grounding Fact Sheet** JSON directly from persisted deliveries (`buildGroundingFactSheet`).
  2. The LLM is instructed at `temperature: 0` to answer solely from `MATCH_DATA` and refuse out-of-scope questions.
  3. **Post-generation numeric guardrail** (`hasHallucinatedNumbers`) parses every numeric token in the LLM's reply and verifies it exists in the fact sheet. Any invented number automatically triggers fallback to our deterministic grounded query resolver, which also cleanly refuses unanswerable questions (weather, tickets, predictions, personal life).

### 3. What breaks first at 100,000 concurrent fans (and how to fix it)
1. **Single-process SQLite & Node event loop**: At 100k WebSocket connections, one Node instance hits file descriptor limits, RAM (~50–150 KB/socket = 5–15 GB), and event-loop serialization lag during JSON broadcast fan-out. *Fix*: Replace SQLite with PostgreSQL (+ read replicas), run a fleet of stateless WS edge nodes (e.g., 20–40 pods behind L4/L7 LB with epoll/uWebSockets.js), and distribute broadcasts via Redis Cluster / Kafka fan-out tree.
2. **Duplicate serialization & O(N) send loop**: Serializing JSON per client wastes CPU; serialize once per ball buffer and send the pre-encoded Buffer (or use `ws` `perMessageDeflate: false` at scale + CDN/SSE fan-out for read-only scoreboards).
3. **Reconnect thundering herd**: If a brief network blip drops 100k mobile fans simultaneously, replaying from DB on every `/ws?since=` request slams PostgreSQL. *Fix*: Add jittered exponential backoff on client reconnects, serve recent ball windows (e.g. last 200 balls) from an in-memory ring buffer / Redis Stream, and cache immutable `balls?since=` pages on CDN/Redis.
4. **LLM API rate limits & cost**: Chat moderation and Ask-the-match hit external LLM quotas quickly. *Fix*: Keep fast local heuristic moderation in front of LLM calls, cache common "Ask the match" answers keyed by `(matchId, lastSeq, normalizedQuestion)` for a few seconds, and rate-limit per user/IP.
5. **Hot-row contention on predictions/leaderboard**: Recomputing leaderboard aggregates from raw `predictions` rows on every over completion becomes slow with 100k fans. *Fix*: Maintain sorted sets (`ZINCRBY` / `ZREVRANGE`) in Redis for O(log N) live leaderboard updates, persisting to Postgres asynchronously.
