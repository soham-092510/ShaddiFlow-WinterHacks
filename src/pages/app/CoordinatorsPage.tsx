import React from 'react';
import { Link } from 'react-router-dom';
import { IdentificationBadge, ShieldCheck, ArrowSquareOut } from '@phosphor-icons/react';
import { Badge, Button, Card } from '@/components/ui/primitives';

export function CoordinatorsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-3 text-[#B0893E]">On-Site Operations</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Coordinators & Role Permissions</h1>
          <p className="body-6 text-[#7A7269] mt-0.5">Grant welcome-desk staff live check-in access without exposing private organizer settings.</p>
        </div>
        <Link to="/coordinator">
          <Button size="sm">
            Launch Live Check-in Console
            <ArrowSquareOut size={15} />
          </Button>
        </Link>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ShieldCheck size={24} className="text-[#0E4D3A]" weight="duotone" />
              <div>
                <h2 className="title-3 font-semibold text-[#1C1917]">Ananya Sharma</h2>
                <p className="caption-5 text-[#7A7269]">organizer@shaadiflow.example</p>
              </div>
            </div>
            <Badge tone="emerald">Organizer</Badge>
          </div>
          <p className="body-6 text-[#4F4942]">
            Full access: invite generation, revocation, floor-plan layout editing, deterministic optimization runs, late-RSVP plan approval, and AWS settings.
          </p>
        </Card>

        <Card className="p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <IdentificationBadge size={24} className="text-[#B0893E]" weight="duotone" />
              <div>
                <h2 className="title-3 font-semibold text-[#1C1917]">Rohan Kulkarni</h2>
                <p className="caption-5 text-[#7A7269]">coordinator@shaadiflow.example</p>
              </div>
            </div>
            <Badge tone="gold">Coordinator</Badge>
          </div>
          <p className="body-6 text-[#4F4942]">
            Scoped operational access: guest check-in transitions (`not_arrived` → `arrived` → `seated` → `checked_out`), table lookup, accessibility alerts, and meal counts. Settings and layout mutations are blocked server-side (`403`).
          </p>
          <p className="caption-5 text-[#7A7269]">
            Demo login: <code className="font-mono">coordinator@shaadiflow.example</code> / <code className="font-mono">CoordDemo!2026</code>
          </p>
        </Card>
      </div>
    </div>
  );
}
