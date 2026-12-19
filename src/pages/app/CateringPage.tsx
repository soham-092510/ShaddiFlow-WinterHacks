import React, { useEffect, useState } from 'react';
import { ForkKnife, WarningCircle } from '@phosphor-icons/react';
import { apiFetch, downloadCsvReport } from '@/lib/api';
import { DEMO_WEDDING_ID, labelizeDietary } from '@/lib/utils';
import { Badge, Button, Card, Skeleton } from '@/components/ui/primitives';

interface CateringResponse {
  totalMeals: number;
  totalsByDietary: Record<string, number>;
  allergies: Array<{ guestId: string; fullName: string; allergy: string; dietary: string; tableName: string }>;
  bySlot: Array<{ slotId: string; label: string; total: number; counts: Record<string, number> }>;
  byTable: Array<{ tableId: string; tableName: string; total: number; counts: Record<string, number>; allergyCount: number }>;
  disclaimer: string;
}

export function CateringPage() {
  const [data, setData] = useState<CateringResponse | null>(null);

  useEffect(() => {
    apiFetch<CateringResponse>(`/weddings/${DEMO_WEDDING_ID}/catering`).then(setData);
  }, []);

  if (!data) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Kitchen & Service</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Meal & Catering Management</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">{data.totalMeals} confirmed meals across {data.byTable.length} tables.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => downloadCsvReport(DEMO_WEDDING_ID, 'dietary', 'shaadiflow-catering-dietary.csv')}>
          Export Catering CSV
        </Button>
      </div>

      {/* Safety Notice */}
      <Card className="p-4 border-[#DFC080] bg-[#FFFCF5] flex items-start gap-3 text-sm text-[#6B501B]">
        <WarningCircle size={20} className="shrink-0 mt-0.5" weight="duotone" />
        <p>{data.disclaimer}</p>
      </Card>

      {/* Totals */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {Object.entries(data.totalsByDietary).map(([diet, count]) => (
          <Card key={diet} className="p-4 text-center">
            <p className="caption-5 text-[#7A7269]">{labelizeDietary(diet)}</p>
            <p className="font-mono text-2xl font-semibold text-[#0E4D3A] tabular-nums mt-1">{count}</p>
          </Card>
        ))}
      </div>

      {/* By Slot */}
      <Card className="p-5">
        <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2 mb-4">
          <ForkKnife size={18} className="text-[#0E4D3A]" weight="duotone" />
          Meal Counts by Lunch Time Slot
        </h2>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
          {data.bySlot.map((s) => (
            <div key={s.slotId} className="rounded-xl border border-[#E5DDD0] bg-[#FCF9F4] p-4">
              <p className="text-xs font-semibold text-[#1C1917]">{s.label}</p>
              <p className="font-mono text-lg font-semibold text-[#0E4D3A] mt-1">{s.total} plates</p>
              <div className="mt-2 space-y-1 text-xs text-[#4F4942]">
                {Object.entries(s.counts).map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span>{labelizeDietary(k)}</span>
                    <span className="font-mono font-medium">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Allergy Review Table */}
      <Card className="p-5">
        <h2 className="title-3 font-semibold text-[#1C1917] mb-3">
          Flagged Allergies for Staff Review ({data.allergies.length})
        </h2>
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F2ECE1] border-b border-[#E5DDD0] text-xs uppercase text-[#4F4942]">
              <tr>
                <th className="px-4 py-2.5">Guest</th>
                <th className="px-4 py-2.5">Allergy Flag</th>
                <th className="px-4 py-2.5">Meal Type</th>
                <th className="px-4 py-2.5">Table</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE8DC]">
              {data.allergies.map((a) => (
                <tr key={a.guestId}>
                  <td className="px-4 py-2.5 font-medium">{a.fullName}</td>
                  <td className="px-4 py-2.5"><Badge tone="rose">{a.allergy}</Badge></td>
                  <td className="px-4 py-2.5 text-xs text-[#4F4942]">{labelizeDietary(a.dietary)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{a.tableName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
