import React, { useEffect, useState } from 'react';
import { ClockCountdown, CheckCircle, WarningCircle, Info } from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID } from '@/lib/utils';
import { Badge, Button, Card, Skeleton, Toast } from '@/components/ui/primitives';

interface SlotStat {
  slotId: string;
  label: string;
  capacity: number;
  assignedCount: number;
  firstChoiceCount: number;
  secondChoiceCount: number;
  thirdChoiceCount: number;
  flexibleCount: number;
  utilizationPct: number;
  overbooked: boolean;
  underutilized: boolean;
}

interface SlottedEvent {
  id: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  hasSlots: boolean;
  slotStats: SlotStat[];
  slotFirstChoicePct: number;
  slotSecondChoicePct: number;
  slotAssignments: Array<{ guestId: string; slotId: string; rankReceived: number; explanation: string }>;
}

export function SlotsPage() {
  const [events, setEvents] = useState<SlottedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<{ events: SlottedEvent[] }>(`/weddings/${DEMO_WEDDING_ID}/events`)
      .then((res) => setEvents(res.events.filter((e) => e.hasSlots)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const adjustCapacity = async (slotId: string, nextCap: number) => {
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/slots/${slotId}`, {
      method: 'PATCH',
      body: JSON.stringify({ capacity: nextCap }),
    });
    setToast(`Updated slot capacity to ${nextCap} and rebalanced allocations.`);
    load();
  };

  if (loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <p className="caption-3 text-[#B0893E]">Core Innovation Engine</p>
        <h1 className="heading-4 text-[#1C1917] mt-1">Multi-Event Slot Management</h1>
        <p className="body-6 text-[#7A7269] mt-0.5">
          Balances ranked guest slot preferences against strict capacity limits while keeping households together.
        </p>
      </div>

      {events.map((ev) => {
        const alternateReasons = ev.slotAssignments.filter((a) => a.rankReceived >= 2).slice(0, 6);
        return (
          <Card key={ev.id} className="p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="heading-6 text-[#1C1917] flex items-center gap-2">
                  <ClockCountdown size={22} className="text-[#0E4D3A]" weight="duotone" />
                  {ev.name}
                </h2>
                <p className="caption-5 text-[#7A7269]">{ev.date} · {ev.startTime}–{ev.endTime}</p>
              </div>
              <div className="flex gap-2">
                <Badge tone="emerald">{ev.slotFirstChoicePct}% got 1st choice</Badge>
                <Badge tone="gold">{ev.slotSecondChoicePct}% got 2nd choice</Badge>
              </div>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
              {ev.slotStats.map((s) => (
                <div
                  key={s.slotId}
                  className={`rounded-xl border p-4 space-y-3 ${
                    s.overbooked
                      ? 'border-[#D99DA3] bg-[#FDF6F7]'
                      : s.utilizationPct >= 95
                        ? 'border-[#DFC080] bg-[#FFFCF5]'
                        : 'border-[#E5DDD0] bg-[#FCF9F4]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[#1C1917]">{s.label}</p>
                    <Badge tone={s.overbooked ? 'rose' : s.utilizationPct >= 95 ? 'gold' : 'emerald'}>
                      <span className="font-mono tabular-nums">{s.utilizationPct}%</span>
                    </Badge>
                  </div>

                  <div>
                    <div className="h-2 w-full rounded-full bg-[#EAE2D4] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          s.overbooked ? 'bg-[#B8646C]' : s.utilizationPct >= 95 ? 'bg-[#B0893E]' : 'bg-[#0E4D3A]'
                        }`}
                        style={{ width: `${Math.min(100, s.utilizationPct)}%` }}
                      />
                    </div>
                    <p className="font-mono text-xs text-[#4F4942] mt-1.5 tabular-nums">
                      {s.assignedCount} / {s.capacity} guests
                    </p>
                  </div>

                  <div className="text-[11px] text-[#7A7269] space-y-0.5">
                    <p>1st choice: <strong className="text-[#1C1917]">{s.firstChoiceCount}</strong> · 2nd: <strong className="text-[#1C1917]">{s.secondChoiceCount}</strong></p>
                    <p>3rd choice: <strong className="text-[#1C1917]">{s.thirdChoiceCount}</strong> · Flexible: <strong className="text-[#1C1917]">{s.flexibleCount}</strong></p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#E5DDD0]">
                    <span className="caption-5 text-[#7A7269]">Adjust cap</span>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" className="px-2 py-0.5 text-xs" onClick={() => adjustCapacity(s.slotId, Math.max(20, s.capacity - 10))}>-10</Button>
                      <Button size="sm" variant="outline" className="px-2 py-0.5 text-xs" onClick={() => adjustCapacity(s.slotId, Math.min(300, s.capacity + 10))}>+10</Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {alternateReasons.length > 0 && (
              <div className="rounded-xl border border-[#E5DDD0] bg-[#FAF7F2] p-4">
                <p className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5 mb-2">
                  <Info size={15} className="text-[#0E4D3A]" />
                  Sample transparent slot-balancing explanations
                </p>
                <ul className="space-y-1.5 text-xs text-[#4F4942]">
                  {alternateReasons.map((a) => (
                    <li key={a.guestId} className="flex items-start gap-2">
                      {a.rankReceived === 1 ? (
                        <CheckCircle size={14} className="text-[#0E4D3A] shrink-0 mt-0.5" />
                      ) : (
                        <WarningCircle size={14} className="text-[#B0893E] shrink-0 mt-0.5" />
                      )}
                      <span>{a.explanation}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        );
      })}

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
