import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  CarFront,
  ReceiptText,
  MessageSquare,
  Menu,
} from 'lucide-react';
import { MOTION_SPRING } from './MotionPrimitives';

export type MobilePrimaryTab = 'dashboard' | 'bays' | 'tickets' | 'messages';

interface Props {
  activeTab: string;
  unreadMessagesCount?: number;
  urgentBadgeCount?: number;
  onSelectTab: (tab: MobilePrimaryTab) => void;
  onOpenMenu: () => void;
}

const ITEMS: { id: MobilePrimaryTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Accueil', icon: LayoutDashboard },
  { id: 'bays', label: 'Baies', icon: CarFront },
  { id: 'tickets', label: 'Tickets', icon: ReceiptText },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
];

export function MobileBottomNav({ activeTab, unreadMessagesCount = 0, onSelectTab, onOpenMenu }: Props) {
  const isSecondaryActive =
    activeTab !== 'dashboard' &&
    activeTab !== 'bays' &&
    activeTab !== 'tickets' &&
    activeTab !== 'messages';

  return (
    <nav
      aria-label="Navigation principale mobile"
      className="fixed bottom-0 inset-x-0 z-30 lg:hidden bottom-nav-glass pb-safe px-2 pt-1.5 no-print"
    >
      <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center rounded-2xl py-2 min-h-[52px] transition-colors ${
                active
                  ? 'text-sky-700 dark:text-sky-300'
                  : 'text-slate-500 active:text-slate-900 dark:text-slate-400 dark:active:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobile-bottom-active"
                  transition={MOTION_SPRING}
                  className="absolute inset-x-1 inset-y-0.5 rounded-2xl bg-sky-50 border border-sky-200/80 shadow-sm dark:bg-sky-500/20 dark:border-sky-400/35"
                />
              )}
              <span className="relative z-10">
                <Icon className="h-5 w-5" />
                {item.id === 'messages' && unreadMessagesCount > 0 && (
                  <span className="absolute -right-2 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-500 px-1 text-[0.5625rem] font-extrabold text-white tabular-nums ring-2 ring-white dark:ring-slate-900">
                    {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
                  </span>
                )}
              </span>
              <span className="relative z-10 mt-0.5 text-[0.625rem] font-bold tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          className={`relative flex flex-col items-center justify-center rounded-2xl py-2 min-h-[52px] transition-colors ${
            isSecondaryActive
              ? 'text-sky-700 dark:text-sky-300'
              : 'text-slate-500 active:text-slate-900 dark:text-slate-400 dark:active:text-white'
          }`}
        >
          {isSecondaryActive && (
            <motion.span
              layoutId="mobile-bottom-active"
              transition={MOTION_SPRING}
              className="absolute inset-x-1 inset-y-0.5 rounded-2xl bg-sky-50 border border-sky-200/80 shadow-sm dark:bg-sky-500/20 dark:border-sky-400/35"
            />
          )}
          <Menu className="relative z-10 h-5 w-5" />
          <span className="relative z-10 mt-0.5 text-[0.625rem] font-bold tracking-tight whitespace-nowrap">
            Plus
          </span>
        </button>
      </div>
    </nav>
  );
}
