# PRODUCTION_PLAN.md — MediQ Production Readiness Roadmap

Audit date: 2026-11-16. Audited commit: `4129050`.
Audience: coding agents executing one ticket per session. Read `AGENTS.md` first; its rules apply to every ticket.

---

## 0. How to execute this plan

1. Work tickets strictly in order (`TASK-1.1` → `TASK-4.11`). Never skip. `Depends on` lists hard prerequisites.
2. One commit per ticket (`TASK-x.y: <title>`). Execute multiple tickets in one session when explicitly instructed by the user.
3. Before editing, read every file under **Target Files**. If anything in the ticket's **Stop Condition** is true, stop and report; do not improvise.
4. Edit only the files listed. Install only the dependencies listed, with the exact command.
5. Finish by running the ticket's **Verification** and then the full suite (`npm test` from repo root, once TASK-1.1 exists). Paste real output in your report.
6. Global stop conditions (apply to every ticket):
   - A target file marked *modify* does not exist, or a file marked *create* already exists.
   - `npm install` resolves a different **major** version than the one named in the ticket.
   - A test that passed before your change now fails and the fix is outside your target files.
   - You would need to change something listed under "Do Not Touch / Do Not Break" in `AGENTS.md`.

Interfaces below use TypeScript notation as **documentation only**. The repo is JavaScript: implement them as Zod schemas + JSDoc.

---

## 1. Audit summary (why these tickets exist)

### 1.1 Current architecture

`React client → REST (/api/queue/*) → queueController → queueService → Mongoose (Token, QueueState) → delete Redis cache key → controller re-reads snapshot → io.to(doctorId).emit('queue:state_updated', snapshot)`.

- MongoDB is the source of truth. Redis is only a 60 s cache of the computed snapshot (`queue:state:{doctorId}`).
- Sockets are subscribe-only (`join_doctor_room`, `leave_doctor_room`). All mutations are REST.
- ETA = `tokensAhead × WMA + remaining time of the active consultation`, WMA weights `[0.1, 0.2, 0.3, 0.4]`.

### 1.2 Gap register (evidence → ticket)

| # | Sev | Gap | Evidence | Fixed by |
|---|---|---|---|---|
| G1 | Critical | No authentication or authorization on any REST route or socket room | `server/src/routes/queueRoutes.js:6-13`, `server/src/sockets/queueSocket.js:8-10` | 2.2, 2.4, 2.6 |
| G2 | Critical | Full names + phone numbers of every patient (including all completed tokens of all days) sent to any anonymous caller/room member | `queueService.js:59-62,96-99`, `queueController.js:9`, `PatientMobileView.jsx:52-56`, `SocketContext.jsx:75,87` | 2.5, 2.6, 2.7 |
| G3 | Critical | Mongo operator injection: `doctorId`/`tokenId` from `req.body` flow unvalidated into `findOne` | `queueController.js:62,115`, `queueService.js:162,258-261` | 1.4 |
| G4 | Critical | `callNextPatient` is read-then-write across 3 documents; concurrent calls double-complete, double-push durations, or call the same patient twice | `queueService.js:181-227` | 1.7, 1.8 |
| G5 | Critical | No state machine: `checkInToken` blocks only `COMPLETED` (pulls a patient out of `IN_CONSULTATION`), `skipPatient` accepts any status (a `COMPLETED` token can be skipped, then "Recalled" into the queue) | `queueService.js:169-175,257-268` | 1.5, 1.8 |
| G6 | Critical | Tokens have no date field. Yesterday's `BOOKED` tokens stay in today's queue; token numbers restart daily so `{doctorId, tokenNumber}` lookups are ambiguous | `models/Token.js:3-56`, `queueService.js:44-68,162` | 1.6 |
| G7 | Critical | Silent fallback to in-memory Mongo/Redis in production (total data loss on restart); both fallbacks are `devDependencies` imported statically, so `npm ci --omit=dev` crashes at import | `config/db.js:2,16-21`, `config/redis.js:2,50-56` | 1.1, 1.2 |
| G8 | High | Client never re-joins its room after a reconnect; UI shows "Live WebSocket" while frozen. Gives up forever after 10 attempts | `SocketContext.jsx:19-22,24-28,67-72` | 1.11 |
| G9 | High | Snapshots have no version; concurrent broadcasts can arrive out of order. Cache can be repopulated with a pre-mutation read and then broadcast | `queueController.js:6-22`, `queueService.js:19-23,103-108` | 1.9, 1.11 |
| G10 | High | Cached snapshot bakes in ETAs/elapsed time, served stale for up to 60 s; no periodic ETA refresh | `queueService.js:72-77,105` | 1.9, 3.7 |
| G11 | High | Queue pause enforced only by a disabled button; server calls next while `PAUSED` | `ControlBar.jsx:17`, `queueService.js:181-200` | 1.8 |
| G12 | High | `callNextPatient` calls `BOOKED` patients who have not arrived, and silently auto-completes the current consultation | `queueService.js:190-215` | 1.8 |
| G13 | High | No unique index on token number; no idempotency on booking (retries create duplicates) | `models/Token.js:54`, `queueService.js:125-159` | 1.6, 1.12 |
| G14 | High | `checkInToken` invalidates the cache key of the request's `doctorId`, not the token's; lookup by `tokenId` ignores `doctorId` | `queueService.js:162,177` | 1.8 |
| G15 | High | `GET /state/:doctorId` creates a `QueueState` for any string (unauthenticated write; E11000 race on first load) | `queueService.js:31-41` | 1.9, 3.3 |
| G16 | High | No CALLED state, no no-show grace period, no requeue limit; "Recall" jumps to the front | `queueService.js:257-279`, `QueueTable.jsx:129-135` | 1.8, 3.2 |
| G17 | High | No doctor/department model, no doctor-offline handling, no transfer; names/rooms hard-coded in client | `ClinicDesk.jsx:31-32`, `Header.jsx:77-78`, `DynamicEtaDisplay.jsx:22` | 3.3–3.6 |
| G18 | Medium | ETA counts absent patients, goes to 0 on overrun, ignores pauses; WMA polluted by auto-complete outliers and 1-minute floor | `etaEngine.js:51-77`, `queueService.js:205-214,237` | 3.7 |
| G19 | Medium | `toggle-pause` is a non-idempotent read-modify-write toggle | `queueService.js:292-310` | 1.8 |
| G20 | Medium | CORS `*` on Express and Socket.io; `CLIENT_URL` read but unused; no helmet, no rate limiting | `server.js:16-25` | 2.1, 2.8 |
| G21 | Medium | `/health` is static (OK while Mongo is down); startup failure does not exit; no graceful shutdown | `server.js:34-36,53-55` | 4.2 |
| G22 | Medium | Raw `error.message` returned for 500s; no 404 handler; no error middleware | `queueController.js:30,57,92` | 1.3 |
| G23 | Medium | Day boundary uses server-local timezone | `queueService.js:6-12` | 1.6 |
| G24 | Medium | Client swallows action failures (`console.error`, returns `undefined`); no double-click protection on "Call Next" | `SocketContext.jsx:116-205`, `ControlBar.jsx:15-17` | 1.10 |
| G25 | Medium | Zero tests; `client` lint script broken (eslint not installed); no Docker, no CI, no `.env.example`; `console.log` logging | `server/package.json`, `client/package.json:9` | 1.1, 4.x |
| G26 | Low | `TokenCard` shows "Connected live" regardless of `isConnected`; `queue:eta_updated` emitted with no listener; README links a missing `LICENSE` and a moved `.docx` | `TokenCard.jsx:31-36`, `queueController.js:14` | 1.9, 1.11, 4.11 |

### 1.3 Architecture decisions (locked; do not re-litigate inside a ticket)

- **D1 — Stay on JavaScript.** No TypeScript migration. Contracts = Zod + JSDoc; opt-in `tsc --checkJs` for pure modules (TASK-4.10).
- **D2 — MongoDB stays the source of truth; Redis is derived.** Redis is used for: per-queue lock, versioned snapshot cache, rate limits, Socket.io adapter. A Redis restart loses nothing by construction, so no Redis→Mongo persistence layer is needed.
- **D3 — Concurrency model.** Per-queue Redis lock (serialization, clean errors) + Mongo compare-and-set on `status` + unique indexes (correctness). No Mongo multi-document transactions (they require a replica set; local dev and `mongodb-memory-server` run standalone).
- **D4 — Realtime model.** Versioned full snapshots, never deltas. Recovery after any disconnect = re-join + receive current snapshot. No event replay log.
- **D5 — State set.** `BOOKED, CHECKED_IN, WAITING, CALLED, IN_CONSULTATION, COMPLETED, NO_SHOW, CANCELLED`. "TRIAGED" is the `CHECKED_IN → WAITING` edge (sets `triageLevel`, `triagedAt`). "REQUEUED" is the `NO_SHOW → WAITING` edge (increments `requeueCount`). `EMERGENCY` stops being a status and becomes `triageLevel`.
- **D6 — Queue order.** `priorityScore DESC, queuedAt ASC, tokenNumber ASC`, where `queuedAt` is when the patient physically joined the line. This is a behavior change from "token-number order" and is what makes requeue and transfer fair.
- **D7 — Auth.** Staff sessions = JWT in an `httpOnly; SameSite=Strict` cookie. The public display and patients are unauthenticated and only ever see masked projections. A patient reaches their own token through an unguessable `publicId`.
- **D8 — `/next` no longer auto-completes.** It returns `409 ACTIVE_SLOT_OCCUPIED` while a token is `CALLED`/`IN_CONSULTATION`.

---

## 2. Global contracts (referenced by tickets as C1…C9)

### C1 — Token status and legal transitions

```ts
type TokenStatus =
  | 'BOOKED' | 'CHECKED_IN' | 'WAITING' | 'CALLED'
  | 'IN_CONSULTATION' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';

const TRANSITIONS: Record<TokenStatus, TokenStatus[]> = {
  BOOKED:          ['CHECKED_IN', 'WAITING', 'NO_SHOW', 'CANCELLED'],
  CHECKED_IN:      ['WAITING', 'NO_SHOW', 'CANCELLED'],
  WAITING:         ['CALLED', 'NO_SHOW', 'CANCELLED'],
  CALLED:          ['IN_CONSULTATION', 'NO_SHOW', 'WAITING'],
  IN_CONSULTATION: ['COMPLETED', 'WAITING'],
  NO_SHOW:         ['WAITING'],
  COMPLETED:       [],
  CANCELLED:       [],
};
const INITIAL_STATUSES = ['BOOKED', 'WAITING'];         // allowed at creation
const ACTIVE_SLOT_STATUSES = ['CALLED', 'IN_CONSULTATION'];
const TERMINAL_STATUSES = ['COMPLETED', 'CANCELLED'];
```

Legacy → new mapping (migration, TASK-1.8): `BOOKED→BOOKED`, `CHECKED_IN→WAITING`, `EMERGENCY→WAITING` + `triageLevel:'EMERGENCY'`, `IN_CONSULTATION→IN_CONSULTATION`, `COMPLETED→COMPLETED`, `SKIPPED→NO_SHOW`.

### C2 — Triage

```ts
type TriageLevel = 'EMERGENCY' | 'URGENT' | 'ROUTINE';
const PRIORITY_SCORE = { EMERGENCY: 100, URGENT: 50, ROUTINE: 0 };
```

Waiting order (D6): `{ priorityScore: -1, queuedAt: 1, tokenNumber: 1 }`. An emergency never interrupts `IN_CONSULTATION`; it becomes first in `WAITING`.

### C3 — Roles and permissions (from TASK-2.4)

```ts
type Role = 'ADMIN' | 'RECEPTION' | 'TRIAGE_NURSE' | 'DOCTOR';   // unauthenticated = public
interface Actor { id: string; role: Role | 'ANONYMOUS' | 'SYSTEM'; doctorId?: string }
```

| Permission | Roles |
|---|---|
| `queue:read_staff` | ADMIN, RECEPTION, TRIAGE_NURSE, DOCTOR |
| `queue:book_staff` | ADMIN, RECEPTION, TRIAGE_NURSE |
| `queue:checkin` | ADMIN, RECEPTION, TRIAGE_NURSE |
| `queue:triage` | ADMIN, TRIAGE_NURSE, DOCTOR |
| `queue:emergency` | ADMIN, RECEPTION, TRIAGE_NURSE, DOCTOR |
| `queue:call` | ADMIN, RECEPTION, DOCTOR |
| `queue:consult` | ADMIN, DOCTOR |
| `queue:manage_token` (no-show, requeue, cancel) | ADMIN, RECEPTION, DOCTOR |
| `queue:control` (pause, resume, close, reopen) | ADMIN, RECEPTION, DOCTOR |
| `queue:transfer` | ADMIN, RECEPTION |
| `admin:all` (users, audit) | ADMIN |

A `DOCTOR` may act only on the queue where `doctorId === user.doctorId`.

### C4 — Error envelope and codes

```ts
interface ApiSuccess<T> { success: true; data: T; message?: string }
interface ApiError { success: false; code: ErrorCode; message: string; details?: unknown }
```

| HTTP | `code` |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `INVALID_CHECKIN_CODE` |
| 404 | `NOT_FOUND`, `TOKEN_NOT_FOUND`, `QUEUE_NOT_FOUND`, `DOCTOR_NOT_FOUND` |
| 409 | `ILLEGAL_TRANSITION`, `STALE_STATE`, `ACTIVE_SLOT_OCCUPIED`, `NO_ACTIVE_CONSULTATION`, `QUEUE_PAUSED`, `QUEUE_CLOSED`, `REQUEUE_LIMIT`, `IDEMPOTENCY_CONFLICT` |
| 423 | `ACCOUNT_LOCKED` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL` |
| 503 | `QUEUE_BUSY`, `NOT_READY` |

### C5 — Environment variables (`server/src/config/env.js`, `server/.env.example`)

| Var | Default | Added by | Notes |
|---|---|---|---|
| `NODE_ENV` | `development` | 1.2 | `development` \| `test` \| `production` |
| `PORT` | `5001` | 1.2 | |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/mediq` | 1.2 | |
| `REDIS_URL` | `redis://127.0.0.1:6379` | 1.2 | |
| `CLIENT_URL` | `http://localhost:5173` | 1.2 | comma-separated origin allowlist |
| `ALLOW_INMEMORY_FALLBACK` | `true` in development, else `false` | 1.2 | must be `false` in production |
| `CLINIC_TIMEZONE` | `Asia/Kolkata` | 1.6 | IANA zone |
| `DEFAULT_CLINIC_ID` | `apollo_main_01` | 1.6 | |
| `QUEUE_LOCK_TTL_MS` / `QUEUE_LOCK_WAIT_MS` | `5000` / `3000` | 1.7 | |
| `MAX_REQUEUES` | `2` | 1.8 | |
| `JWT_SECRET` | dev-only constant | 2.2 | required, ≥32 chars in production |
| `SESSION_TTL_HOURS` | `12` | 2.2 | |
| `CHECKIN_CODE_SECRET` | dev-only constant | 2.9 | required, ≥32 chars in production |
| `PII_RETENTION_DAYS` | `30` | 2.11 | |
| `TRIAGE_REQUIRED` | `false` | 3.1 | |
| `NO_SHOW_GRACE_SECONDS` | `300` | 3.2 | |
| `ETA_TICK_SECONDS` | `30` | 3.7 | |
| `LOG_LEVEL` | `info` | 4.1 | |
| `METRICS_TOKEN` | empty (metrics disabled) | 4.9 | |

### C6 — Redis keys (prefix `mediq:`; never put PII in a key)

| Key | Value | TTL |
|---|---|---|
| `mediq:lock:queue:{doctorId}:{queueDate}` | random lock token | `QUEUE_LOCK_TTL_MS` |
| `mediq:snap:{doctorId}:{queueDate}:{version}` | JSON raw snapshot | 30 s |
| `mediq:rl:*` | rate-limit counters | window |

### C7 — Socket rooms and events

| Until TASK-2.6 | From TASK-2.6 |
|---|---|
| room `queue:{doctorId}` | `staff:queue:{doctorId}` (authorized staff), `public:queue:{doctorId}` (everyone else), `public:dept:{departmentId}` (TASK-3.6) |

Client → server: `join_doctor_room(doctorId: string, ack?)`, `leave_doctor_room(doctorId: string)`, `join_department_room(departmentId, ack?)` (TASK-3.6).
Ack payload: `{ ok: true, audience: 'staff' | 'public', snapshot } | { ok: false, code: ErrorCode }`.

Server → client:

| Event | Payload | Rooms |
|---|---|---|
| `queue:state_updated` | `StaffSnapshot` or `PublicSnapshot` | staff / public |
| `queue:next_called` | `{ doctorId, version, calledToken: { tokenNumber, displayCode, patientName? } }` (`patientName` only in staff room) | staff / public |
| `queue:emergency_alert` | `{ doctorId, version, token: { tokenNumber, displayCode, patientName } }` | staff only |
| `dept:state_updated` | `DepartmentSnapshot` (TASK-3.6) | public dept |

`queue:eta_updated` is removed in TASK-1.9 (no consumer exists).

### C8 — Snapshot shapes

```ts
interface TokenView {            // staff only
  _id: string; publicId: string; tokenNumber: number; displayCode: string;
  patientName: string; phoneNumber: string; doctorId: string; queueDate: string;
  status: TokenStatus; triageLevel: TriageLevel; priorityScore: number;
  bookingTime: string; checkInTime?: string; queuedAt?: string; calledAt?: string;
  consultationStartTime?: string; consultationEndTime?: string; requeueCount: number;
}
interface EtaFields {
  tokensAhead: number; estimatedWaitMinutes: number | null; projectedTime: string | null;
  isInLine: boolean;            // true only for status WAITING
  isQueuePaused: boolean;
}
interface StaffSnapshot {
  audience: 'staff';
  doctorId: string; clinicId: string; date: string;
  status: 'ACTIVE' | 'PAUSED' | 'CLOSED';
  version: number; generatedAt: string; updatedAt: string;   // updatedAt === generatedAt (legacy key)
  currentServingToken: number; lastIssuedToken: number;
  recentConsultationDurations: number[]; wmaMinutes: number;
  currentlyServing: (TokenView & { elapsedMinutes: number }) | null;  // CALLED or IN_CONSULTATION
  waitingQueue: (TokenView & EtaFields)[];   // WAITING (C2 order), then CHECKED_IN (checkInTime asc), then BOOKED (tokenNumber asc)
  skippedTokens: TokenView[];                // status NO_SHOW (legacy key name kept)
  completedCount: number;
  completedTokens: TokenView[];              // most recent 10 only
}
interface PublicTokenView {
  displayCode: string; tokenNumber: number; maskedName: string;   // "R. K."
  status: TokenStatus;
  tokensAhead: number; estimatedWaitMinutes: number | null; projectedTime: string | null; isInLine: boolean;
}
interface PublicSnapshot {
  audience: 'public';
  doctorId: string; date: string; status: 'ACTIVE' | 'PAUSED' | 'CLOSED';
  version: number; generatedAt: string; wmaMinutes: number;
  nowServing: { displayCode: string; tokenNumber: number; status: 'CALLED' | 'IN_CONSULTATION' } | null;
  waitingQueue: PublicTokenView[];
  waitingCount: number;
  missedTokens: { displayCode: string; tokenNumber: number }[];   // most recent 5 NO_SHOW
}
interface PatientView {
  token: PublicTokenView & { patientName: string; doctorId: string; queueDate: string };
  queue: Pick<PublicSnapshot, 'status' | 'version' | 'wmaMinutes' | 'nowServing'>;
}
```

### C9 — Data model v2

```ts
interface Token {                       // collection: tokens
  tokenNumber: number; displayCode: string;          // "T-015" (prefix from Doctor after TASK-3.3)
  publicId: string;                                   // crypto.randomBytes(16).toString('base64url'); unique
  patientName: string; phoneNumber: string;
  clinicId: string; doctorId: string; queueDate: string;   // YYYY-MM-DD in CLINIC_TIMEZONE
  status: TokenStatus; triageLevel: TriageLevel; priorityScore: number;
  activeSlot: boolean;                                // true iff status in ACTIVE_SLOT_STATUSES
  bookingTime: Date; checkInTime?: Date; triagedAt?: Date; queuedAt?: Date; calledAt?: Date;
  consultationStartTime?: Date; consultationEndTime?: Date;
  requeueCount: number; idempotencyKey?: string;
  transferredFrom?: { doctorId: string; tokenNumber: number; displayCode: string };
  history: { from: TokenStatus | null; to: TokenStatus; at: Date; actorId: string; actorRole: string; reason?: string }[];
  piiPurgedAt?: Date;
}
// indexes:
//   { doctorId: 1, queueDate: 1, tokenNumber: 1 }  unique
//   { doctorId: 1, queueDate: 1, status: 1, priorityScore: -1, queuedAt: 1 }
//   { doctorId: 1, queueDate: 1, activeSlot: 1 }   unique, partialFilterExpression { activeSlot: true }
//   { publicId: 1 }        unique, partialFilterExpression { publicId: { $type: 'string' } }
//   { idempotencyKey: 1 }  unique, partialFilterExpression { idempotencyKey: { $type: 'string' } }

interface QueueState {                  // collection: queuestates, unique { doctorId, date }
  clinicId: string; doctorId: string; date: string;
  status: 'ACTIVE' | 'PAUSED' | 'CLOSED';
  version: number;                      // $inc on every mutation
  currentServingToken: number;          // tokenNumber of the active-slot token, else 0
  lastIssuedToken: number;
  recentConsultationDurations: number[];   // max 5
  pauseReason?: string; expectedResumeAt?: Date;
}
```

---

# Phase 1 — Core Reliability & State Machine

### TASK-1.1: App factory and test harness

- **Goal**: Nothing can be verified today because the server listens at import time and there is no test runner. Create an importable app factory and a deterministic in-memory test harness.
- **Depends on**: none.
- **Target Files**: create `server/src/app.js`, `server/test/helpers/testApp.js`, `server/test/health.test.js`; modify `server/src/server.js`, `server/src/config/db.js`, `server/src/config/redis.js`, `server/package.json`, `package.json`.
- **Technical Specification**:
  1. Run `npm install --save-dev supertest@^7 socket.io-client@^4.7.5 --prefix server`.
  2. `app.js`: `export const createApp = () => ({ app, httpServer, io })`. Move the Express/Socket.io construction, middleware, `/api/queue` mount, `/health` route and `setupQueueSocket(io)` out of `server.js` into it unchanged. `createApp` must not call `listen`, `connectDB`, `initRedisWithFallback` or `dotenv`.
  3. `server.js`: `dotenv.config()` → `connectDB()` → `initRedisWithFallback()` → `createApp()` → `httpServer.listen(PORT)`. In the `.catch`, log and `process.exit(1)`.
  4. `db.js`: remove the static `import { MongoMemoryServer }`. Load it with `const { MongoMemoryServer } = await import('mongodb-memory-server');` only inside the in-memory branch. If `process.env.NODE_ENV === 'test'`, skip the real connection attempt entirely and use the in-memory server.
  5. `redis.js`: remove the static `import RedisMock`. In `initRedisWithFallback`, if `NODE_ENV === 'test'`, set the client to `new (await import('ioredis-mock')).default()` with `isMock = true` and return without creating a real client. Delete the dead `try/catch` mock branch inside `getRedisClient` (constructing `Redis` does not throw on connection failure). `getRedisClient()` must throw `Error('Redis not initialised')` when called in test mode before init; keep the lazy real-client creation for other modes.
  6. `server/package.json` scripts: `"test": "NODE_ENV=test node --test --test-concurrency=1 \"test/**/*.test.js\""`; add `"engines": { "node": ">=22" }`. Root `package.json`: `"test": "npm test --prefix server"`.
  7. `testApp.js` exports:
     ```ts
     startTestApp(): Promise<{ app, httpServer, io, baseUrl: string, close(): Promise<void> }>  // sets NODE_ENV=test, connects in-memory stores, listens on port 0
     resetDb(): Promise<void>   // deleteMany({}) on every mongoose model + redis.flushall()
     ```
  8. `health.test.js`: `GET /health` → status 200 and `body.status === 'OK'`.
- **Verification**: `npm test` prints `# pass 1` and `# fail 0`. Then `npm run dev:server` and, in another shell, `curl -s localhost:5001/health` returns `{"status":"OK",...}`.
- **Stop Condition**: `server.js` no longer matches the structure described (app + io built at top level, `startServer()` at the bottom); or `mongodb-memory-server` cannot download its binary (network blocked). Report the exact error.

### TASK-1.2: Validated env config and fail-fast datastores

- **Goal**: In production the server must refuse to boot without real MongoDB and Redis instead of silently running on in-memory stores (gap G7).
- **Depends on**: 1.1.
- **Target Files**: create `server/src/config/env.js`, `server/.env.example`, `server/test/env.test.js`; modify `server/src/config/db.js`, `server/src/config/redis.js`, `server/src/server.js`, `server/src/app.js`.
- **Technical Specification**:
  1. Run `npm install zod@^3.23.8 --prefix server`.
  2. `env.js`: first line `import 'dotenv/config';`. Export `loadEnv(source = process.env)` (pure: parses with Zod, returns a frozen object, throws `Error('Invalid environment: ...')` listing bad keys) and `export const env = loadEnv();`. Fields: the "Added by 1.2" rows of C5. `PORT` coerced to int. `CLIENT_URL` → `CLIENT_ORIGINS: string[]` (split on `,`, trimmed).
  3. Rule: if `NODE_ENV === 'production'` and `ALLOW_INMEMORY_FALLBACK` is true → throw.
  4. Replace every `process.env.X` read in `server/src` (except `seed.js`) with `env.X`. Remove `dotenv.config()` from `server.js`.
  5. `db.js`: on real-connection failure, fall back only if `env.ALLOW_INMEMORY_FALLBACK`; otherwise rethrow. Use `serverSelectionTimeoutMS: 5000` outside development.
  6. `redis.js`: real client options `{ maxRetriesPerRequest: 3, retryStrategy: (times) => Math.min(times * 200, 2000) }` (reconnect forever). Boot check: `ping()` raced against a 5 s timeout. On failure fall back to the mock only if `env.ALLOW_INMEMORY_FALLBACK`; otherwise disconnect and throw.
  7. `.env.example`: every C5 variable introduced so far, with safe placeholder values and one comment line each. No secrets.
  8. `env.test.js`: defaults parse; `NODE_ENV=production` + `ALLOW_INMEMORY_FALLBACK=true` throws; `PORT='abc'` throws; `CLIENT_URL='a, b'` → `['a','b']`.
- **Verification**: `npm test` passes. Then `cd server && NODE_ENV=production MONGODB_URI=mongodb://127.0.0.1:1/mediq node src/server.js; echo "exit=$?"` prints `exit=1` within 15 s and never logs "In-Memory".
- **Stop Condition**: `zod` resolves to major ≠ 3; or `server/.env.example` already exists.

### TASK-1.3: AppError, async handler, central error middleware

- **Goal**: Stop leaking internal error messages and give every failure a stable machine-readable `code` (gap G22).
- **Depends on**: 1.2.
- **Target Files**: create `server/src/errors/AppError.js`, `server/src/middleware/asyncHandler.js`, `server/src/middleware/errorHandler.js`, `server/test/errors.test.js`; modify `server/src/app.js`, `server/src/controllers/queueController.js`, `server/src/services/queueService.js`.
- **Technical Specification**:
  1. `AppError extends Error` with `constructor(status, code, message, details)`; property `isAppError = true`.
  2. `asyncHandler(fn)` → `(req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)`.
  3. `errorHandler.js` exports `notFoundHandler` (→ `AppError(404,'NOT_FOUND','Route not found')`) and `errorHandler(err, req, res, next)`:
     - `err.isAppError` → `res.status(err.status).json({ success:false, code, message, details })`.
     - `err.type === 'entity.parse.failed'` → 400 `VALIDATION_ERROR`, message `'Malformed JSON body'`.
     - Mongoose `CastError`/`ValidationError` → 400 `VALIDATION_ERROR`, message `'Invalid input'`.
     - anything else → log the error server-side, respond 500 `{ success:false, code:'INTERNAL', message:'Internal server error' }`.
  4. Register `notFoundHandler` then `errorHandler` as the last middleware in `createApp`.
  5. Controllers: remove every `try/catch`, wrap each export in `asyncHandler`, keep the success bodies byte-for-byte.
  6. Services: replace `throw new Error(...)` with: `'Token not found'` and `'Target token not found to skip'` → `AppError(404,'TOKEN_NOT_FOUND',…)`; `'Queue state not initialized for doctor'` → `AppError(404,'QUEUE_NOT_FOUND',…)`; `'No active consultation currently in progress'` → `AppError(409,'NO_ACTIVE_CONSULTATION',…)`; `'Token consultation is already completed'` → `AppError(409,'ILLEGAL_TRANSITION',…)`.
  7. Tests: unknown route → 404 `NOT_FOUND`; `POST /api/queue/complete {doctorId:'d1'}` on an empty DB → 409 `NO_ACTIVE_CONSULTATION`; malformed JSON → 400 `VALIDATION_ERROR`; a stubbed throwing route returns 500 with `message === 'Internal server error'`.
- **Verification**: `npm test` passes; `grep -n "try {" server/src/controllers/queueController.js` shows only the one inside `broadcastStateUpdate`.
- **Stop Condition**: controllers no longer follow the `try { … } catch { res.status }` shape, or a service throws error strings not listed above.

### TASK-1.4: Zod validation for every route (blocks operator injection)

- **Goal**: `req.body` values currently reach Mongo queries unvalidated, so `{"doctorId":{"$ne":null}}` targets other doctors' patients (gap G3).
- **Depends on**: 1.3.
- **Target Files**: create `server/src/middleware/validate.js`, `server/src/schemas/queueSchemas.js`, `server/test/validation.test.js`; modify `server/src/routes/queueRoutes.js`, `server/src/controllers/queueController.js`.
- **Technical Specification**:
  1. `validate({ body?, params?, query? })` → parses each present part with `schema.safeParse`; on failure `next(new AppError(400,'VALIDATION_ERROR','Invalid request', issues.map(i => ({ path: i.path.join('.'), message: i.message }))))`; on success **replaces** `req.body`/`req.params` with the parsed output (unknown keys stripped).
  2. Primitives in `queueSchemas.js`:
     ```ts
     doctorId:    z.string().regex(/^[A-Za-z0-9_-]{2,64}$/)
     clinicId:    z.string().regex(/^[A-Za-z0-9_-]{2,64}$/)
     tokenId:     z.string().regex(/^[a-f0-9]{24}$/)
     tokenNumber: z.coerce.number().int().min(1).max(9999)
     patientName: z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001F<>]+$/)
     phoneNumber: z.string().trim().regex(/^[+0-9 ()-]{7,20}$/).or(z.literal(''))
     ```
  3. Schemas: `stateParams {doctorId}`; `bookBody {doctorId, patientName, phoneNumber?, clinicId?, isEmergency?: boolean}`; `checkinBody {doctorId, tokenNumber?, tokenId?}` refined: at least one of `tokenNumber`/`tokenId`; `doctorBody {doctorId}` (next, complete, toggle-pause); `skipBody {doctorId, tokenNumber?}`; `emergencyBody {doctorId, patientName, phoneNumber?}`.
  4. Attach `validate(...)` to all 8 routes. Remove the now-redundant manual `if (!doctorId …)` checks from controllers.
  5. Tests: for `/checkin`, `/skip`, `/next` a body `{"doctorId":{"$ne":null}}` → 400 `VALIDATION_ERROR`; `patientName` of 81 chars → 400; `patientName: {"a":1}` → 400; a valid book → 201; unknown extra key is ignored, not rejected.
- **Verification**: `npm test` passes, including the injection cases.
- **Stop Condition**: any route in `queueRoutes.js` other than the 8 listed in `AGENTS.md` § 10 exists.

### TASK-1.5: Pure token state machine

- **Goal**: Encode the legal patient lifecycle once, as pure data, so illegal jumps are impossible by construction (gap G5).
- **Depends on**: 1.1.
- **Target Files**: create `server/src/domain/constants.js`, `server/src/domain/tokenStateMachine.js`, `server/test/tokenStateMachine.test.js`.
- **Technical Specification**:
  1. `constants.js`: export frozen `TOKEN_STATUS`, `TOKEN_STATUSES` (array), `TRANSITIONS`, `INITIAL_STATUSES`, `ACTIVE_SLOT_STATUSES`, `TERMINAL_STATUSES` (C1); `TRIAGE_LEVEL`, `PRIORITY_SCORE` (C2); `QUEUE_STATUS = { ACTIVE, PAUSED, CLOSED }`.
  2. `tokenStateMachine.js` (no imports except constants and `AppError`):
     ```ts
     canTransition(from: TokenStatus, to: TokenStatus): boolean
     assertTransition(from, to): void      // throws AppError(409,'ILLEGAL_TRANSITION', `Cannot move token from ${from} to ${to}`, { from, to })
     isActiveSlot(status): boolean
     isTerminal(status): boolean
     ```
     Unknown status strings → `canTransition` returns `false`. `from === to` is always `false`.
  3. Test: build the expected 8×8 matrix from C1 and assert all 64 pairs; assert `assertTransition('COMPLETED','WAITING')` throws with `code === 'ILLEGAL_TRANSITION'` and `status === 409`; assert terminal states have no outgoing edges.
- **Verification**: `cd server && NODE_ENV=test node --test test/tokenStateMachine.test.js` → 0 failures.
- **Stop Condition**: `server/src/domain/` already exists.

### TASK-1.6: Clinic-day scoping, `queueDate`, unique token numbers

- **Goal**: Tokens are not tied to a day, so old tokens leak into today's queue and token numbers collide across days (gaps G6, G13, G23).
- **Depends on**: 1.4, 1.5.
- **Target Files**: create `server/src/utils/clinicDate.js`, `server/src/scripts/migrate.js`, `server/test/clinicDate.test.js`, `server/test/dateScoping.test.js`; modify `server/src/models/Token.js`, `server/src/services/queueService.js`, `server/src/seed.js`, `server/src/config/env.js`, `server/.env.example`, `server/package.json`.
- **Technical Specification**:
  1. Env: add `CLINIC_TIMEZONE`, `DEFAULT_CLINIC_ID` (C5).
  2. `clinicDate.js`: `getClinicDateString(now = new Date(), timeZone = env.CLINIC_TIMEZONE): string` using `new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit' }).format(now)`. Must return `YYYY-MM-DD`.
  3. `Token.js`: add `clinicId` (String, default `env.DEFAULT_CLINIC_ID`), `queueDate` (String, required, match `/^\d{4}-\d{2}-\d{2}$/`). Replace index `{ doctorId:1, tokenNumber:1 }` with unique `{ doctorId:1, queueDate:1, tokenNumber:1 }`. Keep the status enum unchanged in this ticket.
  4. `queueService.js`: delete `getTodayDateString`; use `getClinicDateString()`. Add `queueDate: date` to **every** `Token.find/findOne` filter and to `Token.create`. Replace the three hard-coded `'apollo_main_01'` with `env.DEFAULT_CLINIC_ID`. A lookup by `tokenId` stays `{ _id: tokenId }`.
  5. `seed.js`: use `getClinicDateString()`; set `queueDate` and `clinicId` on every seeded token.
  6. `migrate.js` (idempotent, run with `npm run migrate --prefix server`; script `"migrate": "node src/scripts/migrate.js"`): step `backfillQueueDate` — for each token missing `queueDate`, set it to `getClinicDateString(token.bookingTime)` and `clinicId` to the default; then, for any `(doctorId, queueDate, tokenNumber)` duplicates, print them and exit 1 without changing more; finally `await Token.syncIndexes()`. Export each step as a function so later tickets can append steps. The script must refuse to run when `NODE_ENV === 'test'` unless called programmatically.
  7. Tests: `clinicDate` — `2026-01-01T19:00:00Z` is `2026-01-02` in `Asia/Kolkata` and `2026-01-01` in `UTC`. `dateScoping` — insert a `BOOKED` token for `d1` with yesterday's `queueDate`; today's snapshot `waitingQueue` is empty; booking twice today yields token numbers 1 and 2; inserting a duplicate `(doctorId, queueDate, tokenNumber)` rejects with code 11000.
- **Verification**: `npm test` passes; `grep -n "apollo_main_01" server/src/services/queueService.js` prints nothing.
- **Stop Condition**: `Token.js` already has a `queueDate` or `date` field; or the migration finds duplicate token numbers in a real database (report them, do not delete).

### TASK-1.7: Per-queue distributed lock

- **Goal**: Serialize multi-document mutations on one doctor's queue so concurrent staff clicks get clean results instead of interleaving (gap G4).
- **Depends on**: 1.2.
- **Target Files**: create `server/src/services/queueLock.js`, `server/test/queueLock.test.js`; modify `server/src/config/env.js`, `server/.env.example`.
- **Technical Specification**:
  1. Env: `QUEUE_LOCK_TTL_MS`, `QUEUE_LOCK_WAIT_MS` (C5).
  2. ```ts
     withQueueLock<T>(doctorId: string, queueDate: string, fn: () => Promise<T>,
                      opts?: { ttlMs?: number; waitMs?: number }): Promise<T>
     ```
  3. Acquire: `redis.set(key, lockToken, 'PX', ttlMs, 'NX')` with key from C6 and `lockToken = crypto.randomUUID()`. If the result is not `'OK'`, retry every 50 ms until `waitMs` elapses, then throw `AppError(503,'QUEUE_BUSY','Queue is busy, retry')`.
  4. Release in `finally` with Lua compare-and-delete through `redis.eval(script, 1, key, lockToken)`:
     `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`.
  5. **Fail open**: if the Redis `set` call itself rejects (connection error), log one warning and run `fn()` without a lock. Release errors are logged and swallowed. Errors thrown by `fn` always propagate after release.
  6. Tests (mock Redis): two overlapping calls on the same key run strictly one after the other (record enter/exit order); different `doctorId`s run concurrently; the key is gone after `fn` throws; with `waitMs: 100` a held lock yields `QUEUE_BUSY`; when `redis.set` is stubbed to reject, `fn` still runs.
- **Verification**: `cd server && NODE_ENV=test node --test test/queueLock.test.js` → 0 failures.
- **Stop Condition**: `redis.eval` is not a function on the test client (report the ioredis-mock version).

### TASK-1.8: Rewrite queue mutations on the state machine

- **Goal**: Make every lifecycle change atomic, validated and audited: no double-calls, no patients silently dropped from consultation, pause enforced on the server (gaps G4, G5, G11, G12, G14, G16, G19).
- **Depends on**: 1.5, 1.6, 1.7.
- **Target Files**: modify `server/src/models/Token.js`, `server/src/models/QueueState.js`, `server/src/services/queueService.js`, `server/src/controllers/queueController.js`, `server/src/routes/queueRoutes.js`, `server/src/schemas/queueSchemas.js`, `server/src/scripts/migrate.js`, `server/src/seed.js`, `server/src/config/env.js`, `server/.env.example`; create `server/test/queueLifecycle.test.js`.
- **Technical Specification**:
  1. **Models** → C9. `Token`: status enum = `TOKEN_STATUSES`; add `triageLevel` (default `ROUTINE`), `activeSlot` (default false), `publicId`, `displayCode`, `triagedAt`, `queuedAt`, `calledAt`, `requeueCount` (default 0), `history` (default `[]`); add the C9 indexes except `idempotencyKey`. `QueueState`: add `version` (default 0); status enum `['ACTIVE','PAUSED','CLOSED']`. Env: `MAX_REQUEUES`.
  2. **Private helpers** in `queueService.js`:
     - `transitionToken({ tokenId, to, set = {}, inc, actor, reason })`: `cur = Token.findById` (null → 404 `TOKEN_NOT_FOUND`); `assertTransition(cur.status, to)`; `updated = Token.findOneAndUpdate({ _id: tokenId, status: cur.status }, { $set: { status: to, activeSlot: isActiveSlot(to), ...set }, ...(inc && { $inc: inc }), $push: { history: { from: cur.status, to, at: new Date(), actorId: actor.id, actorRole: actor.role, reason } } }, { new: true })`; `null` → 409 `STALE_STATE`; duplicate-key error (code 11000) → 409 `ACTIVE_SLOT_OCCUPIED`.
     - `bumpVersion(doctorId, date, set = {}, extra = {})`: `QueueState.findOneAndUpdate({ doctorId, date }, { $inc: { version: 1 }, $set: set, ...extra }, { new: true })`. Always the **last** write of an operation.
     - `findActiveSlot(doctorId, date)`: `Token.findOne({ doctorId, queueDate: date, activeSlot: true })`.
  3. **Exported operations**. Each runs inside `withQueueLock(doctorId, date, …)`, takes a final `actor` (C3), and ends with `bumpVersion`:

     | Function | Preconditions (else error) | Effect |
     |---|---|---|
     | `bookToken({ clinicId?, doctorId, patientName, phoneNumber?, triageLevel='ROUTINE', isWalkIn=false, actor })` | queue status ≠ `CLOSED` (409 `QUEUE_CLOSED`) | keep the existing atomic upsert `$inc lastIssuedToken`; create token with `publicId`, `displayCode = 'T-' + String(tokenNumber).padStart(3,'0')`, `priorityScore = PRIORITY_SCORE[triageLevel]`. If `isWalkIn` or `triageLevel === 'EMERGENCY'`: initial status `WAITING`, `checkInTime = queuedAt = now`; else `BOOKED`. First `history` entry `{ from: null, to }`. Returns `{ newToken, queueState }` (existing shape). |
     | `checkInToken({ doctorId, tokenNumber?, tokenId?, actor })` | token found within `(doctorId, today)`; if found by `tokenId` and `token.doctorId !== doctorId` → 404 | `BOOKED → WAITING` with `checkInTime = queuedAt = now`. Already `CHECKED_IN`/`WAITING` → return unchanged (idempotent 200). `NO_SHOW` → delegate to `requeueToken`. Anything else → 409 `ILLEGAL_TRANSITION`. |
     | `callNextPatient({ doctorId, actor })` | queue exists (404 `QUEUE_NOT_FOUND`); status `ACTIVE` (409 `QUEUE_PAUSED` / `QUEUE_CLOSED`); no active slot (409 `ACTIVE_SLOT_OCCUPIED`) | next = first `WAITING` by C2 order; none → return `null`. `WAITING → CALLED`, `calledAt = now`; `currentServingToken = tokenNumber`. |
     | `startConsultation({ doctorId, tokenId?, actor })` | active slot exists (409 `NO_ACTIVE_CONSULTATION`); if `tokenId` given it must equal the active token's id (409 `STALE_STATE`) | `CALLED → IN_CONSULTATION`, `consultationStartTime = now`. |
     | `completeConsultation({ doctorId, tokenId?, actor })` | same checks as start; active token must be `IN_CONSULTATION` | `→ COMPLETED`, `consultationEndTime = now`; `durationMinutes = max(1, round(elapsed min))`; `bumpVersion` with `$set currentServingToken: 0` and `$push: { recentConsultationDurations: { $each: [durationMinutes], $slice: -5 } }`. Returns `{ completedToken, durationMinutes }`. |
     | `markNoShow({ doctorId, tokenNumber?, tokenId?, actor, reason })` | target = given token, else the active-slot token (none → 409 `NO_ACTIVE_CONSULTATION`) | `BOOKED/CHECKED_IN/WAITING/CALLED → NO_SHOW`. If it held the slot: `currentServingToken = 0`. `IN_CONSULTATION` → 409 `ILLEGAL_TRANSITION`. |
     | `requeueToken({ doctorId, tokenNumber?, tokenId?, actor })` | `requeueCount < env.MAX_REQUEUES` (409 `REQUEUE_LIMIT`) | `NO_SHOW → WAITING`, `queuedAt = now`, `$inc requeueCount: 1`. |
     | `cancelToken({ doctorId, tokenId, actor, reason })` | — | `BOOKED/CHECKED_IN/WAITING → CANCELLED`. |
     | `setQueueStatus({ doctorId, status: 'ACTIVE'\|'PAUSED', actor })` | queue status ≠ `CLOSED` (409 `QUEUE_CLOSED`) | upsert + set status (idempotent). |
     | `toggleQueuePause(doctorId, actor)` | — | reads status inside the lock, calls the same internal set with the opposite of `ACTIVE`/`PAUSED`. |
     | `insertEmergencyPatient({ doctorId, patientName, phoneNumber, actor })` | — | `bookToken({ …, triageLevel: 'EMERGENCY', isWalkIn: true })`, returns the token. |

     `skipPatient` is removed; `/skip` maps to `markNoShow`.
  4. **Snapshot query update** (minimal; full rewrite is TASK-1.9): `currentlyServing` = active-slot token; `waitingQueue` = `WAITING` (C2 sort) followed by `CHECKED_IN` then `BOOKED` (tokenNumber asc); `skippedTokens` = `NO_SHOW`; add `version` to the snapshot.
  5. **Routes** (all with Zod schemas; controllers pass `actor = { id: 'anonymous', role: 'ANONYMOUS' }` for now): keep the 8 existing paths; add `POST /api/queue/start {doctorId, tokenId?}`, `/no-show {doctorId, tokenNumber?, tokenId?, reason?}`, `/requeue {doctorId, tokenNumber?|tokenId?}`, `/cancel {doctorId, tokenId, reason?}`, `/pause {doctorId}`, `/resume {doctorId}`. `/complete` body gains optional `tokenId`. `/book` body gains optional `triageLevel` and `isWalkIn`; legacy `isEmergency: true` maps to `triageLevel: 'EMERGENCY'`.
  6. **Migration** step `migrateStatusesV2` (append to `migrate.js`, idempotent): apply the C1 legacy mapping with `updateMany`; set `queuedAt` = `checkInTime ?? bookingTime` for tokens becoming `WAITING`; backfill `publicId`, `displayCode`, `triageLevel`, `requeueCount`, `history: []` where missing; for each `(doctorId, queueDate)` with more than one `IN_CONSULTATION`, keep the one with the latest `consultationStartTime` and set the others to `COMPLETED` with a `history` reason `'MIGRATION'`; set `activeSlot`; then `syncIndexes()`.
  7. **Seed**: #10, #11 `COMPLETED`; #12 `IN_CONSULTATION` (`activeSlot: true`); #13, #14 `WAITING` with `queuedAt = checkInTime`; #15, #16 `BOOKED`. All with `publicId`, `displayCode`.
  8. **Tests** (`queueLifecycle.test.js`, over HTTP): happy path book → checkin → next → start → complete (asserts each status, `history.length === 4`, durations length +1); `/next` while a token is `CALLED` → 409 `ACTIVE_SLOT_OCCUPIED`; `/complete` while `CALLED` → 409 `ILLEGAL_TRANSITION`; `/next` while `PAUSED` → 409 `QUEUE_PAUSED`; `/next` never returns a `BOOKED` token; `/checkin` on an `IN_CONSULTATION` token → 409; `/skip` on a `COMPLETED` token → 409; no-show → requeue twice OK, third → 409 `REQUEUE_LIMIT`; `/checkin` twice → 200 both times with one `history` entry; emergency booked after two waiting patients is called first; `/pause` twice → status stays `PAUSED`.
- **Verification**: `npm test` passes; `grep -n "\.save()" server/src/services/queueService.js` prints nothing.
- **Stop Condition**: `queueService.js` exports differ from `getQueueSnapshot, invalidateRedisCache, bookToken, checkInToken, callNextPatient, completeConsultation, skipPatient, insertEmergencyPatient, toggleQueuePause`; or the Token status enum is not the 6 legacy values.

### TASK-1.9: Versioned snapshot cache and single broadcaster

- **Goal**: Remove stale-cache races and stale ETAs, bound the payload, and make one module responsible for all emits (gaps G9, G10, G15, G26).
- **Depends on**: 1.8.
- **Target Files**: create `server/src/services/broadcaster.js`, `server/test/snapshot.test.js`; modify `server/src/services/queueService.js`, `server/src/services/etaEngine.js`, `server/src/controllers/queueController.js`, `server/src/sockets/queueSocket.js`, `server/src/app.js`.
- **Technical Specification**:
  1. `etaEngine.calculateQueueETAs` gains `now = new Date()` in its params object and uses it instead of `Date.now()`. Add `isInLine: token.status === 'WAITING'` to each result. No formula changes here.
  2. `getQueueSnapshot(doctorId, { now = new Date() } = {})`:
     a. `date = getClinicDateString(now)`.
     b. Read (or create) the `QueueState` **first** with `findOneAndUpdate({ doctorId, date }, { $setOnInsert: {…defaults, version: 0} }, { upsert: true, new: true })`; on error code 11000 fall back to `findOne`.
     c. `raw` = Redis `GET` of the C6 snapshot key for that `version`; on miss call `buildRawSnapshot` and `SET … EX 30`. Redis errors are swallowed.
     d. Return `decorateSnapshot(raw, now)`.
  3. `buildRawSnapshot(queueState)` (all `.lean()`): `active`, `waiting` (C2 sort), `notInLine` (`CHECKED_IN` by `checkInTime` asc, then `BOOKED` by `tokenNumber` asc), `noShow` (by `updatedAt` desc), `completedCount` (`countDocuments`), `completedRecent` (latest 10 by `consultationEndTime`).
  4. `decorateSnapshot(raw, now)` (pure, exported): computes `wmaMinutes`, ETAs, `elapsedMinutes`, and returns exactly `StaffSnapshot` (C8) with `audience: 'staff'`, `generatedAt = updatedAt = now.toISOString()`.
  5. `invalidateRedisCache(doctorId)` is kept (used by `seed.js`): deletes all keys matching `mediq:snap:{doctorId}:*` via `redis.keys` + `del`. Remove all other calls to it from the service; it must never run on a request path.
  6. `broadcaster.js`: `initBroadcaster(io)`; `broadcastQueueState(doctorId, extraEvent?: { name: string, payload: object })` → emits `queue:state_updated` with a fresh snapshot to room `queue:{doctorId}`, then the optional extra event (payload per C7, `version` added). Errors are logged, never thrown. Call `initBroadcaster(io)` in `createApp`.
  7. Controllers: delete the local `broadcastStateUpdate`; call `broadcastQueueState`. `/next` passes `queue:next_called` with `{ calledToken: { tokenNumber, displayCode, patientName } }`; emergency paths pass `queue:emergency_alert` with `{ token: { tokenNumber, displayCode, patientName } }`. Stop emitting `queue:eta_updated`.
  8. `queueSocket.js`: rooms are named `queue:${doctorId}` (join and leave).
  9. Tests: two sequential mutations produce versions `n` and `n+1`; after a mutation the snapshot reflects it immediately (no 60 s staleness); `decorateSnapshot(raw, now + 5 min)` lowers `estimatedWaitMinutes` vs `now` when a consultation is active; `completedTokens.length <= 10` after 12 completions while `completedCount === 12`; 5 parallel `GET /state/newdoc` all return 200.
- **Verification**: `npm test` passes; `grep -rn "io.to(" server/src | grep -v broadcaster.js` prints nothing; `grep -rn "eta_updated" server/src` prints nothing.
- **Stop Condition**: `seed.js` no longer imports `invalidateRedisCache`; or any file other than the controller emits socket events.

### TASK-1.10: Client adaptation to the new lifecycle and error surfacing

- **Goal**: The UI must expose the new `CALLED → Start → Complete` flow, show server rejections, and stop double-submits (gap G24).
- **Depends on**: 1.9.
- **Target Files**: create `client/src/api/http.js`; modify `client/src/context/SocketContext.jsx`, `client/src/utils/formatters.js`, `client/src/components/clinic/ControlBar.jsx`, `client/src/components/clinic/QueueTable.jsx`, `client/src/components/clinic/ActiveConsultationCard.jsx`, `client/src/components/patient/PatientMobileView.jsx`, `client/src/components/patient/DynamicEtaDisplay.jsx`, `client/src/components/patient/BookingModal.jsx`, `client/src/components/clinic/EmergencyModal.jsx`.
- **Technical Specification**:
  1. `http.js`: `apiRequest(path, { method = 'GET', body, headers } = {})` → `fetch` with `credentials: 'same-origin'` and JSON headers; always resolves to the server envelope; on network failure resolves `{ success: false, code: 'NETWORK_ERROR', message: 'Network error' }`. No component or context calls `fetch` directly afterwards.
  2. `SocketContext`: rewrite the action helpers on `apiRequest`; add `startConsultation(tokenId)`, `markNoShow({ tokenNumber?, tokenId? })`, `requeueToken({ tokenNumber })`; `completeConsultation` sends the active token's `tokenId`. Every helper: on `success === false` set a `danger` toast with `message`. Add `pendingAction` state (string | null) set during a request; expose it. Remove the `console.log` of snapshots.
  3. `formatters.js`: add badge/label cases for `WAITING` ("✅ Waiting"), `CALLED` ("📣 Called"), `NO_SHOW` ("⏸️ No-Show"), `CANCELLED` ("✖ Cancelled"). Emergency styling is now driven by `token.triageLevel === 'EMERGENCY'`; remove the `EMERGENCY`/`SKIPPED`/`CHECKED_IN`-as-waiting assumptions.
  4. `ControlBar`: buttons disabled while `pendingAction !== null`. "Call Next" disabled when paused **or** `currentlyServing` exists. New "Start Consultation" button shown when `currentlyServing.status === 'CALLED'`. "Complete" enabled only for `IN_CONSULTATION`. "Skip / Absent" → `markNoShow()` enabled only for `CALLED`.
  5. `ActiveConsultationCard`: show a "Called — waiting for patient" state for `CALLED` (stopwatch only when `consultationStartTime` exists).
  6. `QueueTable`: row "Check-In" for `BOOKED`; row "Skip" → `markNoShow({ tokenNumber })`; "Recall" → `requeueToken`; emergency row tint by `triageLevel`.
  7. `PatientMobileView`/`DynamicEtaDisplay`: `CALLED` shows "It's your turn"; `WAITING` shows the checked-in confirmation; `NO_SHOW` shows "You missed your turn. Please see reception."
  8. Modals: show the returned error message inline and keep the modal open on failure.
- **Verification**: `npm run build` exits 0; `grep -rn "fetch(" client/src | grep -v "api/http.js"` prints nothing; `grep -rn "console.log" client/src` prints nothing. Manual: `npm run seed && npm run dev`, then complete → call next → start → complete works, and a second fast click on "Call Next" shows no duplicate call.
- **Stop Condition**: `SocketContext.jsx` does not export `SocketProvider` and `useSocket`, or the action helpers are not defined there.

### TASK-1.11: Reconnect resync and snapshot ordering on the client

- **Goal**: After a network drop a kiosk or phone must return to the correct state by itself; today it silently freezes (gaps G8, G9).
- **Depends on**: 1.9, 1.10.
- **Target Files**: create `client/src/utils/snapshotOrder.js`, `client/test/snapshotOrder.test.js`, `server/test/socketResync.test.js`; modify `server/src/sockets/queueSocket.js`, `client/src/context/SocketContext.jsx`, `client/src/components/patient/TokenCard.jsx`, `client/package.json`.
- **Technical Specification**:
  1. Server `join_doctor_room(doctorId, ack)`: validate `doctorId` with the Zod primitive; invalid → `ack?.({ ok:false, code:'VALIDATION_ERROR' })`. Valid → join `queue:{doctorId}`, emit `queue:state_updated` to that socket, and `ack?.({ ok:true, audience:'staff', snapshot })`. A socket may be in at most 5 queue rooms; a 6th join → `{ ok:false, code:'RATE_LIMITED' }`.
  2. `snapshotOrder.js` (pure): `shouldApplySnapshot(prev, next)` → true when `!prev`, or `doctorId`/`date` differ, or `next.version > prev.version`, or versions are equal and `next.generatedAt >= prev.generatedAt`.
  3. `SocketContext`:
     - Socket options: URL `import.meta.env.VITE_SOCKET_URL || undefined` (same origin through the Vite proxy; remove the hard-coded `http://localhost:5001`), `reconnectionAttempts: Infinity`, `reconnectionDelay: 1000`, `reconnectionDelayMax: 10000`.
     - Keep the current `doctorId` in a ref. In the `connect` handler (fires on first connect **and** every reconnect) emit `join_doctor_room` for the ref value.
     - Route every incoming snapshot (socket and REST) through `shouldApplySnapshot`.
     - While disconnected, poll `GET /api/queue/state/:doctorId` every 30 s; stop on connect. On `document.visibilitychange` → visible, refetch once.
  4. `TokenCard`: the "Connected live" pill uses the `isConnected` prop; when false show a red "Reconnecting…" pill.
  5. `client/package.json`: add `"test": "node --test \"test/**/*.test.js\""`.
  6. Server test: client A joins and receives version `v`; A disconnects; a REST mutation happens; A reconnects and re-joins → ack snapshot has `version > v` and contains the mutation. Second case: joining with `{ "$ne": 1 }` → `ok:false`.
- **Verification**: `npm test` passes; `npm test --prefix client` passes; `npm run build` exits 0. Manual: with the app open, stop the server for 20 s, restart it, book a token with `curl`; the open page shows the token without a refresh.
- **Stop Condition**: the Vite proxy entry for `/socket.io` with `ws: true` is missing from `client/vite.config.js`.

### TASK-1.12: Idempotent booking

- **Goal**: A retried or double-submitted booking must not create a second token for the same patient (gap G13).
- **Depends on**: 1.8, 1.10.
- **Target Files**: modify `server/src/models/Token.js`, `server/src/services/queueService.js`, `server/src/controllers/queueController.js`, `server/src/schemas/queueSchemas.js`, `client/src/components/patient/BookingModal.jsx`, `client/src/components/clinic/EmergencyModal.jsx`, `client/src/context/SocketContext.jsx`; create `server/test/idempotency.test.js`.
- **Technical Specification**:
  1. Header `Idempotency-Key`: optional, must match `/^[A-Za-z0-9_-]{8,64}$/` (else 400). Applies to `POST /book` and `POST /emergency`.
  2. `Token.idempotencyKey` + the C9 partial unique index.
  3. `bookToken` accepts `idempotencyKey`. Before issuing a number: `existing = Token.findOne({ idempotencyKey })`. If found and `doctorId` + `patientName` match → return it with `replayed: true`; if they differ → 409 `IDEMPOTENCY_CONFLICT`. If `Token.create` fails with duplicate key on `idempotencyKey` → re-read and return the existing token as a replay (the burned token number is an accepted gap).
  4. Controller: replay → HTTP 200 with header `Idempotent-Replay: true`, and **no** broadcast. First creation stays 201.
  5. Client: each modal creates one key with `crypto.randomUUID()` when it opens and reuses it for every submit attempt until the modal closes; `bookToken`/`insertEmergency` pass it as the header.
  6. Tests: same key twice → 201 then 200, same `_id`, `lastIssuedToken` grew by 1; 10 parallel posts with one key → exactly one token document; same key with a different `patientName` → 409; no key → two tokens.
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: `bookToken` is not wrapped in `withQueueLock` (TASK-1.8 incomplete).

---

# Phase 2 — Security, RBAC & Privacy

### TASK-2.1: HTTP security baseline

- **Goal**: Close the wildcard CORS and missing-header gaps before authentication cookies exist (gap G20).
- **Depends on**: 1.2.
- **Target Files**: modify `server/src/app.js`; create `server/test/securityHeaders.test.js`.
- **Technical Specification**:
  1. Run `npm install helmet@^8 --prefix server`.
  2. In `createApp`, in this order: `app.disable('x-powered-by')`; `app.set('trust proxy', 1)`; `helmet()`; `cors({ origin: env.CLIENT_ORIGINS, credentials: true, methods: ['GET','POST'] })`; `express.json({ limit: '10kb' })`.
  3. Socket.io server: `cors: { origin: env.CLIENT_ORIGINS, credentials: true }`, `maxHttpBufferSize: 1e5`.
  4. Tests: response has `x-content-type-options: nosniff` and no `x-powered-by`; request with `Origin: http://evil.example` gets no `access-control-allow-origin`; an allowed origin is echoed; a 20 kB body → 413 or 400 with the standard envelope.
- **Verification**: `npm test` passes; `grep -n "origin: '\*'" server/src/app.js` prints nothing.
- **Stop Condition**: `helmet` resolves to a major other than 8.

### TASK-2.2: Staff accounts and session API

- **Goal**: Introduce staff identity; nothing can be authorized until users exist (gap G1).
- **Depends on**: 2.1.
- **Target Files**: create `server/src/models/User.js`, `server/src/services/authService.js`, `server/src/controllers/authController.js`, `server/src/routes/authRoutes.js`, `server/src/schemas/authSchemas.js`, `server/src/middleware/auth.js`, `server/src/scripts/createUser.js`, `server/test/auth.test.js`; modify `server/src/app.js`, `server/src/config/env.js`, `server/.env.example`, `server/src/seed.js`, `server/src/domain/constants.js`, `server/package.json`, `server/test/helpers/testApp.js`.
- **Technical Specification**:
  1. Run `npm install jsonwebtoken@^9 bcryptjs@^2.4.3 cookie-parser@^1.4.6 cookie@^0.7 --prefix server`.
  2. Env: `JWT_SECRET`, `SESSION_TTL_HOURS` (C5). In production, a missing or <32-char `JWT_SECRET` is a boot error.
  3. `constants.js`: `ROLES = ['ADMIN','RECEPTION','TRIAGE_NURSE','DOCTOR']`.
  4. `User`: `{ username (unique, lowercase, /^[a-z0-9_.-]{3,32}$/), passwordHash, displayName, role, doctorId? (required iff role DOCTOR), isActive (default true), failedLoginCount (default 0), lockedUntil?, lastLoginAt? }`. `passwordHash` has `select: false`.
  5. `authService`: `createUser({ username, password, role, doctorId?, displayName })` (password ≥ 12 chars; `bcrypt.hash(pw, 12)`); `login({ username, password })`: unknown user, inactive user or wrong password → `AppError(401,'INVALID_CREDENTIALS','Invalid username or password')` (identical message for all three); `lockedUntil > now` → 423 `ACCOUNT_LOCKED`; each failure `$inc failedLoginCount`; at 5 set `lockedUntil = now + 15 min` and reset the counter; success resets counter, sets `lastLoginAt`, returns `{ user, token }` where token = `jwt.sign({ sub, role, doctorId }, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: `${SESSION_TTL_HOURS}h` })`.
  6. Routes under `/api/auth`: `POST /login {username, password}` → sets cookie `mediq_session` (`httpOnly`, `sameSite: 'strict'`, `secure: NODE_ENV === 'production'`, `path: '/'`, `maxAge`) and returns `{ user: { id, username, displayName, role, doctorId } }`; `POST /logout` → clears cookie; `GET /me` → current user or 401.
  7. `auth.js`: `optionalAuth` (verifies the cookie with `algorithms: ['HS256']`, loads the user, requires `isActive`; sets `req.user = { id, username, displayName, role, doctorId }` or `null`; never rejects) and `requireAuth` (401 `UNAUTHENTICATED` when `req.user` is null). Mount `cookieParser()` and `optionalAuth` globally. **Do not protect any queue route in this ticket.**
  8. `createUser.js` CLI: `node src/scripts/createUser.js --username <u> --role <ROLE> [--doctorId <id>] [--displayName <n>]`; password read from env `NEW_USER_PASSWORD`; never echoed. Script `"create-user"`.
  9. `seed.js`: refuse to run when `NODE_ENV === 'production'`. Create demo users `admin` (ADMIN), `reception` (RECEPTION), `nurse` (TRIAGE_NURSE), `dr_sharma` (DOCTOR, `dr_sharma_01`) with password from `SEED_PASSWORD` or `mediq-dev-password`.
  10. Test helper: `createTestUser({ role, doctorId? })` and `agentFor(role, doctorId?)` returning a logged-in `supertest.agent`.
  11. Tests: login success sets an `HttpOnly; SameSite=Strict` cookie; wrong password and unknown user return the same 401 body; 5 failures → 423; `/me` without cookie → 401; a tampered cookie → 401; a deactivated user's valid cookie → 401; the response never contains `passwordHash`.
- **Verification**: `npm test` passes; `grep -rn "passwordHash" server/src/controllers` prints nothing.
- **Stop Condition**: a `User` model or `/api/auth` route already exists; `jsonwebtoken` major ≠ 9.

### TASK-2.3: Client login, auth context and routing

- **Goal**: Give staff a way to sign in and split the client into staff, public-display and patient entry points before the API starts rejecting anonymous callers.
- **Depends on**: 2.2, 1.11.
- **Target Files**: create `client/src/context/AuthContext.jsx`, `client/src/pages/LoginPage.jsx`, `client/src/pages/StaffApp.jsx`, `client/src/pages/PublicDisplayPage.jsx` (placeholder), `client/src/pages/PatientTokenPage.jsx` (placeholder); modify `client/src/App.jsx`, `client/src/main.jsx`, `client/src/components/Header.jsx`, `client/src/context/SocketContext.jsx`.
- **Technical Specification**:
  1. Run `npm install react-router-dom@^6.26 --prefix client`.
  2. `AuthContext`: state `{ user, status: 'loading' | 'authenticated' | 'anonymous' }`; on mount `GET /api/auth/me`; `login(username, password)`, `logout()`. Never store credentials or tokens in `localStorage`/`sessionStorage`.
  3. Routes: `/login` → `LoginPage`; `/` → `StaffApp` (redirect to `/login` when anonymous); `/display/:doctorId` → `PublicDisplayPage`; `/t/:publicId` → `PatientTokenPage`; anything else → redirect `/`.
  4. `StaffApp.jsx` = the current `AppContent` (three views, toast, footer) wrapped in `SocketProvider`. `SocketProvider` must be mounted **only** inside `StaffApp`.
  5. `Header`: show `user.displayName` + role and a "Sign out" button. For role `DOCTOR`, lock the doctor selector to `user.doctorId`.
  6. `SocketContext`: any `401` from `apiRequest` calls `logout()` and navigates to `/login`. After login the socket must reconnect so the cookie is sent (`socket.disconnect(); socket.connect()`).
  7. `LoginPage`: username + password form, error message from the envelope, disabled while submitting. Tailwind styling consistent with existing modals.
  8. Placeholders render a centered "Coming soon" card (filled in by TASK-2.7).
- **Verification**: `npm run build` exits 0; `grep -rn "localStorage\|sessionStorage" client/src` prints nothing. Manual: `npm run seed && npm run dev` → `/` redirects to `/login`; sign in as `reception` → desk loads and live updates work; sign out returns to `/login`.
- **Stop Condition**: `react-router-dom` resolves to major ≠ 6; `App.jsx` no longer contains `AppContent`.

### TASK-2.4: RBAC enforcement on queue routes

- **Goal**: Only the right staff role may call, complete, skip, triage or pause; a doctor may only control their own queue (gap G1).
- **Depends on**: 2.2, 2.3.
- **Target Files**: create `server/src/domain/permissions.js`, `server/test/rbac.test.js`; modify `server/src/middleware/auth.js`, `server/src/routes/queueRoutes.js`, `server/src/controllers/queueController.js`, `server/src/services/queueService.js`, and existing tests under `server/test/` (switch to `agentFor`).
- **Technical Specification**:
  1. `permissions.js`: `PERMISSIONS` map exactly as C3; `can(role, permission): boolean`.
  2. `requirePermission(permission)`: no `req.user` → 401; `!can(role, permission)` → 403 `FORBIDDEN`; if `req.user.role === 'DOCTOR'` and a `doctorId` is present in `req.body` or `req.params` and differs from `req.user.doctorId` → 403.
  3. Controllers build `actor = { id: req.user.id, role: req.user.role, doctorId: req.user.doctorId }` (or `{ id:'anonymous', role:'ANONYMOUS' }`). In `transitionToken`, when `actor.role === 'DOCTOR'` and `token.doctorId !== actor.doctorId` → 403 (covers routes addressed by `tokenId`).
  4. Route → permission:

     | Route | Guard |
     |---|---|
     | `GET /state/:doctorId` | `queue:read_staff` |
     | `POST /book` | public. If the caller lacks `queue:book_staff`: force `triageLevel = 'ROUTINE'`, `isWalkIn = false`, ignore `clinicId`. |
     | `POST /checkin` | `queue:checkin` |
     | `POST /emergency` | `queue:emergency` |
     | `POST /next` | `queue:call` |
     | `POST /start`, `/complete` | `queue:consult` |
     | `POST /skip`, `/no-show`, `/requeue`, `/cancel` | `queue:manage_token` |
     | `POST /toggle-pause`, `/pause`, `/resume` | `queue:control` |

  5. `rbac.test.js`: table-driven. For every route × {anonymous, RECEPTION, TRIAGE_NURSE, DOCTOR(own), DOCTOR(other), ADMIN} assert the expected 401/403/2xx-or-409 per C3. Anonymous `/book` with `triageLevel:'EMERGENCY'` yields a `ROUTINE` `BOOKED` token.
  6. Update earlier tests to authenticate with `agentFor('ADMIN')` unless they test anonymous behavior.
- **Verification**: `npm test` passes; every `router.post`/`router.get` line in `queueRoutes.js` except `/book` contains `requirePermission(`.
- **Stop Condition**: TASK-2.3 is not merged (enforcing RBAC without a login UI makes the app unusable).

### TASK-2.5: Privacy projections and public read endpoints

- **Goal**: Waiting-room screens and patient phones must never receive other patients' names, phone numbers or database ids (gap G2).
- **Depends on**: 2.4.
- **Target Files**: create `server/src/serializers/snapshotSerializers.js`, `server/src/controllers/publicController.js`, `server/src/routes/publicRoutes.js`, `server/src/schemas/publicSchemas.js`, `server/test/privacy.test.js`; modify `server/src/app.js`, `server/src/controllers/queueController.js`.
- **Technical Specification**:
  1. Serializers (pure, `// @ts-check`):
     - `maskName(name)`: split on whitespace, first letter of each of the first 3 parts, uppercase, joined as `"R. K."`; empty → `"—"`.
     - `toPublicTokenView(token)`, `toPublicSnapshot(staffSnapshot)`, `toPatientView(staffSnapshot, token)` → exactly the C8 shapes. Build new objects field by field (allow-list); never spread a token.
  2. Public routes (no auth) under `/api/public`:
     - `GET /queue/:doctorId` → `PublicSnapshot`.
     - `GET /token/:publicId` (`publicId` regex `/^[A-Za-z0-9_-]{22}$/`) → `PatientView`; unknown → 404 `TOKEN_NOT_FOUND`. The token is located by `publicId` regardless of date; `queue` comes from the token's own `(doctorId, queueDate)`.
  3. `POST /api/queue/book`: when the caller lacks `queue:book_staff`, respond with `{ publicId, displayCode, tokenNumber, patientName, status, doctorId, queueDate }` only.
  4. `privacy.test.js`: seed 3 tokens with distinctive names and phones. Assert that `JSON.stringify` of `GET /api/public/queue/:doctorId` and of another patient's `GET /api/public/token/:publicId` contains none of: the other names, any phone number, any `_id`, any `publicId` except the caller's own, `triageLevel`, `priorityScore`, `history`. Assert `maskName('Rajesh Kumar') === 'R. K.'`.
- **Verification**: `npm test` passes.
- **Stop Condition**: `StaffSnapshot` produced by `decorateSnapshot` lacks any C8 field needed by the projections.

### TASK-2.6: Socket authentication and room isolation

- **Goal**: The staff room carrying PII must be joinable only by authorized staff; everyone else gets the masked room (gaps G1, G2).
- **Depends on**: 2.5.
- **Target Files**: modify `server/src/sockets/queueSocket.js`, `server/src/services/broadcaster.js`, `server/src/middleware/auth.js`; create `server/test/socketRooms.test.js`.
- **Technical Specification**:
  1. `auth.js`: export `resolveUserFromCookieHeader(cookieHeader: string | undefined): Promise<User | null>` (shared with `optionalAuth`; parse with the `cookie` package).
  2. `io.use`: set `socket.data.user` from `socket.request.headers.cookie`. Never reject anonymous sockets.
  3. `join_doctor_room(doctorId, ack)`: staff = `user && can(user.role,'queue:read_staff') && (user.role !== 'DOCTOR' || user.doctorId === doctorId)`. Staff → join `staff:queue:{doctorId}`, send `StaffSnapshot`, ack `audience:'staff'`. Otherwise → join `public:queue:{doctorId}`, send `PublicSnapshot`, ack `audience:'public'`. `leave_doctor_room` leaves both.
  4. `broadcastQueueState`: build the staff snapshot once; emit it to the staff room and `toPublicSnapshot(...)` to the public room. `queue:next_called` → staff room with `patientName`, public room without. `queue:emergency_alert` → staff room only. Remove the old `queue:{doctorId}` room.
  5. Sessions that expire while connected: on each join re-check `socket.data.user` via `resolveUserFromCookieHeader`.
  6. Tests: anonymous socket joins → `audience:'public'` and its payloads pass the same leak assertions as TASK-2.5; a RECEPTION socket gets `audience:'staff'`; a DOCTOR of another queue gets `'public'`; an anonymous socket never receives `queue:emergency_alert`; `queue:next_called` in the public room has no `patientName`.
- **Verification**: `npm test` passes; `grep -n "queue:\${" server/src/services/broadcaster.js` shows only `staff:queue:` / `public:queue:` room names.
- **Stop Condition**: any module other than `broadcaster.js` emits to rooms.

### TASK-2.7: Public display board and patient token page

- **Goal**: Provide the real privacy-safe screens: a waiting-room board showing token codes and initials, and a per-patient page reached by a private link.
- **Depends on**: 2.6, 2.3.
- **Target Files**: create `client/src/hooks/usePublicQueue.js`; modify `client/src/pages/PublicDisplayPage.jsx`, `client/src/pages/PatientTokenPage.jsx`, `client/src/components/patient/BookingModal.jsx`.
- **Technical Specification**:
  1. `usePublicQueue(doctorId)`: its own socket (no `SocketProvider`), same reconnect options and `connect` → re-join logic as TASK-1.11, initial `GET /api/public/queue/:doctorId`, `shouldApplySnapshot` guard, 30 s polling while disconnected. Returns `{ snapshot, isConnected }`.
  2. `PublicDisplayPage` (`/display/:doctorId`): full-screen, large type. "Now Serving" = `nowServing.displayCode`; next 8 `waitingQueue` entries where `isInLine` as `displayCode` + `maskedName` + ETA; `missedTokens` strip; paused/closed banner; a visible "Reconnecting…" badge when `!isConnected`. The now-serving block is an `aria-live="assertive"` region. No full names, no phones, no controls.
  3. `PatientTokenPage` (`/t/:publicId`): fetch `GET /api/public/token/:publicId`; subscribe with `usePublicQueue(token.doctorId)`; locate own entry by `displayCode` in `waitingQueue`/`nowServing`; when the entry is in neither, refetch the token (covers `COMPLETED`, `NO_SHOW`, transfer). Render with the existing `TokenCard` and `DynamicEtaDisplay` components. 404 → "Token not found" card.
  4. `BookingModal` (staff view): after a successful booking show the patient link `${window.location.origin}/t/${publicId}` with a copy button.
- **Verification**: `npm run build` exits 0. Manual: open `/display/dr_sharma_01` in a private window (not logged in): codes and initials only; in DevTools → Network → WS frames, no full names or phone numbers appear. Call next from the staff desk → the board updates within 1 s.
- **Stop Condition**: `GET /api/public/queue/:doctorId` or the public room is not available.

### TASK-2.8: Rate limiting

- **Goal**: Unauthenticated booking, login and public reads are abuse and brute-force targets (gap G20).
- **Depends on**: 2.5.
- **Target Files**: create `server/src/middleware/rateLimit.js`, `server/test/rateLimit.test.js`; modify `server/src/app.js`, `server/src/routes/authRoutes.js`, `server/src/routes/queueRoutes.js`, `server/src/routes/publicRoutes.js`.
- **Technical Specification**:
  1. Run `npm install express-rate-limit@^7 rate-limit-redis@^4 --prefix server`.
  2. `createLimiter({ name, windowMs, max })`: `standardHeaders: true`, `legacyHeaders: false`; handler passes `AppError(429,'RATE_LIMITED','Too many requests')` to `next`. Store: `RedisStore` with `sendCommand: (...args) => redis.call(...args)` and prefix `mediq:rl:{name}:` when the Redis client is real; default memory store when it is the mock. `max` is read at request time so tests can lower it.
  3. Limits: global `/api` 300/min/IP; `POST /api/auth/login` 10 per 15 min/IP; anonymous `POST /api/queue/book` 5 per 10 min/IP (skipped for callers with `queue:book_staff`); `/api/public/*` 120/min/IP.
  4. Tests: the 11th login attempt in a window → 429 with code `RATE_LIMITED` and a `RateLimit-*` header; the 6th anonymous booking → 429; a RECEPTION agent can book 10 times.
- **Verification**: `npm test` passes.
- **Stop Condition**: `express-rate-limit` major ≠ 7 or `rate-limit-redis` major ≠ 4.

### TASK-2.9: Presence-verified patient self check-in

- **Goal**: A patient must not be able to "arrive" from home. Self check-in needs a code that is only visible inside the clinic.
- **Depends on**: 2.5, 2.7, 2.8.
- **Target Files**: create `server/src/services/checkinCode.js`, `server/test/selfCheckin.test.js`; modify `server/src/config/env.js`, `server/.env.example`, `server/src/routes/queueRoutes.js`, `server/src/routes/publicRoutes.js`, `server/src/controllers/queueController.js`, `server/src/controllers/publicController.js`, `server/src/schemas/publicSchemas.js`, `client/src/pages/PatientTokenPage.jsx`, `client/src/components/clinic/ClinicDesk.jsx`, `client/src/context/SocketContext.jsx`.
- **Technical Specification**:
  1. Env `CHECKIN_CODE_SECRET` (C5).
  2. `checkinCode.js`: `getCheckinCode(doctorId, queueDate)` = HMAC-SHA256(secret, `${doctorId}|${queueDate}`) → first 4 bytes as uint32 → `% 1_000_000` → zero-padded to 6 digits. `verifyCheckinCode(doctorId, queueDate, code)` uses `crypto.timingSafeEqual` on equal-length buffers.
  3. `GET /api/queue/checkin-code/:doctorId` (`queue:checkin`) → `{ code, date }`.
  4. `POST /api/public/checkin { publicId, checkinCode: /^\d{6}$/ }`: load the token by `publicId`; `token.queueDate` must be today (else 409 `ILLEGAL_TRANSITION`); bad code → 403 `INVALID_CHECKIN_CODE`; then `checkInToken` with `actor = { id: 'patient', role: 'ANONYMOUS' }`; broadcast; respond with `PatientView`. Limiter: 10 per 10 min/IP.
  5. Client: `ClinicDesk` shows today's check-in code in the top banner (staff only). `PatientTokenPage` shows a 6-digit input + "Confirm arrival" for `BOOKED` tokens.
  6. Tests: correct code → token `WAITING`; wrong code → 403 and the token stays `BOOKED`; yesterday's token → 409; the code differs between two doctors and between two dates; an anonymous call to the staff code endpoint → 401.
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: `PatientTokenPage.jsx` is still the placeholder.

### TASK-2.10: Append-only audit trail

- **Goal**: A hospital must be able to answer "who changed this patient's status, and when" for every action, including logins and queue control.
- **Depends on**: 2.4.
- **Target Files**: create `server/src/models/AuditEvent.js`, `server/src/services/auditService.js`, `server/src/routes/adminRoutes.js`, `server/src/controllers/adminController.js`, `server/test/audit.test.js`; modify `server/src/services/queueService.js`, `server/src/services/authService.js`, `server/src/app.js`.
- **Technical Specification**:
  1. ```ts
     interface AuditEvent { at: Date; actorId: string; actorRole: string; action: string;
       doctorId?: string; queueDate?: string; tokenId?: string; tokenNumber?: number;
       meta?: Record<string, string | number | boolean>; ip?: string }
     ```
     Index `{ doctorId: 1, queueDate: 1, at: -1 }`. The model exposes no update or delete helper.
  2. `auditService.record(event)`: inserts; on any failure logs and resolves (never throws, never blocks a mutation). `meta` must not contain `patientName` or `phoneNumber`; strip those keys defensively.
  3. Actions: `TOKEN_BOOKED`, `TOKEN_TRANSITION` (meta `{ from, to, reason }`), `QUEUE_STATUS_CHANGED` (meta `{ from, to }`), `LOGIN_SUCCEEDED`, `LOGIN_FAILED` (meta `{ username }`), `ACCOUNT_LOCKED`, `USER_CREATED`. Call `record` after the successful write in each service function.
  4. `GET /api/admin/audit?doctorId&date&limit` (`admin:all`; `limit` ≤ 200, default 50), newest first.
  5. Tests: a full lifecycle writes one `TOKEN_BOOKED` and four `TOKEN_TRANSITION` events with the right actor ids; failed login writes `LOGIN_FAILED`; `JSON.stringify` of all audit docs contains no seeded patient name or phone; non-admin → 403; when `AuditEvent.create` is stubbed to throw, the mutation still returns 2xx.
- **Verification**: `npm test` passes.
- **Stop Condition**: an `/api/admin` router already exists.

### TASK-2.11: PII retention job

- **Goal**: Patient names and phone numbers must not be kept forever in an operational queue database.
- **Depends on**: 1.8.
- **Target Files**: create `server/src/scripts/purgePii.js`, `server/test/purgePii.test.js`; modify `server/src/models/Token.js`, `server/src/config/env.js`, `server/.env.example`, `server/package.json`.
- **Technical Specification**:
  1. Env `PII_RETENTION_DAYS` (C5). `Token.piiPurgedAt: Date`.
  2. `purgePii({ now = new Date() } = {})`: `cutoff = getClinicDateString(now − PII_RETENTION_DAYS days)`. `updateMany({ queueDate: { $lt: cutoff }, piiPurgedAt: { $exists: false } }, { $set: { patientName: 'REDACTED', phoneNumber: '', piiPurgedAt: now }, $unset: { idempotencyKey: '', publicId: '' } })`. Returns `{ purged: number }`. Idempotent. The CLI wrapper prints only the count. Script `"purge-pii"`.
  3. Tests: a token 31 days old is redacted and loses `publicId`; a 29-day-old token is untouched; a second run purges 0.
- **Verification**: `npm test` passes.
- **Stop Condition**: `queueDate` is not present on `Token`.

---

# Phase 3 — Hospital Edge Cases & UX Polish

### TASK-3.1: Triage levels, re-triage and emergency handling

- **Goal**: Support a triage nurse step and priority escalation instead of a single hard-coded "emergency" flag.
- **Depends on**: 2.4.
- **Target Files**: modify `server/src/services/queueService.js`, `server/src/controllers/queueController.js`, `server/src/routes/queueRoutes.js`, `server/src/schemas/queueSchemas.js`, `server/src/config/env.js`, `server/.env.example`, `client/src/context/SocketContext.jsx`, `client/src/components/clinic/QueueTable.jsx`, `client/src/components/clinic/EmergencyModal.jsx`, `client/src/utils/formatters.js`; create `server/test/triage.test.js`.
- **Technical Specification**:
  1. Env `TRIAGE_REQUIRED` (C5). When true, `checkInToken` moves `BOOKED → CHECKED_IN` (`checkInTime = now`, no `queuedAt`); when false it stays `BOOKED → WAITING`.
  2. `triageToken({ doctorId, tokenId, triageLevel, actor })` and `POST /api/queue/triage { doctorId, tokenId, triageLevel }` (`queue:triage`):
     - `CHECKED_IN` → transition to `WAITING`, set `triageLevel`, `priorityScore`, `triagedAt = now`, `queuedAt = now`.
     - `WAITING` → no status change: `findOneAndUpdate({ _id, status: 'WAITING' }, { $set: { triageLevel, priorityScore, triagedAt }, $push: { history: { from: 'WAITING', to: 'WAITING', reason: 'RETRIAGE:' + triageLevel, … } } })`; `null` → 409 `STALE_STATE`. `queuedAt` is preserved.
     - any other status → 409 `ILLEGAL_TRANSITION`.
     - If the new level is `EMERGENCY`, broadcast `queue:emergency_alert`.
  3. Emergency policy (document in code comment): never interrupts `IN_CONSULTATION`; is first in `WAITING`; if another token is `CALLED`, staff may use `POST /api/queue/revert-call { doctorId }` (`queue:call`): `CALLED → WAITING` keeping the original `queuedAt`, `currentServingToken = 0`.
  4. Client: `QueueTable` gets a triage `<select>` per row (ROUTINE/URGENT/EMERGENCY) visible to roles with `queue:triage`; `CHECKED_IN` rows are labelled "Awaiting triage"; `EmergencyModal` unchanged in behavior; add an `URGENT` badge style.
  5. Tests: with `TRIAGE_REQUIRED=true`, check-in → `CHECKED_IN`, `/next` does not call it, triage → `WAITING`; re-triaging the 3rd waiting patient to `URGENT` moves them ahead of `ROUTINE` but behind `EMERGENCY`; two `EMERGENCY` tokens are served in `queuedAt` order; revert-call then `/next` calls the emergency; RECEPTION calling `/triage` → 403.
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: `priorityScore` is computed anywhere other than from `PRIORITY_SCORE[triageLevel]`.

### TASK-3.2: No-show grace period and sweeper

- **Goal**: A called patient who does not appear must stop blocking the doctor after a fixed grace period, without staff having to remember to press Skip (gap G16).
- **Depends on**: 1.9, 2.10.
- **Target Files**: create `server/src/services/sweeper.js`, `server/test/noShowSweeper.test.js`; modify `server/src/server.js`, `server/src/services/queueService.js`, `server/src/config/env.js`, `server/.env.example`, `client/src/components/clinic/ActiveConsultationCard.jsx`.
- **Technical Specification**:
  1. Env `NO_SHOW_GRACE_SECONDS` (C5).
  2. `sweeper.js`: `runSweepOnce(now = new Date()): Promise<{ noShows: number }>` — find tokens `{ status: 'CALLED', calledAt: { $lt: now − grace } }` (all doctors, today's `queueDate`); for each call `markNoShow({ doctorId, tokenId, actor: { id: 'sweeper', role: 'SYSTEM' }, reason: 'GRACE_EXPIRED' })`, then `broadcastQueueState(doctorId)`. A 409 from a lost race is ignored. `startSweeper({ intervalMs = 15000 })` returns `stop()`; uses `setInterval(...).unref()`; overlapping runs are skipped with an in-flight flag.
  3. `server.js` starts the sweeper after listen. `createApp` and tests never start it; tests call `runSweepOnce(now)` with an injected time.
  4. Snapshot: `currentlyServing.graceExpiresAt` (ISO) when status is `CALLED`.
  5. Client: `ActiveConsultationCard` shows a countdown to `graceExpiresAt` while `CALLED`.
  6. Multi-instance safety comes from the compare-and-set in `transitionToken`; do not add a leader election.
  7. Tests: a token called at `t0` is still `CALLED` after `runSweepOnce(t0 + grace − 1 s)` and `NO_SHOW` after `runSweepOnce(t0 + grace + 1 s)`; its last history entry has `actorRole: 'SYSTEM'` and reason `GRACE_EXPIRED`; the slot is free (`/next` succeeds); a token that was started (`IN_CONSULTATION`) is never swept; two concurrent `runSweepOnce` calls produce exactly one `NO_SHOW` transition.
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: `calledAt` is not set by `callNextPatient`.

### TASK-3.3: Doctor and department directory

- **Goal**: Remove hard-coded doctors, rooms and clinic names, and stop the API from creating a queue for any arbitrary string (gaps G15, G17).
- **Depends on**: 2.5.
- **Target Files**: create `server/src/models/Doctor.js`, `server/src/services/doctorService.js`, `server/test/doctors.test.js`; modify `server/src/services/queueService.js`, `server/src/controllers/publicController.js`, `server/src/routes/publicRoutes.js`, `server/src/seed.js`, `server/src/serializers/snapshotSerializers.js`, `client/src/components/Header.jsx`, `client/src/components/clinic/ClinicDesk.jsx`, `client/src/components/patient/DynamicEtaDisplay.jsx`, `client/src/components/patient/PatientMobileView.jsx`, `client/src/components/patient/BookingModal.jsx`, `client/src/context/SocketContext.jsx`, `client/src/pages/PublicDisplayPage.jsx`.
- **Technical Specification**:
  1. ```ts
     interface Doctor { doctorId: string /* unique */; name: string; departmentId: string; departmentName: string;
       clinicId: string; clinicName: string; room: string; tokenPrefix: string /* /^[A-Z]{1,3}$/ */;
       defaultConsultMinutes: number /* default 10 */; isActive: boolean }
     ```
  2. `doctorService.getActiveDoctor(doctorId)` → doc or `AppError(404,'DOCTOR_NOT_FOUND')`; in-process cache with 60 s TTL and an exported `clearDoctorCache()` for tests.
  3. `queueService`: `getQueueSnapshot`, `bookToken`, `setQueueStatus` call `getActiveDoctor` first. `QueueState` upserts take `clinicId` from the doctor and seed `recentConsultationDurations: [doctor.defaultConsultMinutes]`. `displayCode = doctor.tokenPrefix + '-' + padded number`.
  4. Snapshots gain `doctor: { doctorId, name, departmentId, departmentName, clinicName, room }` (staff and public).
  5. `GET /api/public/doctors` → active doctors: `{ doctorId, name, departmentId, departmentName, clinicName, room }[]`.
  6. Seed: `dr_sharma_01` (Dr. Ananya Sharma, `cardiology`/Cardiology, Apollo Health Clinic, Room 3, prefix `C`) and `dr_mehta_02` (Dr. Rajesh Mehta, `orthopedics`/Orthopedics, Room 5, prefix `O`).
  7. Client: the doctor `<select>` in `Header` is populated from `/api/public/doctors`; every hard-coded doctor, clinic, department and room string is replaced by `queueState.doctor.*`.
  8. Test helper: `createTestDoctor(overrides)`; update earlier tests to create their doctor in `beforeEach`.
  9. Tests: `GET /state/unknown_doc` → 404 `DOCTOR_NOT_FOUND` and no `QueueState` document is created; booking for an inactive doctor → 404; `displayCode` uses the prefix (`C-001`).
- **Verification**: `npm test` passes; `npm run build` exits 0; `grep -rn "Ananya\|Apollo\|Room 3\|dr_mehta" client/src` prints only the default-selection line in `SocketContext.jsx` (or nothing).
- **Stop Condition**: a `Doctor` model already exists.

### TASK-3.4: Doctor offline — pause with reason, close, reopen

- **Goal**: When a doctor leaves mid-shift the queue must stop safely, tell patients, and free a called patient (gap G17).
- **Depends on**: 3.1, 3.3.
- **Target Files**: modify `server/src/models/QueueState.js`, `server/src/services/queueService.js`, `server/src/controllers/queueController.js`, `server/src/routes/queueRoutes.js`, `server/src/schemas/queueSchemas.js`, `server/src/serializers/snapshotSerializers.js`, `client/src/context/SocketContext.jsx`, `client/src/components/clinic/ControlBar.jsx`, `client/src/components/patient/DynamicEtaDisplay.jsx`, `client/src/pages/PublicDisplayPage.jsx`; create `server/test/doctorOffline.test.js`.
- **Technical Specification**:
  1. `QueueState`: `pauseReason` (String, ≤120), `expectedResumeAt` (Date).
  2. `POST /pause { doctorId, reason?, expectedResumeAt? (ISO, must be in the future) }` stores both; `/resume` clears both. Snapshots (staff + public) expose `pauseReason` and `expectedResumeAt`.
  3. `closeQueue({ doctorId, interruptActive = false, reason, actor })` → `POST /api/queue/close` (`queue:control`): inside the lock — a `CALLED` token → `WAITING` (keep `queuedAt`, reason `'DOCTOR_OFFLINE'`); an `IN_CONSULTATION` token → if `!interruptActive` 409 `ACTIVE_SLOT_OCCUPIED`, else `IN_CONSULTATION → WAITING` (keep `queuedAt`, `$unset consultationStartTime`, no duration recorded); then status `CLOSED`, `currentServingToken = 0`.
  4. `reopenQueue({ doctorId, actor })` → `POST /api/queue/reopen`: `CLOSED → ACTIVE`.
  5. While `CLOSED`: `bookToken` → 409 `QUEUE_CLOSED`; `callNextPatient` → 409 `QUEUE_CLOSED`; check-in and triage still work (patients keep their place for a transfer).
  6. Client: `ControlBar` gets "Go Offline" (confirm dialog with an "interrupt active consultation" checkbox) and "Reopen"; pause asks for an optional reason and resume time; patient and public views show "Doctor unavailable — please wait for reception" when `CLOSED`, and the resume time when paused.
  7. Tests: close with a `CALLED` token → it is `WAITING` and still first in line; close with `IN_CONSULTATION` and no flag → 409; with the flag → the token is first in line and `recentConsultationDurations` is unchanged; booking while closed → 409; reopen → `/next` works; `expectedResumeAt` in the past → 400.
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: the `QueueState` status enum does not include `CLOSED`.

### TASK-3.5: Transfer patients between doctors

- **Goal**: When a doctor goes offline or is overloaded, reception must move waiting patients to another doctor without losing their place in line.
- **Depends on**: 3.4.
- **Target Files**: modify `server/src/models/Token.js`, `server/src/services/queueService.js`, `server/src/services/queueLock.js`, `server/src/controllers/queueController.js`, `server/src/routes/queueRoutes.js`, `server/src/schemas/queueSchemas.js`, `client/src/context/SocketContext.jsx`, `client/src/components/clinic/QueueTable.jsx`; create `server/test/transfer.test.js`.
- **Technical Specification**:
  1. `queueLock.js`: `withQueueLocks(pairs: { doctorId, queueDate }[], fn)` — acquires locks sequentially in ascending `doctorId` order (prevents deadlock), releases in reverse.
  2. `Token.transferredFrom` (C9).
  3. `transferTokens({ fromDoctorId, toDoctorId, tokenIds?, actor })` → `POST /api/queue/transfer` (`queue:transfer`):
     - Both doctors active and same `clinicId` (else 400 `VALIDATION_ERROR`); `from !== to`; target queue status ≠ `CLOSED` (409 `QUEUE_CLOSED`).
     - Candidates: today's tokens of `from` with status in `BOOKED, CHECKED_IN, WAITING` (all, or only `tokenIds`; any listed id not eligible → 409 `ILLEGAL_TRANSITION` and nothing is moved).
     - For each, in current queue order: issue a number from the target (`$inc lastIssuedToken`), then `findOneAndUpdate({ _id, doctorId: from, status: <current> }, { $set: { doctorId: to, tokenNumber, displayCode, transferredFrom }, $push: { history: { from: status, to: status, reason: 'TRANSFER:' + from + '>' + to, … } } })`. Status, `queuedAt`, `triageLevel`, `publicId` are unchanged.
     - Bump both versions; broadcast both queues. Returns `{ moved: number }`.
  4. Client: `QueueTable` header gets "Transfer waiting patients…" (roles with `queue:transfer`): pick a target doctor from `/api/public/doctors`, confirm, show the moved count.
  5. Tests: 3 waiting tokens moved keep their relative order in the target and sort among the target's existing patients by `queuedAt`; `publicId` is unchanged and `GET /api/public/token/:publicId` now returns the new `doctorId` and `displayCode`; a `CALLED` token id in `tokenIds` → 409 and nothing moved; transfer to a `CLOSED` queue → 409; DOCTOR role → 403; A→B and B→A in parallel both finish (no deadlock).
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: `withQueueLock` signature differs from TASK-1.7.

### TASK-3.6: Department routing and department display

- **Goal**: Let reception book "Cardiology, any doctor" and show one waiting-room screen per department with several rooms.
- **Depends on**: 3.5.
- **Target Files**: modify `server/src/services/queueService.js`, `server/src/services/doctorService.js`, `server/src/schemas/queueSchemas.js`, `server/src/controllers/queueController.js`, `server/src/controllers/publicController.js`, `server/src/routes/publicRoutes.js`, `server/src/serializers/snapshotSerializers.js`, `server/src/sockets/queueSocket.js`, `server/src/services/broadcaster.js`, `client/src/App.jsx`; create `client/src/pages/DepartmentDisplayPage.jsx`, `server/test/departmentRouting.test.js`.
- **Technical Specification**:
  1. `bookBody`: exactly one of `doctorId` or `departmentId` (`/^[A-Za-z0-9_-]{2,64}$/`).
  2. `chooseDoctorForDepartment(departmentId)`: active doctors of the department whose queue today is not `CLOSED`; `load = (count(WAITING) + (activeSlot ? 1 : 0)) × wmaMinutes`; pick the minimum; tie → smallest `doctorId`. None available → 409 `QUEUE_CLOSED`.
  3. ```ts
     interface DepartmentSnapshot { departmentId: string; departmentName: string; generatedAt: string;
       doctors: { doctorId: string; name: string; room: string; status: 'ACTIVE'|'PAUSED'|'CLOSED';
                  nowServing: PublicSnapshot['nowServing']; nextUp: { displayCode: string }[] /* max 3 */;
                  waitingCount: number }[] }
     ```
     `GET /api/public/department/:departmentId` returns it (404 `NOT_FOUND` when no active doctor).
  4. Socket: `join_department_room(departmentId, ack)` → room `public:dept:{departmentId}`. `broadcastQueueState(doctorId)` additionally emits `dept:state_updated` with a fresh `DepartmentSnapshot` to the doctor's department room.
  5. Client: route `/display/department/:departmentId` → `DepartmentDisplayPage`: one large card per doctor (room, now serving, next up), same reconnect behavior as `usePublicQueue`.
  6. Tests: with doctor A (3 waiting) and B (1 waiting) in one department, a department booking goes to B; when B is `CLOSED` it goes to A; both closed → 409; the department snapshot passes the TASK-2.5 leak assertions; sending both `doctorId` and `departmentId` → 400.
- **Verification**: `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: `Doctor.departmentId` does not exist.

### TASK-3.7: ETA engine v2 and periodic ETA refresh

- **Goal**: ETAs shown to patients must count only people actually in line, survive overruns and pauses, and keep moving between events (gaps G10, G18).
- **Depends on**: 3.4.
- **Target Files**: modify `server/src/services/etaEngine.js`, `server/src/services/queueService.js`, `server/src/services/sweeper.js`, `server/src/serializers/snapshotSerializers.js`, `server/src/config/env.js`, `server/.env.example`, `client/src/components/patient/DynamicEtaDisplay.jsx`, `client/src/components/clinic/QueueTable.jsx`; create `server/test/etaEngine.test.js`.
- **Technical Specification**:
  1. `calculateWMA(durations)`: signature and weights unchanged. Add a second optional argument `fallbackMinutes = 10` used when the array is empty.
  2. Duration hygiene in `completeConsultation`: `minutes = round1(elapsedMs / 60000)`; if `minutes < 1` do **not** push (mis-click); push `min(minutes, 60)`.
  3. ```ts
     calculateQueueETAs(p: { waiting: Token[]; notInLine: Token[]; active: Token | null; wma: number;
       queueStatus: 'ACTIVE'|'PAUSED'|'CLOSED'; expectedResumeAt?: string | null; now: Date })
       : (Token & EtaFields & { etaLowMinutes: number|null; etaHighMinutes: number|null; etaConfidence: 'NORMAL'|'LOW' })[]
     ```
     - `activeRemaining`: no active → 0; `CALLED` → `wma`; `IN_CONSULTATION` with `elapsed < wma` → `wma − elapsed`; overrun → `max(1, 0.2 × wma)`.
     - `pauseDelay`: `PAUSED` with future `expectedResumeAt` → minutes until then; else 0.
     - Position `i` counts `waiting` first, then `notInLine` continuing the index. `wait = pauseDelay + activeRemaining + i × wma`, rounded to 1 decimal.
     - `etaLowMinutes = round(wait × 0.8)`, `etaHighMinutes = round(wait × 1.25)`.
     - `etaConfidence = 'LOW'` when `PAUSED` without `expectedResumeAt` or when fewer than 3 real durations exist.
     - `CLOSED` → `estimatedWaitMinutes`, `projectedTime`, low/high all `null`.
     - The old parameter names (`waitingTokens`, `currentlyServing`) are removed; update the single caller.
  4. ETA tick: env `ETA_TICK_SECONDS`. In `sweeper.js`, `startEtaTicker(io)`: every tick, for each room named `staff:queue:*` or `public:queue:*` that has members, call `broadcastQueueState(doctorId)` once per doctor. Same `version`, new `generatedAt`. Started from `server.js` only.
  5. Public projections include `etaLowMinutes`, `etaHighMinutes`, `etaConfidence`.
  6. Client: show "~{low}–{high} mins" and, for `LOW` confidence, the note "Estimate may change".
  7. Tests (pure, with injected `now`): each `activeRemaining` branch; a `BOOKED` token behind 2 waiting has `tokensAhead === 2`; pause delay added; `CLOSED` → nulls; a 0.4-minute consultation does not change `recentConsultationDurations`; a 95-minute one is stored as 60.
- **Verification**: `cd server && NODE_ENV=test node --test test/etaEngine.test.js` → 0 failures; `npm test` passes; `grep -n "Date.now()" server/src/services/etaEngine.js` prints nothing.
- **Stop Condition**: `calculateWMA` weights are not `[0.1, 0.2, 0.3, 0.4]`.

### TASK-3.8: End-of-day rollover

- **Goal**: Unfinished tokens from previous days must be closed out deterministically so reports and retention are correct.
- **Depends on**: 3.2.
- **Target Files**: modify `server/src/services/sweeper.js`, `server/src/services/queueService.js`, `server/src/models/Token.js`; create `server/test/dayRollover.test.js`.
- **Technical Specification**:
  1. `Token.autoClosed: Boolean` (default false).
  2. `closePastDays(now = new Date()): Promise<{ noShow: number; autoCompleted: number }>` in `queueService.js`: `today = getClinicDateString(now)`; for tokens with `queueDate < today`:
     - `BOOKED`, `CHECKED_IN`, `WAITING`, `CALLED` → `NO_SHOW` via `transitionToken` (actor `{ id: 'day-close', role: 'SYSTEM' }`, reason `'DAY_CLOSED'`).
     - `IN_CONSULTATION` → `COMPLETED` with `autoClosed: true`, `consultationEndTime = now`; **no** duration pushed.
     - Process in batches of 200; ignore 409s from lost races.
  3. The sweeper runs `closePastDays` once at start and then every 60 min. No broadcast is needed (past days are not displayed).
  4. Tests: yesterday's tokens in each of the five states end as specified; today's tokens are untouched; a second run changes 0 documents; durations arrays are unchanged.
- **Verification**: `npm test` passes.
- **Stop Condition**: `sweeper.js` does not exist.

### TASK-3.9: UX polish and accessibility

- **Goal**: Make staff and public screens safe to operate under clinic conditions: clear state, clear failures, readable from a distance.
- **Depends on**: 3.7.
- **Target Files**: modify `client/src/pages/StaffApp.jsx`, `client/src/pages/PublicDisplayPage.jsx`, `client/src/pages/PatientTokenPage.jsx`, `client/src/components/clinic/ControlBar.jsx`, `client/src/components/clinic/QueueTable.jsx`, `client/src/components/Header.jsx`, `client/src/context/SocketContext.jsx`, `client/src/index.css`.
- **Technical Specification**:
  1. Stale-data banner on all three surfaces when disconnected for more than 10 s: "Live updates interrupted — showing data from HH:MM" (uses `snapshot.generatedAt`).
  2. Destructive staff actions (No-Show, Cancel, Go Offline, Transfer) require a confirm dialog naming the token code.
  3. Role-aware UI: hide controls the current role cannot use (derive from a client copy of the C3 map in `client/src/utils/permissions.js`; the server remains the authority).
  4. Toasts: `role="status"`, no `animate-bounce`, dismiss button, 5 s auto-dismiss, queue of at most 3.
  5. All icon-only buttons get `aria-label`; all form inputs have associated `<label htmlFor>`; focus is trapped inside open modals and returned on close; Escape closes modals.
  6. Public display: minimum font size 2rem for codes, WCAG AA contrast, no animation faster than 1 s; optional voice announcement of `displayCode` through `window.speechSynthesis` when `import.meta.env.VITE_ENABLE_VOICE === 'true'` (never speaks names).
  7. `PatientTokenPage`: when status becomes `CALLED`, call `navigator.vibrate?.(300)` and set `document.title` to "Your turn — {displayCode}".
- **Verification**: `npm run build` exits 0; `grep -rn "animate-bounce" client/src` prints nothing; `grep -rn "<button" client/src | grep -c "aria-label\|>[^<]*[A-Za-z]"` is reviewed manually against the icon-only buttons. Manual keyboard pass: every staff action reachable by Tab/Enter.
- **Stop Condition**: `client/src/utils/permissions.js` already exists with different contents than C3.

---

# Phase 4 — Testing, Docker & Deployment

### TASK-4.1: Structured logging with PII redaction

- **Goal**: Replace emoji `console.log` with JSON logs that can be shipped and searched, and that can never contain patient data.
- **Depends on**: 1.3.
- **Target Files**: create `server/src/utils/logger.js`, `server/test/logging.test.js`; modify `server/src/app.js`, `server/src/config/env.js`, `server/.env.example`, and every file in `server/src` that calls `console.*` (except `seed.js` and `src/scripts/*`).
- **Technical Specification**:
  1. Run `npm install pino@^9 pino-http@^10 --prefix server` and `npm install --save-dev pino-pretty@^11 --prefix server`.
  2. Env `LOG_LEVEL`. `logger.js`: `pino({ level: NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL, redact: { paths: ['req.headers.cookie','req.headers.authorization','res.headers["set-cookie"]','*.patientName','*.phoneNumber','*.password','*.publicId','*.checkinCode'], censor: '[REDACTED]' } })`. Pretty transport only when `NODE_ENV === 'development'` (dynamic transport target `'pino-pretty'`).
  3. `pino-http` in `createApp`: `genReqId` = incoming `X-Request-Id` if it matches `/^[A-Za-z0-9-]{8,64}$/`, else `crypto.randomUUID()`; echo it as the `X-Request-Id` response header; `autoLogging.ignore` for `/health*`; never log request bodies; `customProps` adds `userId` and `role`.
  4. Replace all `console.*` in scope with `logger.info/warn/error({ ...context }, 'message')`. Context may contain `doctorId`, `tokenId`, `tokenNumber`, `version` — never names or phones. `errorHandler` logs 5xx with `err` and `reqId`.
  5. Test: with a writable stream as destination, logging `{ token: { patientName: 'X', phoneNumber: '1' } }` outputs `[REDACTED]` for both; a request returns an `X-Request-Id` header.
- **Verification**: `npm test` passes; `grep -rn "console\." server/src --include=*.js | grep -v "src/scripts/" | grep -v "seed.js"` prints nothing.
- **Stop Condition**: `pino` major ≠ 9.

### TASK-4.2: Real health checks and graceful shutdown

- **Goal**: Orchestrators need truthful liveness/readiness, and a deploy must not cut in-flight requests or leave sockets hanging (gap G21).
- **Depends on**: 4.1.
- **Target Files**: create `server/src/controllers/healthController.js`, `server/test/healthReady.test.js`; modify `server/src/app.js`, `server/src/server.js`, `server/src/config/db.js`, `server/src/config/redis.js`.
- **Technical Specification**:
  1. `GET /health` — unchanged body (legacy liveness). `GET /health/live` → 200 `{ status: 'ok' }`.
  2. `GET /health/ready` → checks, each with a 1 s timeout: Mongo (`mongoose.connection.readyState === 1` and `db.admin().ping()`), Redis (`ping`). Body `{ status: 'ready' | 'not_ready', checks: { mongo: 'ok'|'fail', redis: 'ok'|'fail'|'mock' }, version: <package.json version>, uptimeSeconds }`. HTTP 200 only when Mongo is ok **and** (Redis is ok or `NODE_ENV !== 'production'`); otherwise 503 with code `NOT_READY`.
  3. `server.js`: on `SIGTERM`/`SIGINT` run once: mark not-ready (ready endpoint returns 503), stop sweeper/ticker, `io.close()`, `httpServer.close()`, `mongoose.disconnect()`, `redis.quit()`, then `process.exit(0)`; force `process.exit(1)` after 10 s. `unhandledRejection` and `uncaughtException` → log fatal and exit 1.
  4. `db.js`/`redis.js`: export `closeDB()` (exists) and `closeRedis()`.
  5. Tests: ready → 200 with `mongo: 'ok'`; after `mongoose.disconnect()` → 503 `NOT_READY` (reconnect in `after`).
- **Verification**: `npm test` passes. Manual: `npm run dev:server`, then `kill -TERM <pid>` → process exits with code 0 within 10 s and logs a shutdown line.
- **Stop Condition**: `/health` response body differs from `{ status: 'OK', message: 'MediQ Server operational' }`.

### TASK-4.3: Working lint for server and client

- **Goal**: `npm run lint` is currently broken (ESLint is not installed). Budget models need a fast static safety net.
- **Depends on**: none (can run any time after 1.1).
- **Target Files**: create `eslint.config.js` (repo root); modify `package.json`, `client/package.json`.
- **Technical Specification**:
  1. Run `npm install --save-dev eslint@^9 @eslint/js@^9 globals@^15 eslint-plugin-react@^7 eslint-plugin-react-hooks@^5` (repo root, no `--prefix`).
  2. Flat config: ignore `**/node_modules/**`, `**/dist/**`, `docs/**`. Block 1 `server/**/*.js`: `js.configs.recommended`, `globals.node`, `sourceType: 'module'`. Block 2 `client/src/**/*.{js,jsx}`: recommended + react (`jsx-runtime`) + react-hooks, `globals.browser`, `settings.react.version: 'detect'`. Rules for both: `no-unused-vars: ['error', { argsIgnorePattern: '^_' }]`, `eqeqeq: 'error'`, `no-console: ['error', { allow: ['warn','error'] }]` with an override turning `no-console` off for `server/src/seed.js` and `server/src/scripts/**`.
  3. Scripts: root `"lint": "eslint ."`; client `"lint": "eslint --config ../eslint.config.js src"`.
  4. Fix every reported error by changing code minimally (remove unused imports, etc.). Do not add `eslint-disable` comments except on a line with a written justification.
- **Verification**: `npm run lint` exits 0; `npm test` passes; `npm run build` exits 0.
- **Stop Condition**: more than 100 errors remain after removing unused imports/variables (report the rule breakdown instead of mass-editing).

### TASK-4.4: End-to-end integration suite (HTTP + WebSocket)

- **Goal**: Prove the full patient journey and the realtime contract in one automated suite that fails if any layer regresses.
- **Depends on**: 3.8.
- **Target Files**: create `server/test/e2e/patientJourney.test.js`, `server/test/e2e/realtimeContract.test.js`, `server/test/helpers/socketClient.js`.
- **Technical Specification**:
  1. `socketClient.js`: `connectSocket(baseUrl, { cookie? })` → connected client (`transports: ['websocket']`, `extraHeaders` for the cookie); `nextEvent(socket, name, timeoutMs = 2000)` → promise of the next payload; `joinQueue(socket, doctorId)` → ack.
  2. `patientJourney`: anonymous book → staff check-in (or self check-in with code) → triage URGENT → `/next` → `/start` → `/complete`. After every step assert: the HTTP status, the token status, `version` increased by exactly 1, one staff `queue:state_updated` and one public `queue:state_updated` arrived with that version, and the public payload passes the leak assertions.
  3. `realtimeContract`: (a) two staff sockets and one public socket all converge to the same `version` after 10 mixed mutations; (b) a socket that disconnects during 3 mutations receives the latest snapshot on re-join; (c) a snapshot with a lower `version` than one already received is never emitted to the same socket by the server; (d) a public socket never receives `queue:emergency_alert`; (e) leaving a room stops delivery.
  4. No sleeps: await `nextEvent`.
- **Verification**: `npm test` passes with both files reporting ≥ 8 passing subtests in total; run the suite 5 times in a row (`for i in 1 2 3 4 5; do npm test || break; done`) with no failure.
- **Stop Condition**: a flaky test (passes on re-run without code change) — report it, do not add retries or sleeps.

### TASK-4.5: Concurrency and race-condition suite

- **Goal**: Demonstrate with tests that simultaneous check-ins, calls and completions cannot corrupt the queue.
- **Depends on**: 4.4.
- **Target Files**: create `server/test/concurrency.test.js`.
- **Technical Specification** (each case fires requests with `Promise.all`):
  1. 50 parallel `POST /book` → 50 distinct `tokenNumber`s, exactly `1..50`; `lastIssuedToken === 50`.
  2. With 5 `WAITING` tokens, 20 parallel `POST /next` → exactly one response carries a token; all others are 409 (`ACTIVE_SLOT_OCCUPIED`/`STALE_STATE`) or 503 `QUEUE_BUSY`; exactly one token is `CALLED` in the database.
  3. 10 parallel `POST /complete` on one `IN_CONSULTATION` token → exactly one 200; `recentConsultationDurations` grew by exactly 1.
  4. 10 parallel `POST /checkin` for the same token → all 2xx; the token has exactly one `BOOKED → WAITING` history entry.
  5. Parallel `/next` and `/emergency` → no token is lost: every booked token is in exactly one status and `count(activeSlot: true) <= 1`.
  6. Lock disabled (stub `redis.set` to reject, forcing fail-open) → cases 2 and 3 still hold (proves the compare-and-set + unique index guarantee).
  7. Final invariant check helper `assertQueueInvariants(doctorId)`: at most one `activeSlot`; `activeSlot === isActiveSlot(status)` for every token; no duplicate `tokenNumber`; every token's `history` is a valid path through C1.
- **Verification**: `cd server && NODE_ENV=test node --test test/concurrency.test.js` → 0 failures, 10 consecutive runs.
- **Stop Condition**: any case fails — this is a real defect in TASK-1.8; report the failing case and observed database state. Do not loosen the assertion.

### TASK-4.6: Dockerfiles and Docker Compose parity stack

- **Goal**: One command must bring up the same topology locally and in staging: real MongoDB, real Redis, server, static client behind a reverse proxy.
- **Depends on**: 4.2.
- **Target Files**: create `server/Dockerfile`, `server/.dockerignore`, `client/Dockerfile`, `client/.dockerignore`, `client/nginx.conf`, `docker-compose.yml`, `.env.compose.example`.
- **Technical Specification**:
  1. `server/Dockerfile`: `node:22-bookworm-slim`; `WORKDIR /app`; copy `package*.json`; `npm ci --omit=dev`; copy `src`; `ENV NODE_ENV=production`; `USER node`; `EXPOSE 5001`; `HEALTHCHECK` calling `/health/ready` with `node -e "fetch('http://127.0.0.1:5001/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`; `CMD ["node","src/server.js"]`.
  2. `client/Dockerfile`: stage 1 `node:22-bookworm-slim` → `npm ci` → `npm run build`; stage 2 `nginx:1.27-alpine` serving `/usr/share/nginx/html` with `client/nginx.conf`.
  3. `nginx.conf`: SPA fallback (`try_files $uri /index.html`); `location /api/` and `location /health` → `proxy_pass http://server:5001`; `location /socket.io/` with `proxy_http_version 1.1`, `Upgrade`/`Connection "upgrade"` headers and `proxy_read_timeout 60s`; forward `X-Forwarded-For` and `X-Forwarded-Proto`.
  4. `docker-compose.yml` services: `mongo` (`mongo:7`, named volume, healthcheck `mongosh --quiet --eval "db.adminCommand('ping').ok"`), `redis` (`redis:7-alpine`, `--appendonly yes`, named volume, healthcheck `redis-cli ping`), `server` (build `./server`, `env_file: .env.compose`, `MONGODB_URI=mongodb://mongo:27017/mediq`, `REDIS_URL=redis://redis:6379`, `ALLOW_INMEMORY_FALLBACK=false`, `depends_on` both with `condition: service_healthy`), `client` (build `./client`, ports `8080:80`, depends on server). Only the client publishes a port.
  5. `.env.compose.example`: `JWT_SECRET`, `CHECKIN_CODE_SECRET` placeholders (with a comment: generate using `openssl rand -hex 32`), `CLIENT_URL=http://localhost:8080`, `CLINIC_TIMEZONE`. Add `.env.compose` to `.gitignore` is **not** needed (already covered by `.env*`? verify: if `git check-ignore .env.compose` prints nothing, stop and report).
  6. `.dockerignore` files exclude `node_modules`, `.env*`, `test`, `dist`.
- **Verification**: `cp .env.compose.example .env.compose` (fill the two secrets), then `docker compose up -d --build && sleep 20 && curl -fsS http://localhost:8080/health/ready` prints `"status":"ready"` with `"redis":"ok"`; `docker compose exec server node -e "import('mongodb-memory-server').then(()=>process.exit(1)).catch(()=>process.exit(0))"` exits 0 (dev fallback not installed); `docker compose down`.
- **Stop Condition**: the server image fails to boot because of a static import of a devDependency (TASK-1.1 regression); or `.env.compose` is not git-ignored.

### TASK-4.7: Socket.io Redis adapter and horizontal scale

- **Goal**: With more than one server instance, a mutation handled by instance A must reach sockets connected to instance B.
- **Depends on**: 4.6.
- **Target Files**: modify `server/src/app.js`, `server/src/config/redis.js`, `server/src/server.js`, `client/src/context/SocketContext.jsx`, `client/src/hooks/usePublicQueue.js`, `client/nginx.conf`; create `docs/SCALING.md`.
- **Technical Specification**:
  1. Run `npm install @socket.io/redis-adapter@^8 --prefix server`.
  2. `redis.js`: `isMockRedis(): boolean`. `server.js`: when Redis is real, `io.adapter(createAdapter(pubClient, subClient))` with two `duplicate()` clients of the main connection; when mock, keep the default in-memory adapter and log one warning.
  3. Clients: `transports: ['websocket']` (removes the sticky-session requirement of HTTP long-polling).
  4. The ETA ticker (TASK-3.7) uses `io.of('/').adapter.rooms` of the local instance only; that is correct because each instance refreshes its own sockets. Add this as a code comment.
  5. `docs/SCALING.md`: how to run `docker compose up -d --scale server=2`, why websocket-only transport is used, and that the sweeper is safe to run on every instance (compare-and-set).
- **Verification**: `docker compose up -d --build --scale server=2`; open `http://localhost:8080/display/dr_sharma_01` in two tabs; run 10 bookings through `curl` against `http://localhost:8080/api/queue/book`; both tabs show all 10 (requests are spread over both instances — confirm with `docker compose logs server | grep -c "POST /api/queue/book"` per container). `npm test` still passes.
- **Stop Condition**: `@socket.io/redis-adapter` major ≠ 8.

### TASK-4.8: Continuous integration

- **Goal**: Every push must prove lint, tests, client build and image build before merge.
- **Depends on**: 4.3, 4.5, 4.6.
- **Target Files**: create `.github/workflows/ci.yml`.
- **Technical Specification**:
  1. Triggers: `push` and `pull_request` on all branches. `concurrency` group per ref with cancel-in-progress.
  2. Job `test` (`ubuntu-latest`, Node 22, npm cache): `npm ci` (root), `npm ci --prefix server`, `npm ci --prefix client`, `npm run lint`, `npm test`, `npm test --prefix client`, `npm run build`. Cache `~/.cache/mongodb-binaries`.
  3. Job `docker` (needs `test`): `docker build ./server` and `docker build ./client` (no push).
  4. Job `audit` (non-blocking, `continue-on-error: true`): `npm audit --omit=dev --audit-level=high` in `server` and `client`.
  5. No secrets are required by the workflow.
- **Verification**: `npx --yes yaml-lint .github/workflows/ci.yml` (or `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml'))"`) exits 0; the exact command list of job `test` runs green locally from a clean clone.
- **Stop Condition**: a `.github/workflows` directory already exists with other workflows.

### TASK-4.9: Operational metrics

- **Goal**: Operators need to see queue length, wait times and error rates without reading logs.
- **Depends on**: 4.2.
- **Target Files**: create `server/src/utils/metrics.js`, `server/test/metrics.test.js`; modify `server/src/app.js`, `server/src/services/queueService.js`, `server/src/sockets/queueSocket.js`, `server/src/config/env.js`, `server/.env.example`.
- **Technical Specification**:
  1. Run `npm install prom-client@^15 --prefix server`.
  2. Metrics (labels must never contain PII; `doctorId` is allowed): counter `mediq_token_transitions_total{from,to}`; counter `mediq_queue_conflicts_total{code}`; histogram `mediq_http_request_duration_seconds{method,route,status}` (route = Express route pattern, not the raw URL); gauge `mediq_socket_connections`; gauge `mediq_queue_waiting{doctorId}` set on every snapshot build; histogram `mediq_queue_lock_wait_seconds`.
  3. `GET /metrics`: when `env.METRICS_TOKEN` is empty → 404. Otherwise requires `Authorization: Bearer <METRICS_TOKEN>` (timing-safe compare) → Prometheus text format; wrong/missing → 401.
  4. Tests: endpoint 404 when disabled; 401 without the token; after one lifecycle the output contains `mediq_token_transitions_total{from="WAITING",to="CALLED"} 1`; the output contains no seeded patient name.
- **Verification**: `npm test` passes.
- **Stop Condition**: `prom-client` major ≠ 15.

### TASK-4.10: Type-check pure modules

- **Goal**: Get compiler-grade checking on the modules where a wrong type means a wrong patient order, without migrating the codebase to TypeScript.
- **Depends on**: 3.7.
- **Target Files**: create `tsconfig.json` (repo root); modify `package.json`, `.github/workflows/ci.yml`, `server/src/domain/constants.js`, `server/src/domain/tokenStateMachine.js`, `server/src/domain/permissions.js`, `server/src/utils/clinicDate.js`, `server/src/services/etaEngine.js`, `server/src/serializers/snapshotSerializers.js`.
- **Technical Specification**:
  1. Run `npm install --save-dev typescript@^5 @types/node@^22` (repo root).
  2. `tsconfig.json`: `{ "compilerOptions": { "allowJs": true, "checkJs": false, "noEmit": true, "strict": true, "target": "ES2022", "module": "NodeNext", "moduleResolution": "NodeNext", "skipLibCheck": true }, "include": ["server/src/**/*.js"] }`.
  3. Add `// @ts-check` as the first line of the six listed modules and add JSDoc `@typedef`s for `TokenStatus`, `TriageLevel`, `Role`, `StaffSnapshot`, `PublicSnapshot`, `PublicTokenView` mirroring C1–C8. Fix every reported error with JSDoc annotations, not with `any` or `@ts-ignore`.
  4. Root script `"typecheck": "tsc -p tsconfig.json"`; add it to the CI `test` job.
  5. No `.ts` file is created. No runtime behavior changes.
- **Verification**: `npm run typecheck` exits 0; `npm test` passes; `find server client/src -name "*.ts" -not -path "*/node_modules/*"` prints nothing.
- **Stop Condition**: fixing errors would require changing runtime logic in a listed module — report the error text instead.

### TASK-4.11: Documentation and runbook

- **Goal**: The docs currently describe the MVP and overclaim. Operators and future agents need accurate references.
- **Depends on**: all previous.
- **Target Files**: modify `README.md`, `docs/TECHNICAL_DETAILS.md`, `docs/TECH_STACK.md`, `docs/COMPLETED_AND_ROADMAP.md`, `AGENTS.md`; create `docs/RUNBOOK.md`.
- **Technical Specification**:
  1. `README.md`: update the API and socket tables to the final routes/events (C7 and the route tables of TASK-1.8, 2.4, 2.5, 2.9, 3.x); document the state machine (C1) with a Mermaid `stateDiagram-v2`; add the Docker quick start; remove the broken `LICENSE` and `.docx` links or fix their paths; replace "enterprise-grade, high-concurrency" with a factual description. Keep the demo media.
  2. `TECHNICAL_DETAILS.md`: replace the schema, caching and concurrency sections with C9, C6 and decisions D2–D4.
  3. `AGENTS.md`: update § 3 (directory map), § 4 (all commands now "works"), and remove the "until TASK-x" qualifiers.
  4. `RUNBOOK.md`: first deploy (secrets, `create-user`, `migrate`); backup and restore (`mongodump`/`mongorestore`); "Redis was lost or flushed" (no action: all Redis data is derived; clients resync automatically); "Mongo is down" (server reports not-ready; no fallback; restore then restart); rotating `JWT_SECRET` (all staff are signed out); scheduled jobs (`purge-pii` daily); how to read the audit log; known limits (single clinic timezone, no multi-document transactions, no SMS).
  5. Do not edit the academic report files or anything under `docs/assets` and `docs/temp`.
- **Verification**: every relative link in `README.md` resolves: `grep -o "](\./[^)]*)" README.md | tr -d '()]' | while read p; do [ -e "$p" ] || echo "MISSING $p"; done` prints nothing. Every `npm run` command mentioned in `README.md` and `AGENTS.md` exists in the corresponding `package.json`.
- **Stop Condition**: any earlier ticket is not complete.

---

## 3. Release gate (all must be true before real patients)

- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm test --prefix client`, `npm run build` are green in CI.
- [ ] `server/test/concurrency.test.js` passes 10 consecutive runs.
- [ ] `server/test/privacy.test.js` and the public-room leak assertions pass.
- [ ] `docker compose up` reaches `/health/ready` = ready with real MongoDB and Redis, and `ALLOW_INMEMORY_FALLBACK=false`.
- [ ] `JWT_SECRET` and `CHECKIN_CODE_SECRET` are unique per environment, ≥ 32 chars, and stored outside the repository.
- [ ] No demo users exist in production (`seed.js` refuses to run there).
- [ ] TLS is terminated in front of the client container; cookies are `Secure`.
- [ ] MongoDB runs with authentication, encrypted storage/disk, and scheduled backups that have been restored once as a drill.
- [ ] `purge-pii` is scheduled daily.

## 4. Deferred (explicitly out of scope; do not implement inside other tickets)

- MongoDB replica set + multi-document transactions (would replace the "bump version last" ordering in D3).
- Field-level encryption / KMS for `patientName` and `phoneNumber`.
- MFA or SSO for staff; per-device display credentials.
- Priority aging / anti-starvation rules for `ROUTINE` patients (clinical policy decision).
- SMS/WhatsApp notifications, QR kiosk hardware, HL7/FHIR integration, ML wait-time prediction.
- Multi-clinic tenancy and per-clinic timezones.
- Appointment time slots (the system is token/walk-in based).
