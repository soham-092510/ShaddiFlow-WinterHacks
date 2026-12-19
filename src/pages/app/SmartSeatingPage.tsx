import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkle,
  Lightning,
  CheckCircle,
  Lock,
  LockOpen,
  GitBranch,
  WarningCircle,
  ArrowsLeftRight,
  Trash,
  Wheelchair,
  Flame,
  Wind,
} from '@phosphor-icons/react';
import type {
  ConstraintViolation,
  Guest,
  OptimizationSummary,
  PipelineStepLog,
  PlanDiffItem,
  SeatAssignment,
  TableExplanation,
  VenueElement,
} from '@shared/types';
import { apiFetch, ApiError } from '@/lib/api';
import { DEMO_LUNCH_EVENT_ID, DEMO_WEDDING_ID, formatDateTime, labelizeDietary } from '@/lib/utils';
import { Badge, Button, Card, Skeleton, Toast } from '@/components/ui/primitives';
import { AnimatedNumber, SF_EASE, StatusPulse } from '@/components/motion/MotionPrimitives';

interface PlanVersionView {
  id: string;
  versionNumber: number;
  label: string;
  status: 'draft' | 'approved' | 'archived';
  triggerType: string;
  summary: OptimizationSummary;
  feasibilityNotes: string[];
  violations: ConstraintViolation[];
  tableExplanations: TableExplanation[];
  diff: PlanDiffItem[];
  notes: string;
  createdBy: string;
  createdAt: string;
}

interface SeatingApiResponse {
  elements: VenueElement[];
  guests: Guest[];
  versions: PlanVersionView[];
  activeVersionId: string | null;
  seatAssignments: SeatAssignment[];
  runs: Array<{
    id: string;
    executionMode: string;
    status: string;
    triggerType: string;
    seed: number;
    steps: PipelineStepLog[];
    startedAt: string;
  }>;
}

export function SmartSeatingPage() {
  const [data, setData] = useState<SeatingApiResponse | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [draggingGuestId, setDraggingGuestId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'emerald' | 'gold' | 'rose' } | null>(null);

  const [weights, setWeights] = useState({
    householdTogether: 120,
    warmZoneForSeniors: 80,
    avoidDraughtForSeniors: 95,
    preservePrevious: 110,
  });

  const load = useCallback(async (versionId?: string | null) => {
    setLoading(true);
    try {
      const qs = versionId ? `?versionId=${encodeURIComponent(versionId)}` : '';
      const res = await apiFetch<SeatingApiResponse>(
        `/weddings/${DEMO_WEDDING_ID}/seating/${DEMO_LUNCH_EVENT_ID}${qs}`
      );
      setData(res);
      setSelectedVersionId(res.activeVersionId);
      if (!selectedTableId) {
        const firstTbl = res.elements.find((e) => e.kind === 'table');
        if (firstTbl) setSelectedTableId(firstTbl.id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTableId]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runOptimizer = async (preserveMode = false) => {
    setRunning(true);
    try {
      const out = await apiFetch<{ versionId: string; versionNumber: number }>(
        `/weddings/${DEMO_WEDDING_ID}/optimize/${DEMO_LUNCH_EVENT_ID}`,
        {
          method: 'POST',
          body: JSON.stringify({ weights, preservePreviousMode: preserveMode, seed: 20261220 }),
        }
      );
      setToast({
        message: `Step Functions completed: saved draft v${out.versionNumber} for review.`,
        tone: 'emerald',
      });
      await load(out.versionId);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Optimization failed.', tone: 'rose' });
    } finally {
      setRunning(false);
    }
  };

  const triggerLateRsvpDemo = async () => {
    setRunning(true);
    try {
      const res = await apiFetch<{ pipeline: { versionId: string; versionNumber: number; result: { summary: OptimizationSummary } } }>(
        `/weddings/${DEMO_WEDDING_ID}/demo/late-rsvp`,
        { method: 'POST' }
      );
      setToast({
        message: `Bhatia Family (+4) added! Proposed v${res.pipeline.versionNumber} with ${res.pipeline.result.summary.hardViolationsCount} hard violations.`,
        tone: 'gold',
      });
      await load(res.pipeline.versionId);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Late RSVP simulation failed.', tone: 'rose' });
    } finally {
      setRunning(false);
    }
  };

  const approveVersion = async (vid: string) => {
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/seating/versions/${vid}/approve`, { method: 'POST' });
    setToast({ message: 'Plan approved and published to coordinators.', tone: 'emerald' });
    await load(vid);
  };

  const discardVersion = async (vid: string) => {
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/seating/versions/${vid}`, { method: 'DELETE' });
    setToast({ message: 'Draft version discarded.', tone: 'gold' });
    await load(null);
  };

  const toggleLock = async (guestId: string, currentlyLocked: boolean) => {
    if (!activeVersion) return;
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/seating/versions/${activeVersion.id}/lock`, {
      method: 'POST',
      body: JSON.stringify({ guestId, locked: !currentlyLocked }),
    });
    setToast({ message: !currentlyLocked ? 'Seat locked against future moves.' : 'Seat unlocked.', tone: 'emerald' });
    await load(activeVersion.id);
  };

  const moveGuestToTable = async (guestId: string, targetTableId: string) => {
    if (!activeVersion) return;
    try {
      await apiFetch(`/weddings/${DEMO_WEDDING_ID}/seating/versions/${activeVersion.id}/move`, {
        method: 'POST',
        body: JSON.stringify({ guestId, targetTableId }),
      });
      setToast({ message: 'Guest reassigned and verified against hard constraints.', tone: 'emerald' });
      await load(activeVersion.id);
    } catch (err) {
      if (err instanceof ApiError) {
        const viols = (err.data as { violations?: ConstraintViolation[] })?.violations;
        const detail = viols?.[0]?.message || err.message;
        setToast({ message: `Blocked: ${detail}`, tone: 'rose' });
      }
    }
  };

  if (loading && !data) return <Skeleton className="h-[680px] w-full" />;
  if (!data) return null;

  const activeVersion = data.versions.find((v) => v.id === selectedVersionId) || data.versions[0];
  const latestRun = data.runs[0];
  const tables = data.elements.filter((e) => e.kind === 'table');
  const guestMap = new Map(data.guests.map((g) => [g.id, g]));
  const selectedTable = tables.find((t) => t.id === selectedTableId) || tables[0];
  const selectedTableAssignments = data.seatAssignments.filter((a) => a.tableId === selectedTable?.id);
  const selectedTableExp = activeVersion?.tableExplanations.find((e) => e.tableId === selectedTable?.id);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Deterministic Constraint Solver + AWS Step Functions</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Smart Seating Studio</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">
            Royal Winter Lunch · Drag guests across tables, inspect explanations, or trigger the signature late-RSVP repair demo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="gold" size="sm" onClick={triggerLateRsvpDemo} disabled={running}>
            <Lightning size={15} weight="fill" />
            {running ? 'Running Pipeline...' : 'Simulate Late RSVP (+4)'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => runOptimizer(true)} disabled={running}>
            Minimal Repair
          </Button>
          <Button size="sm" onClick={() => runOptimizer(false)} disabled={running}>
            <Sparkle size={15} weight="fill" />
            {running ? 'Optimizing...' : 'Run Full Optimizer'}
          </Button>
        </div>
      </div>

      {/* Live Step Functions Execution Strip */}
      {latestRun && (
        <Card className="p-4 bg-[#FCF9F4]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
              <GitBranch size={16} className="text-[#0E4D3A]" weight="duotone" />
              <span>AWS Step Functions Execution</span>
              <code className="font-mono text-[11px] font-normal text-[#7A7269]">({latestRun.executionMode} · seed {latestRun.seed})</code>
            </div>
            <Badge tone="emerald">{latestRun.steps.length} states succeeded</Badge>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {latestRun.steps.map((s, idx) => (
              <motion.div
                key={`${latestRun.id}-${s.stateName}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, delay: idx * 0.035, ease: SF_EASE }}
                title={s.summary}
                className="shrink-0 rounded-lg border border-[#C5DDD3] bg-white px-2.5 py-1.5 text-[11px] hover:border-[#0E4D3A] transition-colors"
              >
                <div className="flex items-center gap-1 font-semibold text-[#0E4D3A]">
                  <CheckCircle size={12} weight="fill" />
                  <span>{s.stateName}</span>
                </div>
                <p className="font-mono text-[10px] text-[#7A7269] mt-0.5">{s.durationMs}ms · {s.lambdaName.replace('.handler', '')}</p>
              </motion.div>
            ))}
          </div>
        </Card>
      )}

      {/* Version Selector + Approval Banner */}
      {activeVersion && (
        <Card className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${activeVersion.status === 'draft' ? 'border-[#DFC080] bg-[#FFFCF5]' : ''}`}>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={activeVersion.id}
              onChange={(e) => load(e.target.value)}
              className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-1.5 text-sm font-medium"
            >
              {data.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  [{v.status.toUpperCase()}] {v.label}
                </option>
              ))}
            </select>
            <Badge tone={activeVersion.status === 'approved' ? 'emerald' : activeVersion.status === 'draft' ? 'gold' : 'neutral'}>
              {activeVersion.status}
            </Badge>
            <span className="text-xs text-[#7A7269]">{formatDateTime(activeVersion.createdAt)}</span>
          </div>

          <div className="flex flex-wrap gap-2">
            {activeVersion.status === 'draft' && (
              <>
                <Button variant="outline" size="sm" onClick={() => discardVersion(activeVersion.id)}>
                  <Trash size={14} /> Discard Draft
                </Button>
                <Button size="sm" onClick={() => approveVersion(activeVersion.id)}>
                  <CheckCircle size={15} /> Approve & Publish
                </Button>
              </>
            )}
          </div>
        </Card>
      )}

      {/* Key Optimization Metrics */}
      {activeVersion && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Seated', num: activeVersion.summary.assignedSeats, suffix: `/${activeVersion.summary.totalConfirmed}`, decimals: 0, tone: 'text-[#0E4D3A]' },
            { label: 'Satisfaction', num: activeVersion.summary.satisfactionPct, suffix: '%', decimals: 1, tone: 'text-[#0E4D3A]' },
            { label: 'Hard Violations', num: activeVersion.summary.hardViolationsCount, suffix: '', decimals: 0, tone: activeVersion.summary.hardViolationsCount === 0 ? 'text-[#0E4D3A]' : 'text-[#9E4750]' },
            { label: 'Wheelchair OK', num: activeVersion.summary.wheelchairAccessiblePct, suffix: '%', decimals: 0, tone: 'text-[#1A5D66]' },
            { label: 'Draught Shield', num: activeVersion.summary.eldersProtectedFromDraughtPct, suffix: '%', decimals: 0, tone: 'text-[#8A6724]' },
            { label: 'Keep-Apart OK', num: activeVersion.summary.keepApartHonored, suffix: `/${activeVersion.summary.totalKeepApart}`, decimals: 0, tone: 'text-[#0E4D3A]' },
          ].map((m) => (
            <Card key={m.label} className="p-3.5 text-center sf-card-lift">
              <p className="caption-5 text-[#7A7269]">{m.label}</p>
              <p className={`font-mono text-xl font-semibold tabular-nums mt-0.5 ${m.tone}`}>
                <AnimatedNumber value={m.num} decimals={m.decimals} suffix={m.suffix} />
              </p>
            </Card>
          ))}
        </div>
      )}

      {/* Main Split: Interactive Floor Plan + Explainable Table Inspector */}
      <div className="grid xl:grid-cols-[1fr_360px] gap-4">
        <Card className="p-3 overflow-auto venue-grid max-h-[620px]">
          <svg width={1080} height={720} viewBox="0 0 1400 940" className="select-none">
            {data.elements
              .filter((e) => e.kind !== 'table')
              .map((z) => (
                <g key={z.id}>
                  <rect
                    x={z.x}
                    y={z.y}
                    width={z.width}
                    height={z.height}
                    rx={10}
                    fill={
                      z.zoneType === 'warm'
                        ? 'rgba(212,175,106,0.14)'
                        : z.zoneType === 'draught' || z.zoneType === 'door'
                          ? 'rgba(184,100,108,0.14)'
                          : z.zoneType === 'accessible'
                            ? 'rgba(26,93,102,0.14)'
                            : z.zoneType === 'stage'
                              ? 'rgba(14,77,58,0.14)'
                              : 'rgba(229,221,208,0.4)'
                    }
                    stroke={z.zoneType === 'warm' ? '#D4AF6A' : z.zoneType === 'draught' ? '#C2737A' : z.zoneType === 'accessible' ? '#569BA3' : '#C5BBAE'}
                    strokeWidth={1.5}
                    strokeDasharray={z.kind === 'zone' ? '6 4' : undefined}
                  />
                  {z.height > z.width * 2 ? (
                    <text
                      x={z.x + z.width / 2}
                      y={z.y + z.height / 2}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(-90 ${z.x + z.width / 2} ${z.y + z.height / 2})`}
                      fontSize={11}
                      fontWeight={600}
                      fill="#1A5D66"
                      letterSpacing="0.06em"
                    >
                      {z.name}
                    </text>
                  ) : (
                    <text x={z.x + z.width / 2} y={z.kind === 'zone' ? z.y + 16 : z.y + z.height / 2 + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="#4F4942">
                      {z.name}
                    </text>
                  )}
                </g>
              ))}

            {/* Data-driven SVG seat-transfer traces (only from real optimizer diff!) */}
            {activeVersion?.diff
              .filter((d) => d.kind === 'table_changed' && d.fromTableName && d.toTableName)
              .slice(0, 14)
              .map((d, i) => {
                const fromT = tables.find((t) => t.name === d.fromTableName);
                const toT = tables.find((t) => t.name === d.toTableName);
                if (!fromT || !toT) return null;
                const x1 = fromT.x + fromT.width / 2;
                const y1 = fromT.y + fromT.height / 2;
                const x2 = toT.x + toT.width / 2;
                const y2 = toT.y + toT.height / 2;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2 - 28;
                return (
                  <path
                    key={`trace-${d.guestId}-${i}`}
                    d={`M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`}
                    fill="none"
                    stroke="#0E4D3A"
                    strokeOpacity={0.55}
                    strokeWidth={2}
                    className="sf-trace-line pointer-events-none"
                  />
                );
              })}

            {tables.map((t) => {
              const assigns = data.seatAssignments.filter((a) => a.tableId === t.id);
              const hasLate = assigns.some((a) => guestMap.get(a.guestId)?.rsvpStatus === 'late_confirmed');
              const hasWc = assigns.some((a) => guestMap.get(a.guestId)?.needsWheelchair);
              const hasViolation = activeVersion?.violations.some((v) => v.tableId === t.id && v.severity === 'hard');
              const isSel = selectedTable?.id === t.id;
              const fill = hasViolation
                ? '#FDF2F3'
                : hasLate
                  ? '#FFF6DC'
                  : isSel
                    ? '#E8F1ED'
                    : '#FFFFFF';
              const stroke = hasViolation ? '#B8646C' : hasLate ? '#B0893E' : isSel ? '#0E4D3A' : '#BFB3A0';

              return (
                <g
                  key={t.id}
                  transform={`translate(${t.x}, ${t.y})`}
                  onClick={() => setSelectedTableId(t.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggingGuestId) {
                      moveGuestToTable(draggingGuestId, t.id);
                      setDraggingGuestId(null);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {hasLate && (
                    t.shape === 'round' ? (
                      <ellipse cx={t.width / 2} cy={t.height / 2} rx={t.width / 2 + 8} ry={t.height / 2 + 8} fill="none" stroke="#B0893E" strokeWidth={2.5} className="sf-arrival-ring pointer-events-none" />
                    ) : (
                      <rect x={-7} y={-7} width={t.width + 14} height={t.height + 14} rx={15} fill="none" stroke="#B0893E" strokeWidth={2.5} className="sf-arrival-ring pointer-events-none" />
                    )
                  )}
                  {t.shape === 'round' ? (
                    <ellipse cx={t.width / 2} cy={t.height / 2} rx={t.width / 2} ry={t.height / 2} fill={fill} stroke={stroke} strokeWidth={isSel || hasLate ? 3 : 2} />
                  ) : (
                    <rect width={t.width} height={t.height} rx={10} fill={fill} stroke={stroke} strokeWidth={isSel || hasLate ? 3 : 2} />
                  )}
                  <text x={t.width / 2} y={t.height / 2 - 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#1C1917">
                    {t.name}
                  </text>
                  <text x={t.width / 2} y={t.height / 2 + 12} textAnchor="middle" fontSize={10} fill={hasLate ? '#8A6724' : '#4F4942'}>
                    {assigns.length}/{t.capacity}{hasWc ? ' · WC' : ''}{hasLate ? ' · NEW' : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </Card>

        {/* Table Inspector & Drag-and-Drop Guest Reassignment */}
        <Card className="p-5 flex flex-col max-h-[620px]">
          {selectedTable ? (
            <>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div>
                  <h2 className="heading-6 text-[#1C1917]">{selectedTable.name}</h2>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {selectedTable.isWarmZone && <Badge tone="gold"><Flame size={11} /> Warm</Badge>}
                    {selectedTable.isWheelchairAccessible && <Badge tone="teal"><Wheelchair size={11} /> WC OK</Badge>}
                    {selectedTable.isDraughtZone && <Badge tone="rose"><Wind size={11} /> Draught</Badge>}
                  </div>
                </div>
                <Badge tone="emerald">
                  <span className="font-mono">{selectedTableAssignments.length}/{selectedTable.capacity}</span>
                </Badge>
              </div>

              {selectedTableExp && selectedTableExp.highlights.length > 0 && (
                <div className="mb-3 rounded-lg border border-[#C5DDD3] bg-[#E8F1ED] p-2.5 text-[11px] text-[#0E4D3A] space-y-1">
                  {selectedTableExp.highlights.map((h) => (
                    <p key={h} className="flex items-center gap-1"><CheckCircle size={12} weight="fill" /> {h}</p>
                  ))}
                </div>
              )}

              <p className="caption-5 text-[#7A7269] mb-2">Drag any guest onto another table on the floor plan to test live hard-constraint validation:</p>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={selectedTable.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.2, ease: SF_EASE }}
                    className="space-y-2"
                  >
                    {selectedTableAssignments.map((a) => {
                      const g = guestMap.get(a.guestId);
                      if (!g) return null;
                      return (
                        <div
                          key={a.guestId}
                          draggable={!a.isLocked}
                          onDragStart={() => setDraggingGuestId(a.guestId)}
                          className={`rounded-lg border p-2.5 text-xs transition-all duration-150 hover:border-[#C5DDD3] ${
                            g.rsvpStatus === 'late_confirmed'
                              ? 'border-[#DFC080] bg-[#FFFCF5]'
                              : 'border-[#E5DDD0] bg-[#FAF7F2]'
                          } ${!a.isLocked ? 'cursor-grab active:cursor-grabbing active:scale-[0.99]' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#1C1917] inline-flex items-center gap-1.5">
                              {g.rsvpStatus === 'late_confirmed' && <StatusPulse tone="gold" />}
                              {g.fullName}
                              {g.rsvpStatus === 'late_confirmed' && <span className="text-[10px] text-[#8A6724] font-semibold">LATE</span>}
                            </span>
                            <button
                              onClick={() => toggleLock(a.guestId, a.isLocked)}
                              className="p-1 rounded hover:bg-[#EAE2D4] cursor-pointer"
                              title={a.isLocked ? 'Unlock seat' : 'Lock seat'}
                            >
                              {a.isLocked ? <Lock size={13} className="text-[#B0893E]" weight="fill" /> : <LockOpen size={13} className="text-[#7A7269]" />}
                            </button>
                          </div>
                          <p className="text-[11px] text-[#7A7269] mt-0.5">
                            {labelizeDietary(g.dietary)}{g.needsWheelchair ? ' · Wheelchair' : ''}{g.ageGroup === 'senior' ? ` · ${g.age}y` : ''}
                          </p>
                          {a.reasons[0] && (
                            <p className="text-[10px] text-[#0E4D3A] mt-1">{a.reasons[0]}</p>
                          )}
                        </div>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#7A7269]">Select a table to inspect guests.</p>
          )}
        </Card>
      </div>

      {/* Before/After Diff Panel + Soft-Constraint Weights */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2 mb-3">
            <ArrowsLeftRight size={18} className="text-[#B0893E]" />
            Before & After Change Diff ({activeVersion?.diff.length || 0})
          </h2>
          {!activeVersion || activeVersion.diff.length === 0 ? (
            <p className="text-sm text-[#7A7269]">
              Click <strong>Simulate Late RSVP (+4)</strong> to insert the Bhatia family and see the exact proposed before-and-after diff preserving locked seats.
            </p>
          ) : (
            <div className="divide-y divide-[#EFE8DC] max-h-60 overflow-y-auto">
              {activeVersion.diff.map((d, i) => (
                <div key={`${d.guestId}-${i}`} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1C1917]">{d.guestName}</span>
                    <Badge tone={d.kind === 'added_guest' ? 'gold' : 'emerald'}>
                      {d.kind === 'added_guest' ? `New → ${d.toTableName}` : d.kind === 'table_changed' ? `${d.fromTableName} → ${d.toTableName}` : `${d.fromSlotLabel} → ${d.toSlotLabel}`}
                    </Badge>
                  </div>
                  <p className="text-[#7A7269] mt-0.5">{d.reason}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="title-3 font-semibold text-[#1C1917]">Soft-Constraint Weights</h2>
          {[
            { key: 'householdTogether' as const, label: 'Keep households together', min: 20, max: 200 },
            { key: 'avoidDraughtForSeniors' as const, label: 'Shield elders from draughts', min: 20, max: 200 },
            { key: 'warmZoneForSeniors' as const, label: 'Seat warmth requests near heaters', min: 10, max: 160 },
            { key: 'preservePrevious' as const, label: 'Minimize moves on late RSVP', min: 20, max: 220 },
          ].map((s) => (
            <div key={s.key}>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#4F4942]">{s.label}</span>
                <span className="font-mono font-semibold text-[#0E4D3A]">{weights[s.key]}</span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                value={weights[s.key]}
                onChange={(e) => setWeights((p) => ({ ...p, [s.key]: Number(e.target.value) }))}
                className="w-full accent-[#0E4D3A]"
              />
            </div>
          ))}
        </Card>
      </div>

      {/* Violations Banner (if any) */}
      {activeVersion && activeVersion.violations.length > 0 && (
        <Card className="p-5">
          <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2 mb-2">
            <WarningCircle size={18} className="text-[#B0893E]" />
            Constraint Diagnostics ({activeVersion.violations.length})
          </h2>
          <ul className="space-y-1 text-xs text-[#4F4942]">
            {activeVersion.violations.slice(0, 8).map((v, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <Badge tone={v.severity === 'hard' ? 'rose' : 'gold'}>{v.severity}</Badge>
                <span>{v.message}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
