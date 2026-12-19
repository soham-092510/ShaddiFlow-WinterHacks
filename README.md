# ShaadiFlow

**Intelligent wedding guest coordination, multi-event slot scheduling, and deterministic constraint-based seating on AWS.**

Built for **Winter Hacks (Amazon AWS Hackathon)** using **AWS Amplify**, **AWS Step Functions**, and **AWS Lambda**.

---

## The Problem

Seating 400 guests at an Indian winter wedding is a coupled constraint problem:
- Elders need warm seating away from draught-prone garden doors and windows.
- Wheelchair users require accessible tables with unobstructed pathways.
- Conflicting family members must never share a table.
- Everyone wants the same popular dining slots, and last-minute RSVPs can trigger cascading chaos.

Traditional seating tools only arrange chairs after RSVPs arrive manually. **ShaadiFlow** connects the entire loop:

> **Invitations → Household RSVPs → Multi-Event Slot Ranking → Deterministic Constraint Optimization → Late-RSVP Minimal-Disruption Repair → Live Coordinator Check-In**

---

## Key Differentiators

- **Smart Digital Invitations (`/invite/:token`)** — Mobile-first Indian wedding RSVP links scoped by SHA-256 hashed tokens + generated QR codes. No household can ever access or modify another household's data.
- **Multi-Event Ranked Slot Engine** — Guests rank 1st/2nd/3rd dining slots for Royal Winter Lunch and Gala Dinner. Capacity limits are strictly respected with plain-English explanations when a guest receives an alternate slot.
- **Deterministic Seating Solver (`shared/optimizer/`)** — Enforces hard constraints strictly (capacity, wheelchair access + pathway, keep-apart conflict pairs, locked seats, no duplicate assignments) and optimizes weighted soft constraints (warm zones, draught protection, households together, social proximity, minimal disruption on late RSVP).
- **Interactive Venue Designer (`/app/venue`)** — Pointer drag-and-drop SVG floor plan with round/rectangular/banquet/head tables, warm hearth zones, draught zones, wheelchair corridors, collision warnings, undo/redo, zoom, and DB persistence.
- **One-Click Late RSVP Demo** — Injects the 4-member Bhatia Family (including a wheelchair-using grandmother requesting warm seating & Slot A lunch), executes all **10 AWS Step Functions states**, preserves locked VIP seats, displays a before-and-after diff, and awaits organizer approval before publishing.
- **Live Coordinator Check-In (`/coordinator`)** — Role-scoped interface (`Not arrived` → `Arrived` → `Seated` → `Checked out`) that blocks access to private organizer settings server-side.
- **Reports & Exports (`/app/reports`)** — Formula-safe CSV exports and print-ready PDF seating sheets generated via `jsPDF`.

---

## AWS Architecture

| Service | File | Role |
|---|---|---|
| **AWS Amplify** | `amplify.yml` | Frontend build, hosting, and security headers |
| **AWS Step Functions** | `aws/state-machine/shaadiflow-optimizer.asl.json` | 10-stage ASL workflow with `Choice`, `Retry`, and `Catch` failure handling |
| **AWS Lambda** | `server/lambdas/*.ts` | 8 modular handlers (`rsvpProcessor`, `invitationValidator`, `guestImporter`, `slotAllocator`, `seatingOptimizer`, `constraintValidator`, `reportGenerator`, `notificationDispatcher`) |
| **IaC Stack** | `aws/template.yaml` | Complete SAM template provisioning Cognito, DynamoDB (single-table + GSI1), encrypted S3 exports bucket, and EventBridge bus |

### Local vs Deployed Mode

When AWS credentials/ARNs are not set in `.env`, ShaadiFlow runs transparently in **local adapter mode**:
- Data persists in relational **SQLite** via Node.js 22 built-in `node:sqlite`.
- The **Step Functions ASL pipeline** runs step-by-step locally, recording every transition and latency into `optimization_runs` so judges can inspect executions live.
- Invitation dispatch never falsely claims external emails were sent when `AWS_SES_FROM_EMAIL` is unset.

---

## Local Setup

Requires **Node.js 22+**.

```bash
npm install
npm run dev
```

- Web UI: `http://localhost:5173`
- API Server: `http://localhost:3001`
- The 400-guest **Sharma & Kapoor Winter Wedding** demo database seeds automatically on first start.

### Demo Credentials

| Role | Email | Password |
|---|---|---|
| Organizer | `organizer@shaadiflow.example` | `ShaadiDemo!2026` |
| Coordinator | `coordinator@shaadiflow.example` | `CoordDemo!2026` |

*(All guest records, emails, and phone numbers in the demo seed are completely fictional.)*

### Verification

```bash
npm test
npm run typecheck
npm run build
```

---

## Five-Minute Hackathon Demo Script

1. Open `/` and toggle **Draught Protection** and **Add Late RSVP (+4)** on the interactive preview.
2. Click **Open Organizer Workspace** to inspect the live 400-guest command center and 6 Recharts visualizations.
3. Open **Invitations** and launch a household's mobile RSVP link (`/invite/:token`) to submit ranked lunch slots and accessibility preferences.
4. Visit **Venue Designer** to drag tables, adjust capacities, and view warm/draught/wheelchair zones.
5. Open **Smart Seating** and click **Simulate Late RSVP (+4)** — watch the 10-stage Step Functions execution, verify `0` hard violations, inspect the before-and-after diff, confirm locked seats did not move, and click **Approve & Publish**.
6. Open **Live Check-in Console (`/coordinator`)** to check guests in on arrival.

---

## AWS Deployment (Optional)

```bash
npm run build
sam build --template-file aws/template.yaml
sam deploy --guided
```

Connect the repository to **AWS Amplify Hosting** using `amplify.yml`.
