import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle,
  CalendarBlank,
  MapPin,
  Wheelchair,
  Flame,
  SpeakerSimpleSlash,
  Plus,
  Sparkle,
  WarningCircle,
} from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Card, ShaadiLogo, Skeleton } from '@/components/ui/primitives';
import { SF_EASE, SF_SPRING } from '@/components/motion/MotionPrimitives';

interface InviteData {
  invitation: {
    id: string;
    status: string;
    allowPlusOne: boolean;
    customMessage: string;
    expiresAt: string;
    submittedAt: string | null;
  };
  wedding: {
    id: string;
    name: string;
    couple_names: string;
    date: string;
    venue_name: string;
    venue_city: string;
    dress_code: string;
  };
  household: {
    id: string;
    name: string;
    city: string;
  };
  members: Array<{
    id: string;
    firstName: string;
    lastName: string;
    fullName: string;
    relationship: string;
    ageGroup: string;
    rsvpStatus: 'pending' | 'confirmed' | 'declined' | 'late_confirmed';
    dietary: 'vegetarian' | 'jain' | 'vegan' | 'non_veg' | 'eggetarian' | 'kids';
    allergies: string;
    needsWheelchair: boolean;
    prefersWarm: boolean;
    prefersQuiet: boolean;
    avoidDraught: boolean;
    specialNotes: string;
    eventIds: string[];
  }>;
  events: Array<{
    id: string;
    name: string;
    description: string;
    date: string;
    start_time: string;
    end_time: string;
    venue_area: string;
    has_slots: number;
  }>;
  slots: Array<{
    id: string;
    eventId: string;
    label: string;
    startTime: string;
    endTime: string;
    capacity: number;
  }>;
  preferences: Array<{
    guestId: string;
    eventId: string;
    attending: boolean;
    firstChoiceSlotId: string | null;
    secondChoiceSlotId: string | null;
    thirdChoiceSlotId: string | null;
    flexibleTiming: boolean;
  }>;
}

export function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<InviteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Local editable form state
  const [membersState, setMembersState] = useState<InviteData['members']>([]);
  const [slotChoices, setSlotChoices] = useState<Record<string, { first: string; second: string; third: string; flex: boolean }>>({});
  const [addPlusOne, setAddPlusOne] = useState(false);
  const [plusOneName, setPlusOneName] = useState('');
  const [plusOneDietary, setPlusOneDietary] = useState<'vegetarian' | 'jain' | 'vegan' | 'non_veg' | 'eggetarian'>('vegetarian');

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    apiFetch<InviteData>(`/public/invitations/${token}`)
      .then((res) => {
        setData(res);
        setMembersState(res.members.map((m) => ({ ...m, rsvpStatus: m.rsvpStatus === 'pending' ? 'confirmed' : m.rsvpStatus })));
        const choices: Record<string, { first: string; second: string; third: string; flex: boolean }> = {};
        for (const ev of res.events.filter((e) => e.has_slots)) {
          const existing = res.preferences.find((p) => p.eventId === ev.id);
          const evSlots = res.slots.filter((s) => s.eventId === ev.id);
          choices[ev.id] = {
            first: existing?.firstChoiceSlotId || evSlots[0]?.id || '',
            second: existing?.secondChoiceSlotId || evSlots[1]?.id || '',
            third: existing?.thirdChoiceSlotId || evSlots[2]?.id || '',
            flex: existing?.flexibleTiming || false,
          };
        }
        setSlotChoices(choices);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to open invitation.'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !data) return;
    setSaving(true);
    setError('');
    try {
      const eventPreferences = membersState.flatMap((m) =>
        data.events
          .filter((ev) => ev.has_slots)
          .map((ev) => {
            const c = slotChoices[ev.id];
            return {
              guestId: m.id,
              eventId: ev.id,
              attending: m.rsvpStatus !== 'declined' && m.eventIds.includes(ev.id),
              firstChoiceSlotId: c?.first || null,
              secondChoiceSlotId: c?.second || null,
              thirdChoiceSlotId: c?.third || null,
              flexibleTiming: Boolean(c?.flex),
            };
          })
      );

      await apiFetch(`/public/invitations/${token}/rsvp`, {
        method: 'POST',
        body: JSON.stringify({
          members: membersState.map((m) => ({
            guestId: m.id,
            rsvpStatus: m.rsvpStatus === 'declined' ? 'declined' : 'confirmed',
            dietary: m.dietary,
            allergies: m.allergies,
            needsWheelchair: m.needsWheelchair,
            prefersWarm: m.prefersWarm,
            prefersQuiet: m.prefersQuiet,
            avoidDraught: m.avoidDraught,
            specialNotes: m.specialNotes,
            eventIds: m.eventIds,
          })),
          eventPreferences,
          plusOne:
            addPlusOne && plusOneName.trim()
              ? {
                  firstName: plusOneName.trim().split(' ')[0],
                  lastName: plusOneName.trim().split(' ').slice(1).join(' '),
                  dietary: plusOneDietary,
                  needsWheelchair: false,
                }
              : undefined,
        }),
      });
      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] px-4 py-12 max-w-2xl mx-auto space-y-4">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-8 text-center">
          <WarningCircle size={40} className="mx-auto text-[#B8646C] mb-3" />
          <h1 className="heading-6 text-[#1C1917]">Invitation unavailable</h1>
          <p className="body-6 text-[#7A7269] mt-2">{error}</p>
          <Link to="/" className="inline-block mt-6">
            <Button variant="outline">Return to ShaadiFlow</Button>
          </Link>
        </Card>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="min-h-screen bg-[#FAF7F2] pb-20">
      {/* Ornate Indian Winter Wedding Header */}
      <div className="bg-[#0E4D3A] text-[#FAF7F2] px-4 pt-6 pb-12 relative overflow-hidden">
        <div className="max-w-2xl mx-auto text-center relative z-10">
          <div className="flex items-center justify-between mb-6">
            <Link to="/" className="opacity-85 hover:opacity-100">
              <ShaadiLogo compact />
            </Link>
            <Badge tone="gold" className="bg-[#B0893E]/25 border-[#D4AF6A]/40 text-[#F5E6C4]">
              Private Household Invite
            </Badge>
          </div>
          <p className="caption-3 text-[#D4AF6A] tracking-[0.18em]">With the blessings of both families</p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight mt-3 text-[#FAF7F2]">
            {data.wedding.couple_names}
          </h1>
          <p className="mt-3 text-sm text-[#D6E6DF] max-w-md mx-auto leading-6">
            {data.invitation.customMessage}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-xs text-[#E8F1ED]">
            <span className="inline-flex items-center gap-1.5">
              <CalendarBlank size={15} className="text-[#D4AF6A]" />
              20 December 2026
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={15} className="text-[#D4AF6A]" />
              {data.wedding.venue_name}, {data.wedding.venue_city}
            </span>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 -mt-6 relative z-20">
        {submitted ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.4, ease: SF_EASE }}
          >
            <Card className="p-8 text-center">
              <motion.div
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ ...SF_SPRING, delay: 0.1 }}
                className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#E8F1ED] text-[#0E4D3A]"
              >
                <CheckCircle size={32} weight="fill" />
              </motion.div>
              <h2 className="heading-5 text-[#1C1917]">RSVP confirmed for {data.household.name}</h2>
              <p className="body-6 text-[#4F4942] mt-2 max-w-md mx-auto">
                Thank you for sharing your timing, meal, and comfort preferences. Our intelligent seating planner will keep your household together and honor your accessibility needs.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Button variant="outline" onClick={() => setSubmitted(false)}>
                  Edit preferences
                </Button>
                <Link to="/">
                  <Button>Back to ShaadiFlow</Button>
                </Link>
              </div>
            </Card>
          </motion.div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <Card className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="caption-3 text-[#B0893E]">Responding for</p>
                  <h2 className="heading-6 text-[#1C1917] mt-0.5">{data.household.name}</h2>
                  <p className="caption-5 text-[#7A7269] mt-0.5">
                    This link is strictly scoped to your household — nobody else can view or edit your response.
                  </p>
                </div>
                <Badge tone="emerald">{membersState.length} guests</Badge>
              </div>
              {error && (
                <div className="mt-4 rounded-lg border border-[#E5B8BC] bg-[#F8ECEE] px-3 py-2 text-sm text-[#9E4750]">
                  {error}
                </div>
              )}
            </Card>

            {/* Per-member RSVP, Dietary & Winter Accessibility */}
            <div className="space-y-4">
              {membersState.map((m, idx) => (
                <Card key={m.id} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-semibold text-[#1C1917]">{m.fullName}</h3>
                      <p className="caption-5 text-[#7A7269]">{m.relationship}</p>
                    </div>
                    <div className="relative flex rounded-lg border border-[#E5DDD0] bg-[#FAF7F2] p-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setMembersState((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, rsvpStatus: 'confirmed' } : x))
                          )
                        }
                        className={`relative px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                          m.rsvpStatus !== 'declined' ? 'text-white' : 'text-[#4F4942]'
                        }`}
                      >
                        {m.rsvpStatus !== 'declined' && (
                          <motion.span layoutId={`rsvp-pill-${m.id}`} transition={SF_SPRING} className="absolute inset-0 rounded-md bg-[#0E4D3A]" />
                        )}
                        <span className="relative z-10">Attending</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMembersState((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, rsvpStatus: 'declined' } : x))
                          )
                        }
                        className={`relative px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                          m.rsvpStatus === 'declined' ? 'text-white' : 'text-[#4F4942]'
                        }`}
                      >
                        {m.rsvpStatus === 'declined' && (
                          <motion.span layoutId={`rsvp-pill-${m.id}`} transition={SF_SPRING} className="absolute inset-0 rounded-md bg-[#B8646C]" />
                        )}
                        <span className="relative z-10">Decline</span>
                      </button>
                    </div>
                  </div>

                  <AnimatePresence initial={false}>
                  {m.rsvpStatus !== 'declined' && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.28, ease: SF_EASE }}
                      className="space-y-4 border-t border-[#EFE8DC] pt-4 overflow-hidden"
                    >
                      {/* Meal & Allergies */}
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#4F4942] mb-1">Meal preference</label>
                          <select
                            value={m.dietary}
                            onChange={(e) =>
                              setMembersState((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, dietary: e.target.value as typeof m.dietary } : x))
                              )
                            }
                            className="w-full rounded-lg border border-[#DDD3C3] bg-white px-3 py-2 text-sm"
                          >
                            <option value="vegetarian">Vegetarian</option>
                            <option value="jain">Jain (No onion/garlic)</option>
                            <option value="vegan">Vegan</option>
                            <option value="eggetarian">Eggetarian</option>
                            <option value="non_veg">Non-vegetarian</option>
                            <option value="kids">Kids meal</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#4F4942] mb-1">Allergies (flagged for catering)</label>
                          <input
                            type="text"
                            placeholder="e.g. Tree nuts, Gluten"
                            value={m.allergies}
                            onChange={(e) =>
                              setMembersState((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, allergies: e.target.value } : x))
                              )
                            }
                            className="w-full rounded-lg border border-[#DDD3C3] bg-white px-3 py-2 text-sm"
                          />
                        </div>
                      </div>

                      {/* Accessibility & Winter Comfort */}
                      <div>
                        <p className="text-xs font-semibold text-[#4F4942] mb-2">Accessibility & winter comfort</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setMembersState((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, needsWheelchair: !x.needsWheelchair } : x))
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                              m.needsWheelchair ? 'bg-[#E7F2F3] border-[#78B4BA] text-[#1A5D66]' : 'bg-white border-[#DDD3C3] text-[#4F4942]'
                            }`}
                          >
                            <Wheelchair size={15} />
                            Wheelchair space
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMembersState((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, prefersWarm: !x.prefersWarm } : x))
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                              m.prefersWarm ? 'bg-[#F6EFE0] border-[#D1AC66] text-[#8A6724]' : 'bg-white border-[#DDD3C3] text-[#4F4942]'
                            }`}
                          >
                            <Flame size={15} />
                            Warm zone (near heater)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMembersState((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, prefersQuiet: !x.prefersQuiet } : x))
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                              m.prefersQuiet ? 'bg-[#E8F1ED] border-[#82B5A2] text-[#0E4D3A]' : 'bg-white border-[#DDD3C3] text-[#4F4942]'
                            }`}
                          >
                            <SpeakerSimpleSlash size={15} />
                            Quieter seating
                          </button>
                        </div>
                      </div>

                      {/* Event attendance toggles */}
                      <div>
                        <p className="text-xs font-semibold text-[#4F4942] mb-2">Functions attending</p>
                        <div className="flex flex-wrap gap-2">
                          {data.events.map((ev) => {
                            const checked = m.eventIds.includes(ev.id);
                            return (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() =>
                                  setMembersState((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            eventIds: checked
                                              ? x.eventIds.filter((id) => id !== ev.id)
                                              : [...x.eventIds, ev.id],
                                          }
                                        : x
                                    )
                                  )
                                }
                                className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                                  checked ? 'bg-[#0E4D3A] border-[#0E4D3A] text-white' : 'bg-[#FAF7F2] border-[#DDD3C3] text-[#4F4942]'
                                }`}
                              >
                                {ev.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </motion.div>
                  )}
                  </AnimatePresence>
                </Card>
              ))}
            </div>

            {/* Preferred Time Slots Ranking */}
            <Card className="p-5 sm:p-6 space-y-5">
              <div>
                <Badge tone="gold" className="mb-1.5">
                  <Sparkle size={12} weight="fill" />
                  Smart Slot Ranking
                </Badge>
                <h2 className="heading-6 text-[#1C1917]">Preferred dining & arrival slots</h2>
                <p className="caption-5 text-[#7A7269] mt-0.5">
                  Rank your preferences so ShaadiFlow balances hall comfort while keeping your family seated together.
                </p>
              </div>
              {data.events
                .filter((ev) => ev.has_slots)
                .map((ev) => {
                  const evSlots = data.slots.filter((s) => s.eventId === ev.id);
                  const choice = slotChoices[ev.id] || { first: '', second: '', third: '', flex: false };
                  return (
                    <div key={ev.id} className="rounded-xl border border-[#E5DDD0] bg-[#FCF9F4] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#1C1917]">{ev.name}</h3>
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#4F4942] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={choice.flex}
                            onChange={(e) =>
                              setSlotChoices((p) => ({ ...p, [ev.id]: { ...choice, flex: e.target.checked } }))
                            }
                            className="accent-[#0E4D3A]"
                          />
                          Flexible timing
                        </label>
                      </div>
                      <div className="grid sm:grid-cols-3 gap-2.5">
                        {(['first', 'second', 'third'] as const).map((rank, rIdx) => (
                          <div key={rank}>
                            <label className="block caption-5 text-[#7A7269] mb-1">
                              {rIdx === 0 ? '1st choice' : rIdx === 1 ? '2nd choice' : '3rd choice'}
                            </label>
                            <select
                              value={choice[rank]}
                              onChange={(e) =>
                                setSlotChoices((p) => ({ ...p, [ev.id]: { ...choice, [rank]: e.target.value } }))
                              }
                              className="w-full rounded-lg border border-[#DDD3C3] bg-white px-2.5 py-1.5 text-xs"
                            >
                              {evSlots.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </Card>

            {/* Optional Plus-One */}
            {data.invitation.allowPlusOne && (
              <Card className="p-5">
                <button
                  type="button"
                  onClick={() => setAddPlusOne((v) => !v)}
                  className="flex items-center gap-2 text-sm font-semibold text-[#0E4D3A] cursor-pointer"
                >
                  <Plus size={16} />
                  {addPlusOne ? 'Remove plus-one guest' : 'Add a permitted plus-one guest'}
                </button>
                {addPlusOne && (
                  <div className="mt-4 grid sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Full name"
                      value={plusOneName}
                      onChange={(e) => setPlusOneName(e.target.value)}
                      className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-2 text-sm"
                    />
                    <select
                      value={plusOneDietary}
                      onChange={(e) => setPlusOneDietary(e.target.value as typeof plusOneDietary)}
                      className="rounded-lg border border-[#DDD3C3] bg-white px-3 py-2 text-sm"
                    >
                      <option value="vegetarian">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="vegan">Vegan</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="non_veg">Non-vegetarian</option>
                    </select>
                  </div>
                )}
              </Card>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={saving}>
              <CheckCircle size={18} />
              {saving ? 'Saving RSVP & Preferences...' : 'Submit RSVP & Preferences'}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
