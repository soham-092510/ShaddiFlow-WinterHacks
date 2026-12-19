# ShaadiFlow Architecture & Optimization Specification

## System Flow

```mermaid
flowchart LR
  Guest["Guest Mobile RSVP (/invite/:token)"] --> API["API Gateway / Express"]
  Org["Organizer App (Amplify / React)"] --> API
  Coord["Live Coordinator (/coordinator)"] --> API
  API --> DB["DynamoDB / SQLite"]
  API --> SFN["AWS Step Functions (ASL)"]
  SFN --> L1["ValidateEventAndGuests"]
  L1 --> L2["ValidatePreferences"]
  L2 --> L3["CheckConstraints"]
  L3 --> L4{"Feasible?"}
  L4 -- Yes --> L5["OptimizeEventSlots"]
  L5 --> L6["OptimizeSeating"]
  L6 --> L7["ValidateAssignments"]
  L7 --> L8["SaveDraftVersion"]
  L8 --> L9["NotifyOrganizerApproval"]
  L4 -- No --> L10["InfeasibilityReport"]
```

## Deterministic Optimization Engine

Implemented in pure TypeScript (`shared/optimizer/`) with seeded Mulberry32 PRNG for reproducibility:

1. **Feasibility Pre-Check**: Compares confirmed headcount vs total seat capacity, wheelchair users vs barrier-free accessible seats, and warm-zone requests vs warm non-draught seats.
2. **Slot Optimization (`slotOptimizer.ts`)**: Allocates households across staggered dining slots respecting hard capacity limits while preserving previously confirmed slots during late-RSVP repairs.
3. **Seating Construction & Local Search (`seatingOptimizer.ts`)**:
   - **Hard rules (never silently violated)**: table capacity, wheelchair accessibility + unobstructed pathway, keep-apart conflict pairs, locked seats, unique seat per guest.
   - **Soft objective**: weighted sum of household cohesion, family/friend proximity, warm zones for seniors, draught shielding, quiet preference, dietary clustering, preferred table type, and minimal perturbation during late-RSVP repair.
   - **Exact validator**: re-verifies every generated plan and every manual drag-and-drop move server-side.
