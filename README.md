# ShaadiFlow

**Intelligent wedding guest coordination, multi-event time-slot scheduling, and deterministic constraint-based seating on AWS.**

Built for **Winter Hacks (Amazon AWS Hackathon)** using **AWS Amplify**, **AWS Step Functions**, and **AWS Lambda**.

> We are not merely assigning chairs. We are coordinating people, warm places, accessible pathways, and time across every wedding function.

![ShaadiFlow Landing Page](docs/screenshots/landing.png)

---

## Table of Contents

1. [The Problem](#the-problem)
2. [Product Showcase](#product-showcase)
3. [Why ShaadiFlow Goes Beyond Seating Charts](#why-shaadiflow-goes-beyond-seating-charts)
4. [Feature Inventory](#feature-inventory)
5. [Deterministic Optimization Engine](#deterministic-optimization-engine)
6. [AWS Architecture and Local Adapter](#aws-architecture-and-local-adapter)
7. [Design System and Color Theme](#design-system-and-color-theme)
8. [Data Model and Security](#data-model-and-security)
9. [Verification Results](#verification-results)
10. [Local Setup and Demo Access](#local-setup-and-demo-access)
11. [Five-Minute Hackathon Demo Script](#five-minute-hackathon-demo-script)
12. [AWS Deployment Guide](#aws-deployment-guide)
13. [Known Limitations and Roadmap](#known-limitations-and-roadmap)

---

## The Problem

Seating **400 guests** at an Indian winter wedding is a coupled scheduling and constraint problem:

- Elderly guests and grandparents must sit in heated zones, away from draught-prone garden doors and north windows.
- Wheelchair users require accessible tables connected to unobstructed, barrier-free corridors.
- Conflicting family members must never be placed at the same table.
- Everyone prefers the same popular dining slots, and last-minute RSVPs can trigger cascading reshuffles across an already approved floor plan.

Traditional seating tools stop at arranging chairs after RSVPs are collected externally. **ShaadiFlow** unifies invitations, household RSVPs, ranked event time slots, deterministic constraint solving, versioned approval diffs, and live coordinator check-in on one shared dataset.

---

## Product Showcase

### Organizer Command Center (400-Guest Live Dashboard)

Live KPIs, pending-draft approval alerts, 6 Recharts visualizations (arrival slots, attendance by event, RSVP progress, seating allocation, meal preferences, family distribution), Step Functions pipeline status, and recent guest updates computed directly from relational SQLite.

![ShaadiFlow Organizer Overview Dashboard](docs/screenshots/organizer-overview.png)

### Smart Seating Studio and AWS Step Functions Execution

Shows the 10-stage AWS Step Functions ASL execution strip with per-state latency and Lambda handlers, version selector (`approved` / `draft` / `archived`), optimization KPIs (`380/380` seated, `99.6%` satisfaction, `0` hard violations, `100%` wheelchair compliance, `100%` draught shield, `12/12` keep-apart pairs), interactive floor plan, drag-and-drop reassignment validated server-side, explainable table inspector, and soft-constraint weight sliders.

![ShaadiFlow Smart Seating Studio](docs/screenshots/smart-seating.png)

### Signature Demo: Late RSVP Minimal-Disruption Proposal (`v2`)

After injecting the four-member Bhatia family (`late_confirmed`, wheelchair-using grandmother requesting warm seating and Slot A lunch), all 10 Step Functions states execute cleanly, seating **384/384** confirmed guests with **0 hard violations**, **100% wheelchair compliance**, and every locked VIP seat preserved (`Locked assignment preserved.`). The approved baseline (`v1`) stays intact until explicit organizer approval.

![ShaadiFlow Late RSVP Proposal v2](docs/screenshots/smart-seating-late-rsvp.png)

### Interactive Venue Designer

Pointer drag-and-drop SVG floor plan with architectural grid, round / rectangular / banquet / head tables, environmental zones (warm hearth, draught, quiet, wheelchair accessible corridor), collision detection, zoom, undo/redo history, locking, canvas/list toggle, and direct database persistence.

![ShaadiFlow Venue Designer](docs/screenshots/venue-designer.png)

### Mobile-First Household Invitation and RSVP Portal

Strictly token-scoped private invitation links styled for an Indian winter wedding. Guests confirm or decline per household member, select dietary types and allergies, request wheelchair/warm/quiet seating, toggle event attendance, add permitted plus-ones, and rank 1st/2nd/3rd dining slots on mobile.

<p align="center">
  <img src="docs/screenshots/guest-rsvp-invite.png" alt="ShaadiFlow Mobile Guest RSVP Invitation" width="360" />
</p>

---

## Why ShaadiFlow Goes Beyond Seating Charts

Benchmarked against publicly documented seating-chart workflows such as SeatCanvas, where digital invitations and RSVP collection remain outside the tool:

| Capability | Typical Seating Tool | ShaadiFlow |
|---|---|---|
| Visual floor-plan canvas and drag-and-drop | Round and rectangular tables, collision checks | Round, rectangular, banquet, and head tables with collision checks, undo/redo, lock, plus warm, draught, quiet, and wheelchair corridor zones |
| Guest management | Manual entry, CSV import, dietary and mobility notes | 400-guest CRUD, household grouping, plus-ones, allergies, age groups, preferred language, side/relationship, CSV import and formula-safe CSV export |
| Digital household invitations | Not included (external service required) | Built-in with cryptographically random, SHA-256 hashed RSVP links, QR codes, open/submit tracking, expiry, revoke, and regenerate |
| RSVP and preference collection | Not included | Mobile-first household RSVP portal collecting per-member attendance, dietary/allergy flags, wheelchair/warm/quiet requests, and plus-ones |
| Multi-event time-slot scheduling | Not included | Staggered lunch and dinner slots with 1st/2nd/3rd ranking, strict capacity balancing, and plain-English fallback explanations |
| Seating optimization engine | Rule-based grouping | Deterministic constraint solver enforcing hard rules strictly, weighted soft objectives, and explainable per-guest and per-table reasoning |
| Last-minute RSVP handling | Manual reshuffle | One-click minimal-disruption repair preserving locked seats, outputting a before-and-after diff, and awaiting organizer approval |
| Coordinator hand-off | Static PDF/PNG/CSV exports | Formula-safe CSVs, print-ready PDF seating sheets, and a role-scoped Live Coordinator Check-In console |

---

## Feature Inventory

### Public Experience

- **Landing Page (`/`)**: Editorial hero, proof metrics strip, live interactive constraint simulator (toggle draught protection and inject a late-RSVP family of four), word-by-word scroll-revealed tagline, SeatCanvas comparison table, clickable AWS architecture explorer, and FAQ.
- **Authentication (`/login`)**: Real `scrypt` password login plus one-click Organizer and Coordinator demo access.
- **Guest RSVP Portal (`/invite/:token`)**: Household-isolated mobile experience with branded `404` / `403` / `410` states for invalid, revoked, or expired tokens.

### Organizer Workspace (`/app`)

| Route | Module | Key Capabilities |
|---|---|---|
| `/app` | Overview | Live KPIs, 6 interactive Recharts charts, pending-draft banner, Step Functions summary, recent guest updates |
| `/app/guests` | Guests and Households | Search, multi-facet filters (side, RSVP, wheelchair, senior, warm, allergy, unassigned), pagination, add/delete, CSV import and export |
| `/app/invitations` | Smart Digital Invitations | SHA-256 token links, copy link, emerald-on-ivory QR modal (`qrcode`), preview link, regenerate, revoke, local SES dispatch adapter |
| `/app/rsvps` | RSVP Responses | Pending households with direct RSVP launch links and chronological submission feed |
| `/app/schedule` | Event Schedule | 4 seeded wedding functions with timings, venue areas, confirmed/pending counts, slot indicators |
| `/app/slots` | Slot Management | Staggered lunch (`Slot A-D`) and dinner (`Seating 1-3`) utilization bars, preference counts, live `-10`/`+10` capacity adjustment, fallback explanations |
| `/app/venue` | Venue Designer | Drag-and-drop SVG canvas, add round/rect/banquet tables, zoom, undo/redo, collision highlights, inspector flags, lock/unlock, canvas/list view, save to DB |
| `/app/seating` | Smart Seating Studio | Live 10-stage Step Functions strip, version switcher, drag-and-drop guest reassignment with hard-rule blocking (`422`), lock/unlock, Simulate Late RSVP (`+4`), before/after diff, weight sliders, approve/discard |
| `/app/catering` | Meal and Catering | Dietary totals, lunch-slot plate counts, flagged allergies table with explicit catering review safety disclaimer |
| `/app/coordinators` | Coordinators | Organizer vs Coordinator role matrix and direct check-in console launcher |
| `/app/reports` | Reports and Exports | 5 formula-safe CSV downloads (`guests`, `accessibility`, `dietary`, `invitations`, `unassigned`), client-side `jsPDF` print-ready seating plan, print stylesheet |
| `/app/settings` | Settings and AWS | Runtime mode indicator, 8-service AWS adapter matrix, security/change audit log, reset 400-guest demo |

### Live Coordinator Console (`/coordinator`)

- Role-scoped arrival desk displaying the currently approved plan, live counters (`Expected`, `Arrived`, `Seated`, `Departed`), instant guest/table search, wheelchair/warm/allergy flags, and check-in status transitions (`not_arrived` -> `arrived` -> `seated` -> `checked_out`).
- Server-side RBAC blocks coordinator accounts from organizer settings and layout mutations with HTTP `403`.

---

## Deterministic Optimization Engine

Implemented in pure TypeScript under `shared/optimizer/` (`rng.ts`, `slotOptimizer.ts`, `seatingOptimizer.ts`) with a seeded Mulberry32 PRNG so runs are reproducible across local execution and AWS Lambda. An LLM is **never** used to decide hard seating constraints.

### Hard Constraints (Never Silently Violated)

- Table capacity cannot be exceeded.
- A guest cannot occupy two seats at the same event.
- Wheelchair users must be seated at wheelchair-accessible tables with an unobstructed accessible pathway.
- Keep-apart conflict pairs cannot share a table.
- Locked assignments remain strictly unchanged during re-optimization.
- Slot capacities cannot be overbooked.

### Weighted Soft Objectives

- Keep households together on the same table and time slot.
- Shield elderly and draught-sensitive guests away from garden doors and north windows.
- Seat warmth-seeking guests inside heated hearth zones.
- Honor quiet-zone preferences.
- Group extended family branches, friends, colleagues, dietary clusters, and similar age bands.
- Prefer preserving existing confirmed assignments during last-minute RSVP repairs to minimize guest disruption.

### Five-Phase Solver Pipeline

1. **Feasibility Pre-Check**: Compares confirmed headcount vs seat capacity, wheelchair guests vs accessible barrier-free seats, and warm requests vs warm non-draught seats.
2. **Slot Optimization**: Allocates households across staggered dining slots respecting hard capacity caps while preserving previously confirmed slots.
3. **Lock Pinning**: Locks pinned assignments (and unaffected baseline assignments during late-RSVP repair mode).
4. **Tightest-First Construction**: Places households sorted by wheelchair needs, keep-apart conflict degree, senior count, warmth preference, and household size.
5. **Local Search Repair and Validation**: Runs deterministic 2-opt swap refinement, targeted late-RSVP displacement when required, exact constraint verification, per-table explanations, and version-diff generation.

---

## AWS Architecture and Local Adapter

```mermaid
flowchart LR
  Guest["Guest Mobile RSVP (/invite/:token)"] --> API["API Gateway / Express"]
  Org["Organizer App (AWS Amplify / React)"] --> API
  Coord["Live Coordinator (/coordinator)"] --> API
  API --> DB["DynamoDB / SQLite"]
  API --> SFN["AWS Step Functions (ASL)"]
  SFN --> L1["ValidateEventAndGuests"]
  L1 --> L2["ValidatePreferences"]
  L2 --> L3["CheckConstraints"]
  L3 --> L4{"Feasible?"}
  L4 -- Yes --> L5["GenerateInitialSchedule"]
  L5 --> L6["OptimizeEventSlots"]
  L6 --> L7["OptimizeSeating"]
  L7 --> L8["ValidateAssignments"]
  L8 --> L9["GenerateReports"]
  L9 --> L10["SaveDraftVersion"]
  L10 --> L11["NotifyOrganizerApproval"]
  L4 -- No --> L12["GenerateInfeasibilityReport"]
```

| AWS Service | Repository Artifact | Role |
|---|---|---|
| **AWS Amplify** | `amplify.yml` | Frontend build, hosting, and security headers (`X-Frame-Options`, `nosniff`, `Referrer-Policy`) |
| **AWS Step Functions** | `aws/state-machine/shaadiflow-optimizer.asl.json` | 10-stage ASL orchestration with `Choice`, `ResultPath`, `States.StringToJson`, exponential `Retry`, and `Catch` failure routing |
| **AWS Lambda** | `server/lambdas/*.ts` | 9 modular handlers (`rsvpProcessor`, `invitationValidator`, `guestImporter`, `slotAllocator`, `seatingOptimizer`, `constraintValidator`, `reportGenerator`, `notificationDispatcher`, `organizerApi`) |
| **Amazon Cognito** | `aws/template.yaml` | User Pool, SPA client, `organizer`/`coordinator` groups, and `CognitoJwtAuthorizer` on all protected API Gateway routes |
| **Amazon DynamoDB** | `aws/template.yaml` | Single-table `PAY_PER_REQUEST` store with `GSI1`, PITR, and idempotent 400-guest seeder (`scripts/seed-dynamodb.ts`) |
| **Amazon CloudWatch Logs** | `aws/template.yaml` | 9 explicit Lambda log groups configured with 14-day retention (`RetentionInDays: 14`) |
| **Amazon S3** | `aws/template.yaml` | Private encrypted exports bucket with 30-day lifecycle expiration |
| **Amazon EventBridge** | `aws/template.yaml` | Custom event bus for RSVP and approval-required events |
| **Amazon SES** | `server/services/awsAdapters.ts` | Email provider adapter (honestly remains queued locally until SES credentials are provided) |

### Local vs Deployed Status

When AWS environment variables are not configured, ShaadiFlow runs transparently in `local_adapter` mode:

- Relational data persists locally in SQLite via Node.js 22 built-in `node:sqlite` (`WAL` mode, foreign keys enabled).
- The exact 10-stage Step Functions ASL flow executes locally through `server/lambdas/pipeline.ts`, recording each state transition and duration inside `optimization_runs`.
- Invitations use share links and QR codes directly; the app never claims external emails were delivered when `AWS_SES_FROM_EMAIL` is unset.

---

## Design System and Color Theme

Visual direction: warm Indian winter wedding aesthetic paired with modern SaaS clarity — flat warm backgrounds, full 4-sided borders, nested corner radii, high contrast, reduced-motion safety, and zero neon clichés.

| Role | Token | Hex | Application |
|---|---|---|---|
| Canvas background | `ivory` | `#FAF7F2` | Global background surface |
| Elevated surface | `white` | `#FFFFFF` | Cards, tables, modals, floating navigation |
| Warm tint surface | `sand` | `#F2ECE1` | Table headers, secondary controls, muted panels |
| Warm border | `border-warm` | `#E5DDD0` | Card outlines (`#DDD3C3` inputs, `#EFE8DC` dividers) |
| Primary brand | `emerald-deep` | `#0E4D3A` | Primary CTAs, active navigation, confirmed status, invite header |
| Primary hover | `emerald-hover` | `#093A2B` | Primary button hover state |
| Primary soft tint | `emerald-soft` | `#E8F1ED` | Active nav background, valid badges, Step Functions pills |
| Royal accent | `gold-muted` | `#B0893E` | Late RSVP action, section kickers, warm zone outline (`#D4AF6A` mark) |
| Gold soft tint | `gold-soft` | `#F6EFE0` | Pending/late alerts, warm hearth zone fill |
| Alert accent | `rose-accent` | `#B8646C` | Draught zones, danger actions, conflict/declined markers |
| Rose soft tint | `rose-soft` | `#F8ECEE` | Declined badges, allergy flags, draught warning backgrounds |
| Accessibility accent | `teal` | `#1A5D66` | Wheelchair badges and accessible corridor (`#E7F2F3` fill) |
| Primary text | `ink` | `#1C1917` | Headings and primary data |
| Secondary text | `ink-secondary` | `#4F4942` | Body copy and navigation |
| Muted text | `ink-muted` | `#7A7269` | Captions, metadata, placeholders |

- **Typography**: `Manrope` (weights 400-700, no italics) paired with `Geist Mono` (`tabular-nums`) for KPIs, counts, ratios, timings, and tokens.
- **Iconography**: Phosphor Icons (`@phosphor-icons/react`).
- **Motion**: Weighted ease curve `cubic-bezier(0.22, 1, 0.36, 1)` with global `prefers-reduced-motion: reduce` support.
- **Canvas**: Architectural `28px x 28px` warm grid (`.venue-grid`) over `#FCF9F4`.

---

## Data Model and Security

### Relational Schema (`server/db/database.ts`, 19 Tables)

`users`, `weddings`, `wedding_members`, `households`, `guests`, `events`, `event_slots`, `guest_event_preferences`, `invitations`, `rsvp_submissions`, `venue_elements`, `seating_constraints`, `plan_versions`, `seat_assignments`, `slot_assignments`, `optimization_runs`, `notifications`, `audit_logs`, `export_records`.

### Security Controls

- Passwords hashed with Node built-in `crypto.scryptSync` and checked via `crypto.timingSafeEqual`.
- HMAC-SHA256 signed session tokens with expiration and tamper rejection.
- Role-based access control (`organizer` vs `coordinator`) enforced server-side.
- Invitation links generated with `crypto.randomBytes(20).toString('base64url')`, stored as SHA-256 hashes, revocable, expiring, and strictly scoped to one household.
- CSV exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`).
- No `.env`, credentials, or local SQLite database files are committed to Git.

---

## Verification Results

All checks executed locally against the seeded **400-guest Sharma & Kapoor Winter Wedding** dataset:

| Check | Command / Target | Result |
|---|---|---|
| TypeScript typecheck | `npm run typecheck` | Passed (0 errors client and server) |
| Automated test suite | `npm test` | Passed (19/19 tests: optimizer, SQLite, security, DynamoDB adapter, idempotent 400-guest seed, Cognito RBAC `401`/`403`, full cloud-parity routes, Step Functions ASL contract, SAM template audit, `VITE_API_BASE_URL`, Cognito JWT helper, CI/CD & Amplify config, and Lambda cold-start bundles) |
| Production build | `npm run build` | Passed (`dist/`, `dist-server/`, and 9 self-contained `dist-lambdas/*/index.mjs` bundles via `esbuild`) |
| Baseline optimizer (`v1`) | Royal Winter Lunch (`380` confirmed) | `380/380` seated, `0` hard violations, `99.6%` satisfaction, `100%` wheelchair, `100%` draught shield, `12/12` keep-apart |
| Late RSVP pipeline (`v2`) | `POST /demo/late-rsvp` (Bhatia Family `+4`) | `succeeded`, `10` states executed, `384/384` seated, `0` hard violations, `100%` wheelchair, locked VIP seats unmoved, `v1` left approved |
| Determinism test | Repeated seed `4242` | Bit-identical table assignments |
| Slot capacity test | `slotOptimizer.ts` | `0` overbooked slots |
| Security and RBAC | Smoke test | Coordinator -> settings `403`, invalid invite token `404`, CSV formula injection neutralized |
| AWS SAM template validation | `sam validate --lint --template-file aws/template.yaml` | Passed (`SAM CLI 1.175.0`, valid SAM template, exit `0`) |
| AWS SAM build | `sam build --template-file aws/template.yaml` | Succeeded (9 self-contained `nodejs22.x` Lambda bundles `2.6 KB - 65.1 KB` built into `.aws-sam/build`, exit `0`) |
| Step Functions ASL graph | Structural + contract audit | `13/13` reachable states, `10/10` substitutions matched, `ResultPath` + `States.StringToJson` verified, `0` errors |
| Browser verification | `http://localhost:3001` | `0` console errors, `0` failed requests (`HTTP >= 400`), `9/9` viewport overflow checks passed |

---

## Local Setup and Demo Access

Requires **Node.js 22+**.

```bash
git clone https://github.com/soham-092510/ShaddiFlow-WinterHacks.git
cd ShaddiFlow-WinterHacks
npm install
npm run dev
```

- Web UI (dev): `http://localhost:5173`
- API Server: `http://localhost:3001`
- Production mode (`npm run build && npm start`): serves both UI and API from `http://localhost:3001`

### Seeded Fictional Demo Accounts

| Role | Email | Password |
|---|---|---|
| Organizer | `organizer@shaadiflow.example` | `ShaadiDemo!2026` |
| Coordinator | `coordinator@shaadiflow.example` | `CoordDemo!2026` |

All guest names, households, phone numbers, and `.example` / `.invalid` email addresses in the 400-guest seed are strictly fictional.

### Useful Scripts

```bash
npm run dev         # Start API (3001) and Vite frontend (5173)
npm run build       # Build client bundle and compile server TypeScript
npm start           # Serve compiled production app on port 3001
npm run typecheck   # Strict typecheck across client, shared, and server
npm test            # Run optimizer, seed, determinism, auth, and CSV tests
npm run seed        # Seed database manually (add --reset to wipe and reseed)
```

---

## Five-Minute Hackathon Demo Script

1. **Landing (`/`)**: Toggle **Draught Protection** and **Add Late RSVP (+4)** in the interactive constraint preview, then click **Open Organizer Workspace**.
2. **Overview (`/app`)**: Show live metrics (`380/400` confirmed, `380/430` seated, `14` wheelchair users, `38` seniors, `0` hard conflicts) and the 6 Recharts charts.
3. **Invitations (`/app/invitations`)**: Show a household QR code and open its private `/invite/:token` link on mobile layout to submit ranked lunch slots and accessibility preferences.
4. **Venue Designer (`/app/venue`)**: Drag a table, highlight warm hearth vs draught vs wheelchair corridor zones, and show live collision detection.
5. **Smart Seating (`/app/seating`)**: Click **Simulate Late RSVP (+4)** to inject the Bhatia family, watch the 10-stage Step Functions execution bar, inspect `384/384` seated with `0` hard violations and locked VIP seats preserved, review the before-and-after diff, and click **Approve & Publish**.
6. **Live Coordinator (`/coordinator`)**: Transition arriving guests across `Not arrived` -> `Arrived` -> `Seated` -> `Checked out`.

---

## AWS Deployment Guide

1. Install the AWS CLI and AWS SAM CLI and configure IAM credentials.
2. Build artifacts and deploy the SAM stack:

```bash
npm run build
sam build --template-file aws/template.yaml
sam deploy --guided
```

3. Connect this GitHub repository to **AWS Amplify Hosting**; Amplify automatically detects `amplify.yml` to build and serve `dist/`.
See [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md) for the exact AWS resource list, estimated monthly costs, required IAM permissions, unresolved risks, deployment commands, and rollback steps.

4. Set environment variables from `.env.example` (`VITE_API_BASE_URL` on Amplify; `STORAGE_MODE=dynamodb`, `DYNAMODB_TABLE`, `EXPORTS_BUCKET`, `EVENT_BUS_NAME`, `AWS_SES_FROM_EMAIL`, and `SESSION_SECRET` on the backend).

---

## Known Limitations and Roadmap

- **Live AWS account**: IaC (`aws/template.yaml` and `amplify.yml`) is ready for deployment; this demo defaults to `local_adapter` mode until AWS credentials are provisioned.
- **Messaging providers**: Real email/SMS/WhatsApp delivery requires verified Amazon SES or Twilio credentials; the local adapter intentionally logs queued status instead of claiming delivery.
- **Bundle splitting**: Eagerly bundling `jspdf` and `recharts` keeps the main Vite chunk around `1.53 MB` (`450 kB` gzipped); route-level code splitting will reduce initial load size.
- **Future work**: Exact CP-SAT solver microservice option via Python container Lambda, multi-wedding organizer workspace switcher, real-time WebSocket check-in sync via API Gateway, and printed table tent-card PDF exports.

---

## License

Built for Winter Hacks (Amazon AWS Hackathon). Original codebase, design identity, and architecture — no proprietary assets copied from benchmarked products.
