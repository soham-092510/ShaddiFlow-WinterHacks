import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
} from 'recharts';
import {
  UsersThree,
  CheckCircle,
  Clock,
  Wheelchair,
  ForkKnife,
  ShieldWarning,
  GitBranch,
  ArrowRight,
  WarningCircle,
} from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID, formatDateTime, labelizeDietary } from '@/lib/utils';
import { Badge, Button, Card, Skeleton } from '@/components/ui/primitives';
import { AnimatedNumber, StaggerGroup, StaggerItem } from '@/components/motion/MotionPrimitives';

interface OverviewResponse {
  wedding: {
    id: string;
    name: string;
    coupleNames: string;
    date: string;
    venueName: string;
    venueCity: string;
    dressCode: string;
  };
  metrics: {
    totalInvited: number;
    confirmedGuests: number;
    lateConfirmedGuests: number;
    pendingRsvps: number;
    declinedGuests: number;
    totalHouseholds: number;
    totalEvents: number;
    seatingCapacity: number;
    assignedSeats: number;
    unassignedGuests: number;
    wheelchairNeeds: number;
    elderlyGuests: number;
    dietarySpecialCount: number;
    keepApartPairs: number;
    hardViolations: number;
  };
  charts: {
    rsvpChart: Array<{ name: string; value: number; color: string }>;
    attendanceByEvent: Array<{ name: string; fullName: string; confirmed: number; pending: number }>;
    arrivalChart: Array<{ name: string; fullLabel: string; assigned: number; capacity: number }>;
    mealChart: Array<{ name: string; value: number }>;
    seatingAllocation: Array<{ name: string; value: number; color: string }>;
    familyChart: Array<{ name: string; value: number }>;
  };
  latestRun: {
    id: string;
    status: string;
    executionMode: string;
    triggerType: string;
    finishedAt: string | null;
    steps: Array<{ stateName: string; durationMs: number; status: string }>;
  } | null;
  pendingDraft: {
    id: string;
    versionNumber: number;
    label: string;
    createdAt: string;
  } | null;
  recentUpdates: Array<{
    id: string;
    fullName: string;
    rsvpStatus: string;
    dietary: string;
    needsWheelchair: boolean;
    updatedAt: string;
  }>;
}

const MEAL_COLORS = ['#0E4D3A', '#B0893E', '#2D7561', '#C2737A', '#6E8898', '#8C7A6B'];

export function OverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<OverviewResponse>(`/weddings/${DEMO_WEDDING_ID}/overview`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load dashboard.'));
  }, []);

  if (error) {
    return (
      <Card className="p-8 text-center">
        <WarningCircle size={32} className="mx-auto text-[#B8646C] mb-2" />
        <p className="text-sm text-[#4F4942]">{error}</p>
      </Card>
    );
  }

  if (!data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <div className="grid lg:grid-cols-2 gap-4">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  const m = data.metrics;
  const kpis = [
    { label: 'Confirmed guests', num: m.confirmedGuests, denom: ` / ${m.totalInvited}`, sub: `${m.pendingRsvps} pending · ${m.declinedGuests} declined`, icon: CheckCircle },
    { label: 'Seats assigned', num: m.assignedSeats, denom: ` / ${m.seatingCapacity}`, sub: m.unassignedGuests > 0 ? `${m.unassignedGuests} awaiting placement` : 'All confirmed seated', icon: UsersThree },
    { label: 'Wheelchair & elders', num: m.wheelchairNeeds, denom: ' WC', sub: `${m.elderlyGuests} senior guests protected`, icon: Wheelchair },
    { label: 'Hard conflicts', num: m.hardViolations, denom: '', sub: `${m.keepApartPairs} keep-apart pairs enforced`, icon: ShieldWarning },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Organizer Command Center</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">{data.wedding.name}</h1>
          <p className="body-6 text-[#7A7269] mt-1">
            {data.wedding.venueName}, {data.wedding.venueCity} · {data.metrics.totalEvents} events · {data.metrics.totalHouseholds} households
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/app/venue">
            <Button variant="outline" size="sm">Open Floor Plan</Button>
          </Link>
          <Link to="/app/seating">
            <Button size="sm">
              Smart Seating
              <ArrowRight size={15} />
            </Button>
          </Link>
        </div>
      </div>

      {/* Pending Draft Approval Alert */}
      {data.pendingDraft && (
        <Card className="p-4 border-[#DFC080] bg-[#FFFCF5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Clock size={22} className="text-[#8A6724] shrink-0 mt-0.5" weight="duotone" />
            <div>
              <p className="text-sm font-semibold text-[#1C1917]">
                Draft awaiting organizer approval: {data.pendingDraft.label}
              </p>
              <p className="caption-5 text-[#7A7269]">
                Generated {formatDateTime(data.pendingDraft.createdAt)}. Your approved baseline remains live until you publish.
              </p>
            </div>
          </div>
          <Link to="/app/seating">
            <Button variant="gold" size="sm">Review & Approve</Button>
          </Link>
        </Card>
      )}

      {/* KPI Row */}
      <StaggerGroup className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" stagger={0.055}>
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <StaggerItem key={k.label}>
              <Card className="p-5 sf-card-lift h-full">
                <div className="flex items-start justify-between">
                  <span className="caption-4 text-[#7A7269]">{k.label}</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F2ECE1] text-[#0E4D3A]">
                    <Icon size={17} weight="duotone" />
                  </span>
                </div>
                <p className="font-mono text-2xl font-semibold text-[#1C1917] tabular-nums mt-2">
                  <AnimatedNumber value={k.num} />
                  {k.denom}
                </p>
                <p className="caption-5 text-[#7A7269] mt-1">{k.sub}</p>
              </Card>
            </StaggerItem>
          );
        })}
      </StaggerGroup>

      {/* Charts Grid (6 real data-backed interactive charts!) */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="title-3 font-semibold text-[#1C1917]">Arrival Slot Distribution (Royal Lunch)</h2>
            <Link to="/app/slots" className="text-xs font-semibold text-[#0E4D3A] hover:underline">Manage slots</Link>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.arrivalChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE8DC" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#4F4942' }} />
                <YAxis tick={{ fontSize: 12, fill: '#4F4942' }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E5DDD0', fontSize: 12 }} />
                <Bar dataKey="capacity" name="Capacity" fill="#EAE2D4" radius={[6, 6, 0, 0]} />
                <Bar dataKey="assigned" name="Assigned" fill="#0E4D3A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="title-3 font-semibold text-[#1C1917]">Attendance by Wedding Event</h2>
            <Link to="/app/schedule" className="text-xs font-semibold text-[#0E4D3A] hover:underline">Schedule</Link>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.attendanceByEvent} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE8DC" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#4F4942' }} />
                <YAxis tick={{ fontSize: 12, fill: '#4F4942' }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E5DDD0', fontSize: 12 }} />
                <Bar dataKey="confirmed" name="Confirmed" stackId="a" fill="#0E4D3A" radius={[0, 0, 0, 0]} />
                <Bar dataKey="pending" name="Pending" stackId="a" fill="#D4AF6A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="title-3 font-semibold text-[#1C1917] mb-3">RSVP Progress</h2>
          <div className="h-52 flex items-center">
            <ResponsiveContainer width="55%" height="100%">
              <PieChart>
                <Pie data={data.charts.rsvpChart} dataKey="value" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={2}>
                  {data.charts.rsvpChart.map((e) => <Cell key={e.name} fill={e.color} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E5DDD0', fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2">
              {data.charts.rsvpChart.map((r) => (
                <div key={r.name} className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 text-[#4F4942]">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                    {r.name}
                  </span>
                  <span className="font-mono font-semibold text-[#1C1917] tabular-nums">{r.value}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="title-3 font-semibold text-[#1C1917] mb-3">Seating Allocation</h2>
          <div className="h-52 flex items-center">
            <ResponsiveContainer width="55%" height="100%">
              <PieChart>
                <Pie data={data.charts.seatingAllocation} dataKey="value" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={2}>
                  {data.charts.seatingAllocation.map((e) => <Cell key={e.name} fill={e.color} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E5DDD0', fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2">
              {data.charts.seatingAllocation.map((r) => (
                <div key={r.name} className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 text-[#4F4942]">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                    {r.name}
                  </span>
                  <span className="font-mono font-semibold text-[#1C1917] tabular-nums">{r.value}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="title-3 font-semibold text-[#1C1917]">Meal Preferences</h2>
            <Link to="/app/catering" className="text-xs font-semibold text-[#0E4D3A] hover:underline">Catering sheet</Link>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.mealChart} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                <XAxis type="number" tick={{ fontSize: 11, fill: '#4F4942' }} />
                <YAxis type="category" dataKey="name" width={88} tick={{ fontSize: 11, fill: '#4F4942' }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E5DDD0', fontSize: 12 }} />
                <Bar dataKey="value" name="Guests" radius={[0, 6, 6, 0]}>
                  {data.charts.mealChart.map((m, idx) => <Cell key={m.name} fill={MEAL_COLORS[idx % MEAL_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="title-3 font-semibold text-[#1C1917] mb-3">Family & Relationship Distribution</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.familyChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE8DC" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#4F4942' }} />
                <YAxis tick={{ fontSize: 11, fill: '#4F4942' }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E5DDD0', fontSize: 12 }} />
                <Bar dataKey="value" name="Guests" fill="#B0893E" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Bottom Row: Latest AWS Step Functions Run + Recent Updates */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <GitBranch size={19} className="text-[#0E4D3A]" weight="duotone" />
              <h2 className="title-3 font-semibold text-[#1C1917]">AWS Step Functions Pipeline</h2>
            </div>
            <Badge tone={data.latestRun?.status === 'succeeded' ? 'emerald' : 'gold'}>
              {data.latestRun?.status || 'Ready'}
            </Badge>
          </div>
          {data.latestRun ? (
            <div className="space-y-2">
              <p className="caption-5 text-[#7A7269]">
                Mode: <code className="font-mono">{data.latestRun.executionMode}</code> · Trigger: {data.latestRun.triggerType}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.latestRun.steps.map((s) => (
                  <span key={s.stateName} className="rounded-md border border-[#C5DDD3] bg-[#E8F1ED] px-2 py-1 text-[11px] font-medium text-[#0E4D3A]">
                    {s.stateName} · {s.durationMs}ms
                  </span>
                ))}
              </div>
              <div className="pt-2">
                <Link to="/app/seating" className="text-xs font-semibold text-[#0E4D3A] hover:underline">
                  Inspect full workflow execution →
                </Link>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#7A7269]">No executions recorded yet.</p>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <ForkKnife size={19} className="text-[#B0893E]" weight="duotone" />
              <h2 className="title-3 font-semibold text-[#1C1917]">Latest Guest Updates</h2>
            </div>
            <Link to="/app/guests" className="text-xs font-semibold text-[#0E4D3A] hover:underline">View all 400</Link>
          </div>
          <div className="divide-y divide-[#EFE8DC]">
            {data.recentUpdates.map((g) => (
              <div key={g.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-[#1C1917] truncate">{g.fullName}</p>
                  <p className="caption-5 text-[#7A7269]">
                    {labelizeDietary(g.dietary)}{g.needsWheelchair ? ' · Wheelchair' : ''}
                  </p>
                </div>
                <Badge tone={g.rsvpStatus === 'late_confirmed' ? 'gold' : g.rsvpStatus === 'confirmed' ? 'emerald' : g.rsvpStatus === 'declined' ? 'rose' : 'neutral'}>
                  {g.rsvpStatus.replace('_', ' ')}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
