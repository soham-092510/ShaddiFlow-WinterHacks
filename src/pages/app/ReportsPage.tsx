import React, { useState } from 'react';
import { jsPDF } from 'jspdf';
import { FileCsv, FilePdf, Printer } from '@phosphor-icons/react';
import { apiFetch, downloadCsvReport } from '@/lib/api';
import { DEMO_LUNCH_EVENT_ID, DEMO_WEDDING_ID } from '@/lib/utils';
import { Button, Card, Toast } from '@/components/ui/primitives';

const REPORTS = [
  { type: 'guests', title: 'Full Guest-to-Table Lookup', desc: 'Every guest with household, RSVP status, assigned table, lunch slot, and dietary notes.' },
  { type: 'accessibility', title: 'Accessibility & Warm-Zone Checklist', desc: 'All wheelchair users, elderly guests (65+), and warmth preferences for ushers.' },
  { type: 'dietary', title: 'Dietary & Catering Summary', desc: 'Confirmed meal counts, allergies, and slot-level plate breakdown.' },
  { type: 'invitations', title: 'Invitation Status Report', desc: 'Delivery, open, submission, and expiry state for every household link.' },
  { type: 'unassigned', title: 'Unassigned Guest Report', desc: 'Confirmed guests still needing seat placement or capacity review.' },
];

export function ReportsPage() {
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const exportSeatingPdf = async () => {
    setGeneratingPdf(true);
    try {
      const data = await apiFetch<{
        elements: Array<{ id: string; kind: string; name: string; capacity: number; isWarmZone: boolean; isWheelchairAccessible: boolean }>;
        guests: Array<{ id: string; fullName: string; dietary: string; needsWheelchair: boolean }>;
        seatAssignments: Array<{ guestId: string; tableId: string }>;
        versions: Array<{ label: string; summary: { assignedSeats: number; totalConfirmed: number; hardViolationsCount: number; satisfactionPct: number } }>;
      }>(`/weddings/${DEMO_WEDDING_ID}/seating/${DEMO_LUNCH_EVENT_ID}`);

      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      doc.setFontSize(18);
      doc.setTextColor(14, 77, 58);
      doc.text('ShaadiFlow — Wedding Seating Plan Report', 40, 48);

      const ver = data.versions[0];
      doc.setFontSize(10);
      doc.setTextColor(79, 73, 66);
      doc.text('The Sharma & Kapoor Winter Wedding · Royal Winter Lunch (20 Dec 2026)', 40, 66);
      if (ver) {
        doc.text(
          `Plan: ${ver.label} | Seated: ${ver.summary.assignedSeats}/${ver.summary.totalConfirmed} | Hard Violations: ${ver.summary.hardViolationsCount} | Satisfaction: ${ver.summary.satisfactionPct}%`,
          40,
          82
        );
      }

      const guestMap = new Map(data.guests.map((g) => [g.id, g]));
      const tables = data.elements.filter((e) => e.kind === 'table');
      let y = 112;

      for (const t of tables) {
        const assigned = data.seatAssignments
          .filter((a) => a.tableId === t.id)
          .map((a) => guestMap.get(a.guestId))
          .filter(Boolean);
        if (y > 750) {
          doc.addPage();
          y = 48;
        }
        doc.setFontSize(11);
        doc.setTextColor(28, 25, 23);
        doc.text(
          `${t.name} (${assigned.length}/${t.capacity})${t.isWarmZone ? ' [Warm]' : ''}${t.isWheelchairAccessible ? ' [WC]' : ''}`,
          40,
          y
        );
        y += 14;
        doc.setFontSize(9);
        doc.setTextColor(90, 84, 78);
        const names = assigned
          .map((g) => `${g!.fullName}${g!.needsWheelchair ? ' (WC)' : ''}`)
          .join(', ');
        const wrapped = doc.splitTextToSize(names || 'Open buffer table', 515);
        doc.text(wrapped, 48, y);
        y += wrapped.length * 11 + 10;
      }

      doc.save(`shaadiflow-seating-plan-${new Date().toISOString().slice(0, 10)}.pdf`);
      setToast('Generated print-ready seating plan PDF.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">Coordinator Hand-Off</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Reports & Exports</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">Download CSV and print-ready PDF sheets generated straight from live wedding data.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer size={15} /> Print View
          </Button>
          <Button size="sm" onClick={exportSeatingPdf} disabled={generatingPdf}>
            <FilePdf size={15} /> {generatingPdf ? 'Building PDF...' : 'Download Seating PDF'}
          </Button>
        </div>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {REPORTS.map((r) => (
          <Card key={r.type} className="p-5 flex flex-col justify-between gap-4">
            <div>
              <h2 className="title-3 font-semibold text-[#1C1917]">{r.title}</h2>
              <p className="body-6 text-[#7A7269] mt-1">{r.desc}</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="w-fit"
              onClick={async () => {
                await downloadCsvReport(DEMO_WEDDING_ID, r.type, `shaadiflow-${r.type}.csv`);
                setToast(`Downloaded ${r.title} CSV.`);
              }}
            >
              <FileCsv size={16} /> Download CSV
            </Button>
          </Card>
        ))}
      </div>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
