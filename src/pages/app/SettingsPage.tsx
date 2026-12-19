import React, { useEffect, useState } from 'react';
import { Cloud, ArrowCounterClockwise, ClockCounterClockwise } from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID, formatDateTime } from '@/lib/utils';
import { Badge, Button, Card, Skeleton, Toast } from '@/components/ui/primitives';

interface SettingsResponse {
  awsStatus: {
    mode: string;
    region: string;
    services: Array<{ name: string; role: string; status: string; detail: string }>;
  };
  auditLogs: Array<{ id: string; actor_name: string; action: string; entity_type: string; created_at: string }>;
  exports: Array<{ id: string; file_name: string; format: string; row_count: number; created_at: string }>;
}

export function SettingsPage() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [resetting, setResetting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = () => {
    apiFetch<SettingsResponse>(`/weddings/${DEMO_WEDDING_ID}/settings`).then(setData);
  };

  useEffect(load, []);

  const handleReset = async () => {
    setResetting(true);
    try {
      const res = await apiFetch<{ guestCount: number }>(`/weddings/${DEMO_WEDDING_ID}/demo/reset`, { method: 'POST' });
      setToast(`Reset demo cleanly to baseline (${res.guestCount} guests, Approved v1).`);
      load();
    } finally {
      setResetting(false);
    }
  };

  if (!data) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Infrastructure & Audit</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Settings & AWS Status</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">
            Runtime mode: <code className="font-mono">{data.awsStatus.mode}</code> · Region: <code className="font-mono">{data.awsStatus.region}</code>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={handleReset} disabled={resetting}>
          <ArrowCounterClockwise size={15} />
          {resetting ? 'Resetting...' : 'Reset 400-Guest Demo'}
        </Button>
      </div>

      {/* AWS Service Matrix */}
      <Card className="p-5">
        <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2 mb-4">
          <Cloud size={20} className="text-[#0E4D3A]" weight="duotone" />
          Amazon AWS Integration Matrix
        </h2>
        <div className="grid md:grid-cols-2 gap-3">
          {data.awsStatus.services.map((s) => (
            <div key={s.name} className="rounded-xl border border-[#E5DDD0] bg-[#FCF9F4] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#1C1917]">{s.name}</p>
                <Badge tone={s.status === 'configured' ? 'emerald' : s.status === 'ready_iac' ? 'gold' : 'neutral'}>
                  {s.status.replace('_', ' ')}
                </Badge>
              </div>
              <p className="caption-5 font-medium text-[#4F4942]">{s.role}</p>
              <p className="caption-5 text-[#7A7269]">{s.detail}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Audit Log */}
      <Card className="p-5">
        <h2 className="title-3 font-semibold text-[#1C1917] flex items-center gap-2 mb-3">
          <ClockCounterClockwise size={18} className="text-[#B0893E]" />
          Security & Change Audit Log
        </h2>
        <div className="divide-y divide-[#EFE8DC] max-h-72 overflow-y-auto text-xs">
          {data.auditLogs.map((a) => (
            <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="font-mono font-semibold text-[#0E4D3A]">{a.action}</span>
                <span className="text-[#7A7269] ml-2">by {a.actor_name}</span>
              </div>
              <span className="text-[#7A7269]">{formatDateTime(a.created_at)}</span>
            </div>
          ))}
        </div>
      </Card>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
