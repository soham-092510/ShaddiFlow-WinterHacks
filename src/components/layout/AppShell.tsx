import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  House,
  UsersThree,
  EnvelopeOpen,
  CheckSquareOffset,
  CalendarBlank,
  ClockCountdown,
  Blueprint,
  Sparkle,
  ForkKnife,
  IdentificationBadge,
  FileArrowDown,
  GearSix,
  List,
  X,
  Lightning,
  SignOut,
  MagnifyingGlass,
  ArrowSquareOut,
} from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import { Badge, Button, ShaadiLogo } from '@/components/ui/primitives';
import { cn, DEMO_WEDDING_ID } from '@/lib/utils';
import { apiFetch, isStaticBrowserDemoMode } from '@/lib/api';
import { PageTransition, SF_EASE, SF_SPRING, StatusPulse } from '@/components/motion/MotionPrimitives';

const NAV_ITEMS = [
  { label: 'Overview', to: '/app', icon: House, end: true },
  { label: 'Guests', to: '/app/guests', icon: UsersThree },
  { label: 'Invitations', to: '/app/invitations', icon: EnvelopeOpen },
  { label: 'RSVP Responses', to: '/app/rsvps', icon: CheckSquareOffset },
  { label: 'Event Schedule', to: '/app/schedule', icon: CalendarBlank },
  { label: 'Slot Management', to: '/app/slots', icon: ClockCountdown },
  { label: 'Venue Designer', to: '/app/venue', icon: Blueprint },
  { label: 'Smart Seating', to: '/app/seating', icon: Sparkle },
  { label: 'Catering', to: '/app/catering', icon: ForkKnife },
  { label: 'Coordinators', to: '/app/coordinators', icon: IdentificationBadge },
  { label: 'Reports', to: '/app/reports', icon: FileArrowDown },
  { label: 'Settings & AWS', to: '/app/settings', icon: GearSix },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [runningLateDemo, setRunningLateDemo] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  const currentNav = NAV_ITEMS.find((i) =>
    i.end ? location.pathname === i.to : location.pathname.startsWith(i.to)
  );

  const handleTriggerLateRsvp = async () => {
    setRunningLateDemo(true);
    try {
      await apiFetch(`/weddings/${DEMO_WEDDING_ID}/demo/late-rsvp`, { method: 'POST' });
      navigate('/app/seating?highlight=late_rsvp');
    } catch {
      navigate('/app/seating');
    } finally {
      setRunningLateDemo(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/app/guests?search=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-[#E5DDD0] z-30 no-print">
        <div className="flex h-16 items-center justify-between px-5 border-b border-[#EFE8DC]">
          <NavLink to="/" className="focus-visible:outline-2 focus-visible:outline-[#0E4D3A] rounded-lg">
            <ShaadiLogo />
          </NavLink>
        </div>

        <div className="px-4 py-3 border-b border-[#EFE8DC] bg-[#FCF9F4]">
          <p className="caption-3 text-[#7A7269]">Active wedding</p>
          <p className="text-sm font-semibold text-[#1C1917] mt-0.5 truncate">Sharma & Kapoor</p>
          <p className="caption-5 text-[#7A7269] truncate">20 Dec 2026 · Jaipur</p>
          {isStaticBrowserDemoMode() && (
            <p className="mt-1.5 inline-flex items-center rounded-full border border-[#DFC080] bg-[#F6EFE0] px-2 py-0.5 text-[10px] font-semibold text-[#6B501B]">
              Browser Demo · Local Solver
            </p>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Organizer navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-200',
                  isActive ? 'text-[#0E4D3A]' : 'text-[#4F4942] hover:bg-[#F2ECE1]/70 hover:text-[#1C1917]'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={SF_SPRING}
                    className="absolute inset-0 rounded-lg bg-[#E8F1ED] -z-0"
                  />
                )}
                <Icon size={18} weight={isActive ? 'fill' : 'duotone'} className="relative z-10" />
                <span className="relative z-10">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#EFE8DC] space-y-2">
          <NavLink
            to="/coordinator"
            className="flex items-center justify-between rounded-lg border border-[#E5DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#F2ECE1]"
          >
            <span>Open live check-in</span>
            <ArrowSquareOut size={14} />
          </NavLink>
          <div className="flex items-center justify-between px-2 pt-1">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#1C1917] truncate">{user?.name || 'Organizer'}</p>
              <p className="caption-5 text-[#7A7269] capitalize">{user?.role || 'organizer'}</p>
            </div>
            <button
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="p-1.5 rounded-lg text-[#7A7269] hover:text-[#1C1917] hover:bg-[#F2ECE1] cursor-pointer"
              title="Sign out"
              aria-label="Sign out"
            >
              <SignOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-[#1C1917]/40 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.28, ease: SF_EASE }}
              className="relative w-72 max-w-[85vw] bg-white border-r border-[#E5DDD0] flex flex-col z-10 h-full shadow-2xl"
            >
              <div className="flex h-16 items-center justify-between px-5 border-b border-[#EFE8DC]">
                <ShaadiLogo />
                <button onClick={() => setMobileOpen(false)} className="p-1.5 rounded-lg hover:bg-[#F2ECE1]" aria-label="Close menu">
                  <X size={20} />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium',
                          isActive ? 'bg-[#E8F1ED] text-[#0E4D3A]' : 'text-[#4F4942] hover:bg-[#F2ECE1]'
                        )
                      }
                    >
                      <Icon size={18} weight="duotone" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-[#FAF7F2]/90 backdrop-blur-md border-b border-[#E5DDD0] px-4 sm:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#E5DDD0] bg-white text-[#1C1917]"
              aria-label="Open navigation"
            >
              <List size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#7A7269]">
                <span className="hidden sm:inline">ShaadiFlow</span>
                <span className="hidden sm:inline">/</span>
                <span className="font-medium text-[#1C1917] truncate">{currentNav?.label || 'Workspace'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <form onSubmit={handleSearchSubmit} className="hidden md:flex items-center relative">
              <MagnifyingGlass size={15} className="absolute left-3 text-[#7A7269]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 400 guests or tables..."
                className="w-56 rounded-lg border border-[#DDD3C3] bg-white pl-9 pr-3 py-1.5 text-sm text-[#1C1917] placeholder:text-[#9A9186] focus:outline-none focus:border-[#0E4D3A]"
              />
            </form>

            <Badge tone="gold" className="hidden xl:inline-flex gap-1.5">
              <StatusPulse tone="gold" />
              Local AWS Runner
            </Badge>

            {user?.role === 'organizer' && (
              <Button
                variant="gold"
                size="sm"
                onClick={handleTriggerLateRsvp}
                disabled={runningLateDemo}
                title="Inject Bhatia Family (+4 guests) and run minimal-disruption Step Functions repair"
              >
                <Lightning size={15} weight="fill" />
                <span className="hidden sm:inline">
                  {runningLateDemo ? 'Re-optimizing...' : 'Run Late RSVP Demo'}
                </span>
                <span className="sm:hidden">Late RSVP</span>
              </Button>
            )}
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
