import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  FloppyDisk,
  ArrowCounterClockwise,
  ArrowClockwise,
  Trash,
  Lock,
  LockOpen,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ListBullets,
  Blueprint,
  Wheelchair,
  Flame,
  Wind,
} from '@phosphor-icons/react';
import type { VenueElement } from '@shared/types';
import { apiFetch } from '@/lib/api';
import { DEMO_WEDDING_ID } from '@/lib/utils';
import { Badge, Button, Card, Skeleton, Toast } from '@/components/ui/primitives';
import { SF_EASE } from '@/components/motion/MotionPrimitives';

export function VenueDesignerPage() {
  const [elements, setElements] = useState<VenueElement[]>([]);
  const [history, setHistory] = useState<VenueElement[][]>([]);
  const [future, setFuture] = useState<VenueElement[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'list'>('canvas');
  const [zoom, setZoom] = useState(0.78);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    apiFetch<{ elements: VenueElement[] }>(`/weddings/${DEMO_WEDDING_ID}/venue`)
      .then((res) => setElements(res.elements))
      .finally(() => setLoading(false));
  }, []);

  const pushHistory = (prev: VenueElement[]) => {
    setHistory((h) => [...h.slice(-20), prev]);
    setFuture([]);
  };

  const undo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setFuture((f) => [elements, ...f]);
    setHistory((h) => h.slice(0, -1));
    setElements(last);
  };

  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setHistory((h) => [...h, elements]);
    setFuture((f) => f.slice(1));
    setElements(next);
  };

  const selected = elements.find((e) => e.id === selectedId) || null;
  const tables = elements.filter((e) => e.kind === 'table');
  const totalSeats = tables.reduce((s, t) => s + t.capacity, 0);

  // Simple collision detection between tables
  const overlappingIds = new Set<string>();
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const a = tables[i];
      const b = tables[j];
      const overlap =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      if (overlap) {
        overlappingIds.add(a.id);
        overlappingIds.add(b.id);
      }
    }
  }

  const addTable = (shape: 'round' | 'rectangular' | 'banquet') => {
    pushHistory(elements);
    const id = `tbl_custom_${Date.now().toString(36)}`;
    const count = tables.length + 1;
    const newEl: VenueElement = {
      id,
      weddingId: DEMO_WEDDING_ID,
      eventId: null,
      kind: 'table',
      name: `T-${count} New`,
      shape,
      x: 620,
      y: 410,
      width: shape === 'round' ? 82 : shape === 'banquet' ? 180 : 112,
      height: shape === 'round' ? 82 : 60,
      rotation: 0,
      capacity: shape === 'banquet' ? 12 : 10,
      zoneType: 'general',
      isWheelchairAccessible: true,
      isWarmZone: false,
      isDraughtZone: false,
      isQuietZone: false,
      hasAccessiblePath: true,
      isLocked: false,
    };
    setElements((prev) => [...prev, newEl]);
    setSelectedId(id);
  };

  const updateSelected = (patch: Partial<VenueElement>) => {
    if (!selectedId) return;
    pushHistory(elements);
    setElements((prev) => prev.map((e) => (e.id === selectedId ? { ...e, ...patch } : e)));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    pushHistory(elements);
    setElements((prev) => prev.filter((e) => e.id !== selectedId));
    setSelectedId(null);
  };

  const saveLayout = async () => {
    setSaving(true);
    try {
      await apiFetch(`/weddings/${DEMO_WEDDING_ID}/venue`, {
        method: 'PUT',
        body: JSON.stringify({ elements }),
      });
      setToast(`Saved floor plan (${tables.length} tables, ${totalSeats} seats).`);
    } finally {
      setSaving(false);
    }
  };

  const onPointerDown = (e: React.PointerEvent, el: VenueElement) => {
    e.stopPropagation();
    setSelectedId(el.id);
    if (el.isLocked) return;
    pushHistory(elements);
    dragRef.current = {
      id: el.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.x,
      origY: el.y,
    };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.startX) / zoom;
    const dy = (e.clientY - dragRef.current.startY) / zoom;
    const targetId = dragRef.current.id;
    const nx = Math.max(10, Math.min(1300, Math.round(dragRef.current.origX + dx)));
    const ny = Math.max(10, Math.min(860, Math.round(dragRef.current.origY + dy)));
    setElements((prev) => prev.map((el) => (el.id === targetId ? { ...el, x: nx, y: ny } : el)));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  if (loading) return <Skeleton className="h-[600px] w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-3">
        <div>
          <p className="caption-3 text-[#B0893E]">Interactive Floor Plan</p>
          <h1 className="heading-4 text-[#1C1917] mt-1">Venue Designer</h1>
          <p className="body-6 text-[#7A7269]">
            Drag tables smoothly · {tables.length} tables · <span className="font-mono">{totalSeats}</span> seats
            {overlappingIds.size > 0 && <span className="ml-2 text-[#9E4750] font-semibold">· {overlappingIds.size} overlapping</span>}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => addTable('round')}><Plus size={14} /> Round</Button>
          <Button variant="outline" size="sm" onClick={() => addTable('rectangular')}><Plus size={14} /> Rect</Button>
          <Button variant="outline" size="sm" onClick={() => addTable('banquet')}><Plus size={14} /> Banquet</Button>
          <Button variant="ghost" size="sm" onClick={undo} disabled={history.length === 0} title="Undo"><ArrowCounterClockwise size={16} /></Button>
          <Button variant="ghost" size="sm" onClick={redo} disabled={future.length === 0} title="Redo"><ArrowClockwise size={16} /></Button>
          <Button variant="ghost" size="sm" onClick={() => setViewMode(viewMode === 'canvas' ? 'list' : 'canvas')}>
            {viewMode === 'canvas' ? <><ListBullets size={16} /> List</> : <><Blueprint size={16} /> Canvas</>}
          </Button>
          <Button size="sm" onClick={saveLayout} disabled={saving}>
            <FloppyDisk size={15} /> {saving ? 'Saving...' : 'Save Layout'}
          </Button>
        </div>
      </div>

      <div className="grid xl:grid-cols-[1fr_300px] gap-4">
        {viewMode === 'canvas' ? (
          <Card className="p-3 overflow-hidden relative">
            <div className="flex items-center justify-between px-2 pb-2 text-xs text-[#7A7269]">
              <div className="flex flex-wrap gap-3">
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#F6EFE0] border border-[#D4AF6A]" /> Warm Hearth</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#F8ECEE] border border-[#D99DA3]" /> Draught Zone</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#E7F2F3] border border-[#78B4BA]" /> Wheelchair Path</span>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => setZoom((z) => Math.max(0.45, +(z - 0.1).toFixed(2)))} className="p-1 rounded hover:bg-[#F2ECE1] cursor-pointer" aria-label="Zoom out"><MagnifyingGlassMinus size={16} /></button>
                <span className="font-mono w-10 text-center">{Math.round(zoom * 100)}%</span>
                <button onClick={() => setZoom((z) => Math.min(1.25, +(z + 0.1).toFixed(2)))} className="p-1 rounded hover:bg-[#F2ECE1] cursor-pointer" aria-label="Zoom in"><MagnifyingGlassPlus size={16} /></button>
              </div>
            </div>

            <div className="overflow-auto rounded-xl border border-[#E5DDD0] venue-grid max-h-[650px]">
              <svg
                ref={svgRef}
                width={1400 * zoom}
                height={940 * zoom}
                viewBox="0 0 1400 940"
                className="select-none touch-none"
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={onPointerUp}
                onClick={() => setSelectedId(null)}
              >
                {/* Zones & Landmarks */}
                {elements
                  .filter((e) => e.kind !== 'table')
                  .map((z) => {
                    const fill =
                      z.zoneType === 'warm'
                        ? 'rgba(212, 175, 106, 0.14)'
                        : z.zoneType === 'draught' || z.zoneType === 'window' || z.zoneType === 'door'
                          ? 'rgba(184, 100, 108, 0.14)'
                          : z.zoneType === 'accessible'
                            ? 'rgba(26, 93, 102, 0.14)'
                            : z.zoneType === 'stage'
                              ? 'rgba(14, 77, 58, 0.14)'
                              : z.zoneType === 'dance_floor'
                                ? 'rgba(242, 236, 225, 0.9)'
                                : 'rgba(229, 221, 208, 0.45)';
                    const stroke =
                      z.zoneType === 'warm'
                        ? '#D4AF6A'
                        : z.zoneType === 'draught' || z.zoneType === 'door'
                          ? '#C2737A'
                          : z.zoneType === 'accessible'
                            ? '#569BA3'
                            : z.zoneType === 'stage'
                              ? '#0E4D3A'
                              : '#C5BBAE';
                    return (
                      <g key={z.id}>
                        <rect
                          x={z.x}
                          y={z.y}
                          width={z.width}
                          height={z.height}
                          rx={10}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={1.5}
                          strokeDasharray={z.kind === 'zone' ? '6 4' : undefined}
                        />
                        {z.height > z.width * 2 ? (
                          <text
                            x={z.x + z.width / 2}
                            y={z.y + z.height / 2}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            transform={`rotate(-90 ${z.x + z.width / 2} ${z.y + z.height / 2})`}
                            fill="#1A5D66"
                            fontSize={11}
                            fontWeight={600}
                            letterSpacing="0.06em"
                          >
                            {z.name}
                          </text>
                        ) : (
                          <text
                            x={z.x + z.width / 2}
                            y={z.kind === 'zone' ? z.y + 16 : z.y + z.height / 2 + 4}
                            textAnchor="middle"
                            fill="#4F4942"
                            fontSize={z.kind === 'zone' ? 11 : 12}
                            fontWeight={600}
                          >
                            {z.name}
                          </text>
                        )}
                      </g>
                    );
                  })}

                {/* Draggable Tables */}
                {tables.map((t) => {
                  const isSel = t.id === selectedId;
                  const isOverlap = overlappingIds.has(t.id);
                  const fill = isOverlap
                    ? '#FDF2F3'
                    : t.isDraughtZone
                      ? '#FFF8F8'
                      : t.isWarmZone
                        ? '#FFFCF4'
                        : '#FFFFFF';
                  const stroke = isSel ? '#0E4D3A' : isOverlap ? '#B8646C' : t.isWarmZone ? '#B0893E' : '#BFB3A0';
                  return (
                    <g
                      key={t.id}
                      transform={`translate(${t.x}, ${t.y}) rotate(${t.rotation} ${t.width / 2} ${t.height / 2})`}
                      onPointerDown={(e) => onPointerDown(e, t)}
                      onClick={(e) => e.stopPropagation()}
                      style={{ cursor: t.isLocked ? 'not-allowed' : 'grab' }}
                    >
                      {t.shape === 'round' ? (
                        <ellipse
                          cx={t.width / 2}
                          cy={t.height / 2}
                          rx={t.width / 2}
                          ry={t.height / 2}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={isSel ? 3 : 2}
                        />
                      ) : (
                        <rect
                          width={t.width}
                          height={t.height}
                          rx={t.shape === 'head' ? 12 : 10}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={isSel ? 3 : 2}
                        />
                      )}
                      <text x={t.width / 2} y={t.height / 2 - 3} textAnchor="middle" fontSize={11} fontWeight={700} fill="#1C1917">
                        {t.name}
                      </text>
                      <text x={t.width / 2} y={t.height / 2 + 12} textAnchor="middle" fontSize={10} fill="#7A7269">
                        {t.capacity} seats{t.isWheelchairAccessible ? ' · WC' : ''}{t.isLocked ? ' · Lock' : ''}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </Card>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F2ECE1] border-b border-[#E5DDD0] text-xs uppercase text-[#4F4942]">
                <tr>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3">Shape</th>
                  <th className="px-4 py-3">Seats</th>
                  <th className="px-4 py-3">Attributes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC]">
                {tables.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    className={`cursor-pointer hover:bg-[#FCF9F4] ${t.id === selectedId ? 'bg-[#E8F1ED]' : ''}`}
                  >
                    <td className="px-4 py-2.5 font-medium">{t.name}</td>
                    <td className="px-4 py-2.5 capitalize text-xs text-[#7A7269]">{t.shape}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{t.capacity}</td>
                    <td className="px-4 py-2.5 flex gap-1">
                      {t.isWarmZone && <Badge tone="gold">Warm</Badge>}
                      {t.isWheelchairAccessible && <Badge tone="teal">WC</Badge>}
                      {t.isDraughtZone && <Badge tone="rose">Draught</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        {/* Properties Inspector */}
        <Card className="p-5 h-fit space-y-4">
          <h2 className="title-3 font-semibold text-[#1C1917]">Element Inspector</h2>
          <AnimatePresence mode="wait">
          {!selected ? (
            <motion.p key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="text-sm text-[#7A7269]">
              Select any table on the canvas to adjust capacity, rotation, accessibility, or environmental zone flags.
            </motion.p>
          ) : (
            <motion.div key={selected.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2, ease: SF_EASE }} className="space-y-3 text-sm">
              <div>
                <label className="block caption-5 text-[#7A7269] mb-1">Table name</label>
                <input
                  value={selected.name}
                  onChange={(e) => updateSelected({ name: e.target.value })}
                  className="w-full rounded-lg border border-[#DDD3C3] px-3 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block caption-5 text-[#7A7269] mb-1">Seats</label>
                  <input
                    type="number"
                    min={2}
                    max={24}
                    value={selected.capacity}
                    onChange={(e) => updateSelected({ capacity: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#DDD3C3] px-3 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block caption-5 text-[#7A7269] mb-1">Rotate (°)</label>
                  <input
                    type="number"
                    step={15}
                    value={selected.rotation}
                    onChange={(e) => updateSelected({ rotation: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#DDD3C3] px-3 py-1.5 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-[#EFE8DC]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={selected.isWheelchairAccessible} onChange={(e) => updateSelected({ isWheelchairAccessible: e.target.checked })} className="accent-[#0E4D3A]" />
                  <Wheelchair size={15} className="text-[#1A5D66]" /> Wheelchair accessible
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={selected.isWarmZone} onChange={(e) => updateSelected({ isWarmZone: e.target.checked })} className="accent-[#0E4D3A]" />
                  <Flame size={15} className="text-[#B0893E]" /> Warm hearth zone
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={selected.isDraughtZone} onChange={(e) => updateSelected({ isDraughtZone: e.target.checked })} className="accent-[#B8646C]" />
                  <Wind size={15} className="text-[#9E4750]" /> Draught-prone zone
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={selected.isQuietZone} onChange={(e) => updateSelected({ isQuietZone: e.target.checked })} className="accent-[#0E4D3A]" />
                  Quiet zone
                </label>
              </div>

              <div className="flex gap-2 pt-3 border-t border-[#EFE8DC]">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => updateSelected({ isLocked: !selected.isLocked })}>
                  {selected.isLocked ? <><LockOpen size={14} /> Unlock</> : <><Lock size={14} /> Lock</>}
                </Button>
                <Button variant="danger" size="sm" onClick={deleteSelected} title="Delete table">
                  <Trash size={14} />
                </Button>
              </div>
            </motion.div>
          )}
          </AnimatePresence>
        </Card>
      </div>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
