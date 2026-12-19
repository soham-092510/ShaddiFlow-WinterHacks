import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MagnifyingGlass, SignOut, Wheelchair, Flame, ArrowLeft } from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DEMO_WEDDING_ID, labelizeDietary } from '@/lib/utils';
import { Badge, Button, Card, ShaadiLogo, Skeleton } from '@/components/ui/primitives';
import { AnimatedNumber } from '@/components/motion/MotionPrimitives';

interface CoordinatorGuest {
  id: string;
  fullName: string;
  side: string;
  dietary: string;
  allergies: string;
  needsWheelchair: boolean;
  prefersWarm: boolean;
  checkInStatus: 'not_arrived' | 'arrived' | 'seated' | 'checked_out';
  tableName: string;
  slotLabel: string;
}

interface CoordResponse {
  approvedPlanLabel: string;
  checkInStats: Record<string, number>;
  guests: CoordinatorGuest[];
}

export function CoordinatorLivePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<CoordResponse | null>(null);
  const [search, setSearch] = useState('');

  const load = () => {
    apiFetch<CoordResponse>(`/weddings/${DEMO_WEDDING_ID}/coordinator`).then(setData);
  };

  useEffect(load, []);

  const updateStatus = async (guestId: string, nextStatus: CoordinatorGuest['checkInStatus']) => {
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/guests/${guestId}`, {
      method: 'PATCH',
      body: JSON.stringify({ checkInStatus: nextStatus }),
    });
    setData((prev) => {
      if (!prev) return prev;
      const updated = prev.guests.map((g) => (g.id === guestId ? { ...g, checkInStatus: nextStatus } : g));
      return {
        ...prev,
        guests: updated,
        checkInStats: {
          not_arrived: updated.filter((g) => g.checkInStatus === 'not_arrived').length,
          arrived: updated.filter((g) => g.checkInStatus === 'arrived').length,
          seated: updated.filter((g) => g.checkInStatus === 'seated').length,
          checked_out: updated.filter((g) => g.checkInStatus === 'checked_out').length,
        },
      };
    });
  };

  const filtered = (data?.guests || []).filter(
    (g) =>
      g.fullName.toLowerCase().includes(search.toLowerCase()) ||
      g.tableName.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      <header className="sticky top-0 z-20 h-16 bg-white border-b border-[#E5DDD0] px-4 sm:px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ShaadiLogo compact />
          <div>
            <p className="text-sm font-semibold text-[#1C1917]">Live Check-in Console</p>
            <p className="caption-5 text-[#7A7269]">{data?.approvedPlanLabel || 'Loading...'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {user?.role === 'organizer' && (
            <Link to="/app">
              <Button variant="outline" size="sm"><ArrowLeft size={14} /> Organizer</Button>
            </Link>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              logout();
              navigate('/');
            }}
          >
            <SignOut size={16} />
          </Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        {!data ? (
          <Skeleton className="h-80 w-full" />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { key: 'not_arrived', label: 'Expected', val: data.checkInStats.not_arrived },
                { key: 'arrived', label: 'Arrived', val: data.checkInStats.arrived },
                { key: 'seated', label: 'Seated', val: data.checkInStats.seated },
                { key: 'checked_out', label: 'Departed', val: data.checkInStats.checked_out },
              ].map((s) => (
                <Card key={s.key} className="p-4 text-center sf-card-lift">
                  <p className="caption-5 text-[#7A7269]">{s.label}</p>
                  <p className="font-mono text-2xl font-semibold text-[#0E4D3A] tabular-nums mt-0.5">
                    <AnimatedNumber value={s.val ?? 0} />
                  </p>
                </Card>
              ))}
            </div>

            <div className="relative">
              <MagnifyingGlass size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7A7269]" />
              <input
                type="search"
                placeholder="Quick guest or table lookup..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-[#DDD3C3] bg-white pl-10 pr-4 py-3 text-sm focus:outline-none focus:border-[#0E4D3A]"
              />
            </div>

            <div className="space-y-2.5">
              {filtered.slice(0, 50).map((g) => (
                <Card key={g.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#1C1917]">{g.fullName}</span>
                      {g.needsWheelchair && <Badge tone="teal"><Wheelchair size={11} /> WC</Badge>}
                      {g.prefersWarm && <Badge tone="gold"><Flame size={11} /> Warm</Badge>}
                    </div>
                    <p className="caption-5 text-[#7A7269] mt-0.5">
                      Table <strong className="font-mono text-[#0E4D3A]">{g.tableName}</strong> · {g.slotLabel} · {labelizeDietary(g.dietary)}
                      {g.allergies ? ` · Allergy: ${g.allergies}` : ''}
                    </p>
                  </div>
                  <select
                    value={g.checkInStatus}
                    onChange={(e) => updateStatus(g.id, e.target.value as CoordinatorGuest['checkInStatus'])}
                    className="rounded-lg border border-[#DDD3C3] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="not_arrived">Not arrived</option>
                    <option value="arrived">Arrived</option>
                    <option value="seated">Seated</option>
                    <option value="checked_out">Checked out</option>
                  </select>
                </Card>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
