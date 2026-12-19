import React, { useEffect, useState } from 'react';
import { ArrowSquareOut, Clock, CheckCircle } from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID, formatDateTime, labelizeSide } from '@/lib/utils';
import { Badge, Button, Card, Skeleton } from '@/components/ui/primitives';

export function RsvpsPage() {
  const [data, setData] = useState<{
    submissions: Array<{ id: string; householdName: string; side: string; city: string; isLate: boolean; submittedAt: string }>;
    pendingHouseholds: Array<{ id: string; name: string; side: string; city: string; member_count: number; demo_plain_token: string | null }>;
  } | null>(null);

  useEffect(() => {
    apiFetch<typeof data>(`/weddings/${DEMO_WEDDING_ID}/rsvps`).then(setData);
  }, []);

  if (!data) {
    return <Skeleton className="h-72 w-full" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="caption-3 text-[#B0893E]">Live Response Feed</p>
        <h1 className="heading-4 text-[#1C1917] mt-1">RSVP Management</h1>
        <p className="body-6 text-[#7A7269] mt-0.5">Track submissions from secure household invitation links and follow up on pending families.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2">
              <Clock size={18} className="text-[#B0893E]" weight="duotone" />
              Pending Households ({data.pendingHouseholds.length})
            </h2>
          </div>
          {data.pendingHouseholds.length === 0 ? (
            <p className="text-sm text-[#7A7269]">All households have responded.</p>
          ) : (
            <div className="divide-y divide-[#EFE8DC]">
              {data.pendingHouseholds.map((h) => (
                <div key={h.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#1C1917]">{h.name}</p>
                    <p className="caption-5 text-[#7A7269]">{h.member_count} guests · {labelizeSide(h.side)} · {h.city}</p>
                  </div>
                  {h.demo_plain_token && (
                    <a href={`/invite/${h.demo_plain_token}`} target="_blank" rel="noreferrer">
                      <Button variant="outline" size="sm">
                        <ArrowSquareOut size={14} /> Open RSVP
                      </Button>
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2 mb-4">
            <CheckCircle size={18} className="text-[#0E4D3A]" weight="duotone" />
            Recent Submissions ({data.submissions.length})
          </h2>
          {data.submissions.length === 0 ? (
            <p className="text-sm text-[#7A7269]">Open any household invite link or run the Late RSVP Demo to record a new live submission.</p>
          ) : (
            <div className="divide-y divide-[#EFE8DC]">
              {data.submissions.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#1C1917]">{s.householdName}</p>
                    <p className="caption-5 text-[#7A7269]">{formatDateTime(s.submittedAt)} · {s.city}</p>
                  </div>
                  <Badge tone={s.isLate ? 'gold' : 'emerald'}>{s.isLate ? 'Late RSVP' : 'Submitted'}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
