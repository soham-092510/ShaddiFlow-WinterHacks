import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarBlank, Clock, MapPin, UsersThree, ArrowRight } from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID } from '@/lib/utils';
import { Badge, Button, Card, Skeleton } from '@/components/ui/primitives';

interface EventItem {
  id: string;
  name: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  venueArea: string;
  hasSlots: boolean;
  confirmedCount: number;
  pendingCount: number;
  slots: Array<{ id: string; label: string; capacity: number }>;
}

export function SchedulePage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ events: EventItem[] }>(`/weddings/${DEMO_WEDDING_ID}/events`)
      .then((res) => setEvents(res.events))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Skeleton className="h-80 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Multi-Event Coordination</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Wedding Event Schedule</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">Manage multiple ceremonies, staggered lunches, and evening receptions from one guest roster.</p>
        </div>
        <Link to="/app/slots">
          <Button size="sm">Manage Time Slots <ArrowRight size={15} /></Button>
        </Link>
      </div>

      <div className="space-y-4">
        {events.map((ev, idx) => (
          <Card key={ev.id} className="p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="gold">Function {idx + 1}</Badge>
                  {ev.hasSlots && <Badge tone="emerald">{ev.slots.length} staggered slots</Badge>}
                </div>
                <h2 className="heading-6 text-[#1C1917]">{ev.name}</h2>
                <p className="body-6 text-[#4F4942]">{ev.description}</p>
                <div className="flex flex-wrap gap-4 text-xs text-[#7A7269] pt-1">
                  <span className="inline-flex items-center gap-1.5"><CalendarBlank size={15} /> {ev.date}</span>
                  <span className="inline-flex items-center gap-1.5"><Clock size={15} /> {ev.startTime}–{ev.endTime}</span>
                  <span className="inline-flex items-center gap-1.5"><MapPin size={15} /> {ev.venueArea}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0E4D3A]">
                  <UsersThree size={18} />
                  <span className="font-mono tabular-nums">{ev.confirmedCount} confirmed</span>
                  <span className="text-xs font-normal text-[#7A7269]">({ev.pendingCount} pending)</span>
                </div>
                <div className="flex gap-2">
                  {ev.hasSlots && (
                    <Link to="/app/slots">
                      <Button variant="outline" size="sm">Slot Capacity</Button>
                    </Link>
                  )}
                  <Link to="/app/seating">
                    <Button variant="secondary" size="sm">Seating Plan</Button>
                  </Link>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
