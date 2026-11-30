# AGENTS.md — MediQ

Rulebook for coding agents working in this repository. Read it fully before editing anything.
The work queue is `PRODUCTION_PLAN.md`. This file holds the rules that apply to **every** ticket.

---

## 1. Reality check (read first)

- MediQ is a working **MVP/demo** of an OPD queue system. It is not production-ready yet. Trust the code over `README.md` and `docs/*` (they overclaim: "enterprise-grade", "high-concurrency").
- **The codebase is JavaScript (ES modules). There is no TypeScript**: no `tsconfig.json`, no `.ts`/`.tsx` files. Do **not** convert files to TypeScript, do not add `.ts` files, do not add a build step to the server. Interfaces written in TypeScript notation inside `PRODUCTION_PLAN.md` are **contracts**; implement them as Zod schemas (runtime) plus JSDoc typedefs.
- **MongoDB is the only source of truth.** Redis currently holds only a 60-second snapshot cache. Redis is never the queue.
- There are **no tests, no auth, no validation, no Docker, no CI** until the tickets that add them are done.

## 2. Tech stack (exact, as installed)

| Layer | Tech | Version |
|---|---|---|
| Runtime | Node.js (ESM, `"type": "module"`) | local v25.6.1; target `>=22` |
| Server | Express | 4.22.x (Express **4**: async errors are NOT auto-forwarded) |
| Realtime | Socket.io / socket.io-client | 4.8.x |
| Database | MongoDB via Mongoose | 8.24.x |
| Cache/locks | Redis via ioredis | 5.11.x |
| Dev fallbacks | mongodb-memory-server 9.5.x, ioredis-mock 8.13.x (has Lua `eval` support) | devDependencies |
| Client | React 18.3 (JSX, no TS), Vite 5.4, Tailwind CSS 3.4, lucide-react 0.383 | |
| Package manager | npm (three separate `package-lock.json` files) | npm 11 |

## 3. Directory map

```
MediQ/
├── package.json              # root: only orchestration scripts + concurrently
├── server/
│   ├── .env                  # git-ignored. PORT=5001. NEVER print, commit, or edit.
│   ├── package.json
│   └── src/
│       ├── server.js         # Express + Socket.io bootstrap (listens at import time today)
│       ├── seed.js           # demo data for dr_sharma_01 (DELETES that doctor's tokens)
│       ├── config/db.js      # Mongo connect + silent MongoMemoryServer fallback
│       ├── config/redis.js   # ioredis client + silent ioredis-mock fallback
│       ├── models/           # Token.js, QueueState.js (Mongoose schemas)
│       ├── services/         # queueService.js (ALL queue mutations), etaEngine.js (pure WMA/ETA math)
│       ├── controllers/      # queueController.js (HTTP -> service -> broadcast)
│       ├── routes/           # queueRoutes.js (mounted at /api/queue)
│       └── sockets/          # queueSocket.js (join/leave room only; no mutations)
├── client/
│   ├── vite.config.js        # dev proxy: /api and /socket.io -> http://localhost:5001
│   └── src/
│       ├── App.jsx           # 3 views: desk | patient | split (no router yet)
│       ├── context/SocketContext.jsx   # socket + queue state + ALL REST action helpers
│       ├── components/clinic/          # staff desk UI
│       ├── components/patient/         # patient phone mock UI
│       └── utils/formatters.js         # status labels/badges, time formatting
└── docs/                     # project report material (md, pdf, assets) — not code
```

Directories that tickets will create (do not create them early, do not invent others):
`server/src/{domain,errors,middleware,schemas,serializers,scripts,utils}`, `server/test/`, `client/src/{api,pages,hooks}`, `client/test/`.

## 4. Commands

| Command (run from repo root) | Purpose | Status |
|---|---|---|
| `npm run install:all` | install root + server + client | works |
| `npm run dev` | server (nodemon, :5001) + client (vite, :5173) | works |
| `npm run dev:server` / `npm run dev:client` | one side only | works |
| `npm run seed` | reset demo data for `dr_sharma_01` | works — **destructive on the local DB** |
| `npm run build` | `vite build` of the client | works |
| `npm run lint --prefix client` | ESLint | **BROKEN** (eslint not installed, no config) until TASK-4.3 |
| `npm test` | server tests | **does not exist** until TASK-1.1 |
| `npm run migrate --prefix server` | data migrations | does not exist until TASK-1.6 |
| `npm run typecheck` | `tsc --checkJs` on opted-in files | does not exist until TASK-4.10 |

Rules for commands:
- Never run `npm run seed` or any script against a database unless the ticket's Verification says so.
- A real `mongod` (27017) and `redis-server` (6379) may be running locally via Homebrew. Tests must never touch them: tests always run with `NODE_ENV=test` (in-memory Mongo + mock Redis).
- Install dependencies only with the exact command given in the ticket, always with `--prefix server` or `--prefix client`. Never hand-edit a `package-lock.json`.

## 5. Runtime facts

- Server port is **5001** (`server/.env`); the code default is 5000. The Vite proxy targets 5001.
- Env vars in use today: `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `CLIENT_URL` (read but unused). New env vars are added only by tickets, always in `server/src/config/env.js` **and** `server/.env.example` together.
- Response envelope: success `{ success: true, data }`, failure `{ success: false, code, message }` (`code` arrives with TASK-1.3).
- One queue = one doctor on one clinic-local calendar day (`QueueState` unique on `{ doctorId, date }`).
- Demo identities are hard-coded in the client (`dr_sharma_01`, `dr_mehta_02`, "Apollo Health Clinic", "Room 3") until TASK-3.3.

## 6. Architectural invariants (MUST hold in all new code)

Each invariant names the ticket that introduces its mechanism. Before that ticket lands, the rule is "do not make it worse". After it lands, violating it is a bug.

1. **Source of truth.** MongoDB is authoritative. Redis holds only rebuildable data: locks, versioned snapshot cache, rate-limit counters, Socket.io pub/sub. Never store the only copy of anything in Redis. A Redis flush or restart must lose nothing.
2. **Single write path.** Every queue mutation goes through a function in `server/src/services/queueService.js`. Controllers, socket handlers, jobs and sweepers never call write methods on `Token` or `QueueState` directly. Only exceptions: `seed.js`, `src/scripts/*`, tests.
3. **State machine (TASK-1.5, 1.8).** A token's `status` changes only through `transitionToken()`, which validates the edge against `server/src/domain/tokenStateMachine.js`, performs a compare-and-set on the current status, and appends a `history` entry. Never write `token.status = x; await token.save()`.
4. **Mutation order (TASK-1.7, 1.8).** `withQueueLock` → compare-and-set token write(s) → `$inc QueueState.version` **last** → release lock → broadcast. Readers read `version` **first**, then tokens. The lock fails open if Redis is down; correctness is guaranteed by the compare-and-set and the unique indexes, not by the lock.
5. **One active slot (TASK-1.8).** At most one token per `(doctorId, queueDate)` may be `CALLED` or `IN_CONSULTATION`. Enforced by a partial unique index on `activeSlot`. Never bypass it.
6. **Date scoping (TASK-1.6).** Every `Token` query is scoped by `doctorId` AND `queueDate`, or by `_id` / `publicId`. `queueDate` comes only from `getClinicDateString()`. Never build a date string by hand.
7. **Atomic counters.** Use `$inc` for counters and `$push` + `$slice` for rolling arrays. No read-modify-write `.save()` on `QueueState`.
8. **Realtime is state transfer (TASK-1.9, 1.11).** Server-to-client messages are full, idempotent snapshots carrying `version` and `generatedAt`. Never send deltas. Clients drop older snapshots and re-join their rooms on every `connect`. Only `server/src/services/broadcaster.js` may call `io.to(...).emit(...)`.
9. **Sockets are subscribe-only.** All mutations are REST. Never add a client-to-server socket event that changes queue state.
10. **Privacy (TASK-2.5).** Public endpoints and public rooms receive only the output of `toPublicSnapshot()` / `toPatientView()`. Public payloads must never contain `patientName`, `phoneNumber`, `_id`, `publicId`, `triageLevel`, `priorityScore`, `history`. No PII in logs, error messages, URLs, Redis keys, or metrics labels.
11. **Boundary validation (TASK-1.4, 2.4).** Every route is `validate(zodSchema)` → auth/permission middleware (unless under `/api/public`) → controller. Services receive validated primitives only, never raw `req.body`. This is what blocks Mongo operator injection (`{"doctorId": {"$ne": null}}`).
12. **No silent fallback (TASK-1.2).** In-memory Mongo/Redis is allowed only when `NODE_ENV` is `development` or `test`. In production a missing datastore is a fatal boot error.
13. **Time.** Store `Date` (UTC) in Mongo, send ISO-8601 strings on the wire, express durations in minutes (number, max 1 decimal). Pure functions take `now` as a parameter; never call `Date.now()` inside `domain/` or `etaEngine.js` (after TASK-1.9).

## 7. Code style

Server (`server/src`):
- ES modules, relative imports **with the `.js` extension**. Named exports (`export const fn = ...`); the only default exports are Express routers.
- `async/await` only. 2-space indent, single quotes, semicolons, trailing commas in multiline literals.
- Layering is strict: `routes → middleware → controllers → services → models`. Controllers hold no business logic. Services never touch `req`/`res`/`io`.
- Mongoose reads that only feed a response use `.lean()`.
- New dependencies are imported statically only if they are in `dependencies`. `mongodb-memory-server` and `ioredis-mock` are `devDependencies` and must be loaded with dynamic `await import(...)` inside the fallback branch (TASK-1.1).
- Type discipline without TypeScript: every exported function gets a JSDoc block with `@param`/`@returns`; every request payload has a Zod schema in `server/src/schemas/`; enums live in `server/src/domain/constants.js` and are never retyped as string literals elsewhere. Pure modules carry `// @ts-check` (TASK-4.10).

Client (`client/src`):
- Function components, named exports, `.jsx` files, Tailwind utility classes (keep the existing dark glass visual language; reuse `glass-panel`, `glass-card-*`, `font-mono-num`).
- All HTTP goes through `client/src/api/http.js` once it exists (TASK-1.10). Never call `fetch` directly in a component.
- Never `console.log` queue snapshots or patient data.
- Do not add state libraries, UI kits, or CSS frameworks. `react-router-dom` arrives with TASK-2.3 only.

## 8. Error handling

- Throw `AppError(status, code, message)` from services (TASK-1.3). Never throw strings; never `res.status(...)` inside a service.
- Controllers are wrapped in `asyncHandler` and contain no `try/catch` (TASK-1.3). The central error middleware builds the response.
- 5xx responses never include `err.message`; they return `code: 'INTERNAL'`, `message: 'Internal server error'`.
- Use only error codes listed in `PRODUCTION_PLAN.md` § C4. Add a new code there first if one is truly needed.
- Losing a compare-and-set is a normal outcome: return `409 STALE_STATE`. Never retry a mutation automatically on the server.
- Cache, lock and audit failures are logged and swallowed (fail open). Mongo failures are never swallowed.

## 9. Testing rules (from TASK-1.1)

- Runner: Node built-in `node:test` + `node:assert/strict`, `supertest` for HTTP, `socket.io-client` for sockets. Do not add Jest, Mocha or Vitest.
- Files: `server/test/**/*.test.js`; shared helpers in `server/test/helpers/` (not named `*.test.js`).
- Every test file starts the app through `startTestApp()` and calls `resetDb()` in `beforeEach`. No test depends on another test's data or on `seed.js`.
- No `setTimeout` sleeps to "wait for" behavior; await events/promises or inject `now`.
- A ticket is done only when its Verification command passes **and** the whole suite (`npm test`) still passes.

## 10. Do Not Touch / Do Not Break

Do not touch:
- `server/.env`, any `package-lock.json` by hand, `opencode.json`, `.git/`.
- `docs/**/*.pdf`, `docs/**/*.docx`, `docs/assets/*`, `docs/temp/*`, `docs/PROJECT_REPORT_DRAFT_1.md` (academic report material).
- `node_modules/` anywhere.

Do not break (public contract; extend, never rename or remove, unless a ticket says so explicitly):
- REST paths under `/api/queue`: `GET /state/:doctorId`, `POST /book`, `/checkin`, `/next`, `/complete`, `/skip`, `/emergency`, `/toggle-pause`; and `GET /health`.
- Socket events: `join_doctor_room`, `leave_doctor_room`, `queue:state_updated`, `queue:next_called`, `queue:emergency_alert`.
- Snapshot keys consumed by the client: `doctorId, clinicId, date, status, currentServingToken, lastIssuedToken, wmaMinutes, currentlyServing, waitingQueue, completedCount, completedTokens, skippedTokens, updatedAt`; per-token keys `_id, tokenNumber, patientName, status, tokensAhead, estimatedWaitMinutes, projectedTime, priorityScore`.
- The atomic `$inc` on `QueueState.lastIssuedToken` in `bookToken` (the one concurrency guarantee that already works).
- The WMA weights `[0.1, 0.2, 0.3, 0.4]` and the function name/signature of `calculateWMA(durations)`.
- The three-view demo UI (`desk | patient | split`) — it is the project's demonstration surface.
- `npm run dev` must keep working with no local Mongo/Redis (development fallback).

Never do:
- Never commit secrets, real patient data, or default passwords usable in production.
- Never disable, skip or delete a failing test to make a ticket pass.
- Never weaken a validation schema, permission, or state-machine edge to make a test pass.
- Never use `--force`, `--legacy-peer-deps`, or `git push`/`git reset --hard`.

## 11. Working a ticket from PRODUCTION_PLAN.md

1. Take exactly one ticket, in order. Check its `Depends on` tickets are done.
2. Read every file in `Target Files` before editing. If reality differs from the ticket (file missing, function renamed, dependency major version different, schema different), apply the ticket's **Stop Condition**: stop, change nothing further, and report what differs.
3. Edit only the listed target files (automatic `package-lock.json` updates from `npm install` are always allowed and expected). If any other file must change, stop and report.
4. Run the ticket's Verification, then `npm test`. Report the actual output.
5. One ticket = one commit: `TASK-x.y: <title>`. Only proceed to the next ticket in the same session if the user explicitly asks for multiple tickets.
