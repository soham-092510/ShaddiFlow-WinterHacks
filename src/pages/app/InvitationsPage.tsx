import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Copy,
  QrCode,
  ArrowsClockwise,
  Prohibit,
  ArrowSquareOut,
  PaperPlaneTilt,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID, formatShortDate } from '@/lib/utils';
import { Badge, Button, Card, Skeleton, Toast } from '@/components/ui/primitives';
import { MotionModal } from '@/components/motion/MotionPrimitives';

interface InvitationRow {
  id: string;
  householdId: string;
  householdName: string;
  side: string;
  city: string;
  primaryContactName: string;
  primaryContactEmail: string;
  memberCount: number;
  confirmedCount: number;
  isLateRsvp: boolean;
  status: string;
  tokenHint: string;
  demoPlainToken: string | null;
  expiresAt: string;
  openedAt: string | null;
  submittedAt: string | null;
  deliveryStatus: string;
}

export function InvitationsPage() {
  const [invites, setInvites] = useState<InvitationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [qrModal, setQrModal] = useState<{ name: string; url: string; dataUrl: string } | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'emerald' | 'gold' | 'rose' } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ invitations: InvitationRow[] }>(`/weddings/${DEMO_WEDDING_ID}/invitations`);
      setInvites(res.invitations);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const getInviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

  const copyLink = async (token: string, name: string) => {
    try {
      await navigator.clipboard.writeText(getInviteUrl(token));
      setToast({ message: `Copied secure invite link for ${name}.`, tone: 'emerald' });
    } catch {
      setToast({ message: 'Clipboard unavailable; copy manually from preview.', tone: 'gold' });
    }
  };

  const openQr = async (inv: InvitationRow) => {
    if (!inv.demoPlainToken) return;
    const url = getInviteUrl(inv.demoPlainToken);
    const dataUrl = await QRCode.toDataURL(url, { width: 260, margin: 2, color: { dark: '#0E4D3A', light: '#FAF7F2' } });
    setQrModal({ name: inv.householdName, url, dataUrl });
  };

  const regenerate = async (id: string, name: string) => {
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/invitations/${id}/regenerate`, { method: 'POST' });
    setToast({ message: `Regenerated secure token for ${name}. Previous link invalidated.`, tone: 'gold' });
    load();
  };

  const revoke = async (id: string, name: string) => {
    await apiFetch(`/weddings/${DEMO_WEDDING_ID}/invitations/${id}/revoke`, { method: 'POST' });
    setToast({ message: `Revoked invitation for ${name}.`, tone: 'rose' });
    load();
  };

  const dispatch = async (id: string) => {
    const res = await apiFetch<{ providerNote: string }>(`/weddings/${DEMO_WEDDING_ID}/invitations/${id}/dispatch`, {
      method: 'POST',
      body: JSON.stringify({ channel: 'email' }),
    });
    setToast({ message: res.providerNote, tone: 'gold' });
    load();
  };

  const filtered = filter === 'all' ? invites : invites.filter((i) => i.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Differentiator Module</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Smart Digital Invitations</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">
            Every household gets a cryptographically random, SHA-256 hashed RSVP link. Local SES adapter is active — share links or QR codes directly.
          </p>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-1.5 text-sm">
          <option value="all">All statuses ({invites.length})</option>
          <option value="created">Unopened</option>
          <option value="opened">Opened</option>
          <option value="submitted">Submitted</option>
          <option value="revoked">Revoked</option>
        </select>
      </div>

      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-44" />)}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.slice(0, 30).map((inv) => (
            <Card key={inv.id} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#1C1917]">
                      {inv.householdName}
                    </h2>
                    <p className="caption-5 text-[#7A7269]">{inv.memberCount} guests · {inv.city}</p>
                  </div>
                  <Badge tone={inv.status === 'submitted' ? 'emerald' : inv.status === 'revoked' ? 'rose' : inv.status === 'opened' ? 'gold' : 'neutral'}>
                    {inv.status}
                  </Badge>
                </div>

                <div className="mt-3 rounded-lg border border-[#EFE8DC] bg-[#FCF9F4] px-3 py-2 text-xs font-mono text-[#4F4942] flex items-center justify-between">
                  <span className="truncate">/invite/{inv.tokenHint}</span>
                  <span className="text-[10px] text-[#7A7269] ml-2">Exp {formatShortDate(inv.expiresAt)}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {inv.demoPlainToken && inv.status !== 'revoked' && (
                  <>
                    <Button variant="primary" size="sm" onClick={() => copyLink(inv.demoPlainToken!, inv.householdName)}>
                      <Copy size={14} /> Copy
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => openQr(inv)} title="Show QR Code">
                      <QrCode size={14} /> QR
                    </Button>
                    <a href={`/invite/${inv.demoPlainToken}`} target="_blank" rel="noreferrer">
                      <Button variant="secondary" size="sm" title="Preview Guest RSVP Experience">
                        <ArrowSquareOut size={14} /> Open
                      </Button>
                    </a>
                    <Button variant="ghost" size="sm" onClick={() => dispatch(inv.id)} title="Dispatch via SES adapter">
                      <PaperPlaneTilt size={14} />
                    </Button>
                  </>
                )}
                <Button variant="ghost" size="sm" onClick={() => regenerate(inv.id, inv.householdName)} title="Regenerate secure token">
                  <ArrowsClockwise size={14} />
                </Button>
                {inv.status !== 'revoked' && (
                  <Button variant="ghost" size="sm" onClick={() => revoke(inv.id, inv.householdName)} title="Revoke link">
                    <Prohibit size={14} className="text-[#9E4750]" />
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <MotionModal open={Boolean(qrModal)} onClose={() => setQrModal(null)} className="max-w-sm p-6 text-center relative">
        {qrModal && (
          <>
            <button onClick={() => setQrModal(null)} className="absolute top-4 right-4 p-1 rounded-lg hover:bg-[#F2ECE1] cursor-pointer" aria-label="Close">
              <X size={18} />
            </button>
            <p className="caption-3 text-[#B0893E]">Personal Invitation QR</p>
            <h3 className="heading-6 text-[#1C1917] mt-1">{qrModal.name}</h3>
            <img src={qrModal.dataUrl} alt={`QR code for ${qrModal.name}`} className="mx-auto my-4 rounded-xl border border-[#E5DDD0]" />
            <p className="text-[11px] font-mono break-all text-[#7A7269] bg-[#FAF7F2] rounded-lg p-2">{qrModal.url}</p>
          </>
        )}
      </MotionModal>

      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
