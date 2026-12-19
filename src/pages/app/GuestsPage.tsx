import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  MagnifyingGlass,
  Plus,
  DownloadSimple,
  UploadSimple,
  Trash,
  Wheelchair,
  Flame,
  Lock,
} from '@phosphor-icons/react';
import { apiFetch, downloadCsvReport } from '@/lib/api';
import { DEMO_WEDDING_ID, labelizeDietary, labelizeSide } from '@/lib/utils';
import { Badge, Button, Card, EmptyState, Skeleton, Toast } from '@/components/ui/primitives';

interface GuestRow {
  id: string;
  fullName: string;
  householdName: string;
  side: string;
  ageGroup: string;
  age: number;
  email: string;
  rsvpStatus: string;
  dietary: string;
  allergies: string;
  needsWheelchair: boolean;
  prefersWarm: boolean;
  assignedTable: { tableId: string; tableName: string; isLocked: boolean } | null;
}

export function GuestsPage() {
  const [params] = useSearchParams();
  const [guests, setGuests] = useState<GuestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(params.get('search') || '');
  const [sideFilter, setSideFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [specialFilter, setSpecialFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const [showCsv, setShowCsv] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'emerald' | 'rose' } | null>(null);

  const [newGuest, setNewGuest] = useState({
    firstName: '',
    lastName: '',
    householdName: '',
    side: 'friend',
    ageGroup: 'adult',
    dietary: 'vegetarian',
    needsWheelchair: false,
    prefersWarm: false,
    rsvpStatus: 'confirmed',
  });

  const [csvText, setCsvText] = useState('firstName,lastName,householdName,side,ageGroup,dietary,needsWheelchair\nRaghav,Mehta,Mehta Extended,bride,adult,jain,false\nDadi,Mehta,Mehta Extended,bride,senior,jain,true');

  const loadGuests = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (sideFilter !== 'all') qs.set('side', sideFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (specialFilter !== 'all') qs.set('filter', specialFilter);
      const res = await apiFetch<{ guests: GuestRow[] }>(`/weddings/${DEMO_WEDDING_ID}/guests?${qs.toString()}`);
      setGuests(res.guests);
      setPage(1);
    } finally {
      setLoading(false);
    }
  }, [search, sideFilter, statusFilter, specialFilter]);

  useEffect(() => {
    const t = setTimeout(loadGuests, 180);
    return () => clearTimeout(t);
  }, [loadGuests]);

  const handleAddGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGuest.firstName.trim()) return;
    try {
      await apiFetch(`/weddings/${DEMO_WEDDING_ID}/guests`, {
        method: 'POST',
        body: JSON.stringify(newGuest),
      });
      setShowAdd(false);
      setNewGuest({ firstName: '', lastName: '', householdName: '', side: 'friend', ageGroup: 'adult', dietary: 'vegetarian', needsWheelchair: false, prefersWarm: false, rsvpStatus: 'confirmed' });
      setToast({ message: `Added ${newGuest.firstName} to guest list.`, tone: 'emerald' });
      loadGuests();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Failed to add guest.', tone: 'rose' });
    }
  };

  const handleCsvImport = async () => {
    const lines = csvText.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) {
      setToast({ message: 'Provide header row and at least one guest row.', tone: 'rose' });
      return;
    }
    const headers = lines[0].split(',').map((h) => h.trim());
    const rows = lines.slice(1).map((line) => {
      const vals = line.split(',').map((v) => v.trim());
      const obj: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        obj[h] = h === 'needsWheelchair' || h === 'prefersWarm' ? vals[i]?.toLowerCase() === 'true' : vals[i] || '';
      });
      return obj;
    });
    try {
      const res = await apiFetch<{ imported: number }>(`/weddings/${DEMO_WEDDING_ID}/guests/import-csv`, {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setShowCsv(false);
      setToast({ message: `Imported ${res.imported} guest(s) from CSV.`, tone: 'emerald' });
      loadGuests();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'CSV import failed.', tone: 'rose' });
    }
  };

  const handleDelete = async (id: string, name: string) => {
    try {
      await apiFetch(`/weddings/${DEMO_WEDDING_ID}/guests/${id}`, { method: 'DELETE' });
      setToast({ message: `Removed ${name}.`, tone: 'emerald' });
      loadGuests();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Delete failed.', tone: 'rose' });
    }
  };

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(guests.length / pageSize));
  const slice = guests.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Guest Directory</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Guests & Households</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">{guests.length} matching guest records</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowCsv(true)}>
            <UploadSimple size={15} />
            Import CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadCsvReport(DEMO_WEDDING_ID, 'guests', 'shaadiflow-guests.csv')}
          >
            <DownloadSimple size={15} />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => setShowAdd(true)}>
            <Plus size={15} />
            Add Guest
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7A7269]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, household, or assigned table..."
            className="w-full rounded-lg border border-[#DDD3C3] bg-[#FAF7F2] pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:border-[#0E4D3A]"
          />
        </div>
        <select value={sideFilter} onChange={(e) => setSideFilter(e.target.value)} className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-1.5 text-sm">
          <option value="all">All sides</option>
          <option value="bride">Bride's family</option>
          <option value="groom">Groom's family</option>
          <option value="friend">Friends</option>
          <option value="colleague">Colleagues</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-1.5 text-sm">
          <option value="all">All RSVPs</option>
          <option value="confirmed">Confirmed</option>
          <option value="late_confirmed">Late RSVP</option>
          <option value="pending">Pending</option>
          <option value="declined">Declined</option>
        </select>
        <select value={specialFilter} onChange={(e) => setSpecialFilter(e.target.value)} className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-1.5 text-sm">
          <option value="all">All needs</option>
          <option value="wheelchair">Wheelchair required</option>
          <option value="senior">Elders (65+)</option>
          <option value="warm">Warm zone requested</option>
          <option value="allergy">Has allergy flag</option>
          <option value="unassigned">Confirmed & unassigned</option>
        </select>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-2">
            {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : slice.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<MagnifyingGlass size={24} />}
              title="No matching guests"
              description="Try clearing your search or adjusting RSVP and accessibility filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F2ECE1] border-b border-[#E5DDD0] text-xs uppercase tracking-wider text-[#4F4942]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Guest & Household</th>
                  <th className="px-4 py-3 font-semibold">Group</th>
                  <th className="px-4 py-3 font-semibold">RSVP</th>
                  <th className="px-4 py-3 font-semibold">Dietary</th>
                  <th className="px-4 py-3 font-semibold">Needs</th>
                  <th className="px-4 py-3 font-semibold">Table</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC]">
                {slice.map((g) => (
                  <tr key={g.id} className="hover:bg-[#FCF9F4]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#1C1917]">{g.fullName}</p>
                      <p className="caption-5 text-[#7A7269]">{g.householdName} · {g.ageGroup === 'senior' ? `${g.age}y Senior` : g.ageGroup}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#4F4942]">{labelizeSide(g.side)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={g.rsvpStatus === 'confirmed' ? 'emerald' : g.rsvpStatus === 'late_confirmed' ? 'gold' : g.rsvpStatus === 'declined' ? 'rose' : 'neutral'}>
                        {g.rsvpStatus.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#4F4942]">
                      {labelizeDietary(g.dietary)}
                      {g.allergies && <span className="block text-[#9E4750] font-medium">Allergy: {g.allergies}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        {g.needsWheelchair && <span className="inline-flex items-center gap-0.5 rounded bg-[#E7F2F3] px-1.5 py-0.5 text-[11px] font-medium text-[#1A5D66]"><Wheelchair size={12} />WC</span>}
                        {g.prefersWarm && <span className="inline-flex items-center gap-0.5 rounded bg-[#F6EFE0] px-1.5 py-0.5 text-[11px] font-medium text-[#8A6724]"><Flame size={12} />Warm</span>}
                        {!g.needsWheelchair && !g.prefersWarm && <span className="text-xs text-[#9A9186]">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#1C1917]">
                      {g.assignedTable ? (
                        <span className="inline-flex items-center gap-1">
                          {g.assignedTable.isLocked && <Lock size={12} className="text-[#B0893E]" weight="fill" />}
                          {g.assignedTable.tableName}
                        </span>
                      ) : (
                        <span className="text-[#9A9186]">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleDelete(g.id, g.fullName)}
                        className="p-1.5 rounded-lg text-[#7A7269] hover:text-[#9E4750] hover:bg-[#F8ECEE] cursor-pointer"
                        title="Remove guest"
                        aria-label={`Remove ${g.fullName}`}
                      >
                        <Trash size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-[#EFE8DC] flex items-center justify-between text-xs text-[#4F4942]">
          <span>
            Page {page} of {totalPages} ({guests.length} guests)
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </Card>

      {/* Add Guest Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4">
          <Card className="w-full max-w-md p-6">
            <h2 className="heading-6 text-[#1C1917] mb-4">Add new guest</h2>
            <form onSubmit={handleAddGuest} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="First name" value={newGuest.firstName} onChange={(e) => setNewGuest({ ...newGuest, firstName: e.target.value })} className="rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm" />
                <input placeholder="Last name" value={newGuest.lastName} onChange={(e) => setNewGuest({ ...newGuest, lastName: e.target.value })} className="rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm" />
              </div>
              <input placeholder="Household name (optional)" value={newGuest.householdName} onChange={(e) => setNewGuest({ ...newGuest, householdName: e.target.value })} className="w-full rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <select value={newGuest.side} onChange={(e) => setNewGuest({ ...newGuest, side: e.target.value })} className="rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm bg-white">
                  <option value="bride">Bride's family</option>
                  <option value="groom">Groom's family</option>
                  <option value="friend">Friends</option>
                  <option value="colleague">Colleagues</option>
                </select>
                <select value={newGuest.ageGroup} onChange={(e) => setNewGuest({ ...newGuest, ageGroup: e.target.value })} className="rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm bg-white">
                  <option value="adult">Adult</option>
                  <option value="senior">Senior (65+)</option>
                  <option value="child">Child</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={newGuest.dietary} onChange={(e) => setNewGuest({ ...newGuest, dietary: e.target.value })} className="rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm bg-white">
                  <option value="vegetarian">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="vegan">Vegan</option>
                  <option value="non_veg">Non-veg</option>
                  <option value="kids">Kids</option>
                </select>
                <select value={newGuest.rsvpStatus} onChange={(e) => setNewGuest({ ...newGuest, rsvpStatus: e.target.value })} className="rounded-lg border border-[#DDD3C3] px-3 py-2 text-sm bg-white">
                  <option value="confirmed">Confirmed</option>
                  <option value="pending">Pending</option>
                  <option value="late_confirmed">Late RSVP</option>
                </select>
              </div>
              <div className="flex gap-4 pt-1 text-sm">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={newGuest.needsWheelchair} onChange={(e) => setNewGuest({ ...newGuest, needsWheelchair: e.target.checked })} className="accent-[#0E4D3A]" />
                  Wheelchair space
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={newGuest.prefersWarm} onChange={(e) => setNewGuest({ ...newGuest, prefersWarm: e.target.checked })} className="accent-[#0E4D3A]" />
                  Warm zone
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>Cancel</Button>
                <Button type="submit">Save Guest</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* CSV Import Modal */}
      {showCsv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4">
          <Card className="w-full max-w-lg p-6 space-y-4">
            <h2 className="heading-6 text-[#1C1917]">Bulk import guests via CSV</h2>
            <p className="caption-5 text-[#7A7269]">
              Columns: <code className="font-mono">firstName,lastName,householdName,side,ageGroup,dietary,needsWheelchair</code>
            </p>
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-lg border border-[#DDD3C3] bg-[#FAF7F2] p-3 font-mono text-xs"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowCsv(false)}>Cancel</Button>
              <Button onClick={handleCsvImport}>Import Rows</Button>
            </div>
          </Card>
        </div>
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
