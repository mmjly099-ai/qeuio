import React from 'react';
import { Home, Package, Bell, MessageSquare, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';

export type BottomNavTabType = 'home' | 'my_shipments' | 'notifications' | 'customer_service' | 'ai_assistant' | 'admin';

interface BottomNavigationProps {
  activeTab: BottomNavTabType;
  unreadNotifsCount: number;
  onSelectTab: (tab: BottomNavTabType) => void;
  isAdmin?: boolean;
  isDarkMode?: boolean;
}

export const BottomNavigation: React.FC<BottomNavigationProps> = ({
  activeTab,
  unreadNotifsCount,
  onSelectTab,
  isAdmin = false,
}) => {
  const isOwner = Boolean(isAdmin);
  const navItems = [
    {
      id: 'home' as BottomNavTabType,
      label: 'الرئيسية',
      icon: Home,
    },
    {
      id: 'my_shipments' as BottomNavTabType,
      label: 'طلباتي',
      icon: Package,
    },
    {
      id: 'notifications' as BottomNavTabType,
      label: 'الإشعارات',
      icon: Bell,
      badge: unreadNotifsCount,
    },
    {
      id: 'customer_service' as BottomNavTabType,
      label: 'الدعم',
      icon: MessageSquare,
    },
    ...(isOwner
      ? [
          {
            id: 'admin' as BottomNavTabType,
            label: 'إدارة الطلبات',
            icon: ShieldCheck,
          },
        ]
      : []),
  ];

  return (
    <div
      id="mobile-bottom-navigation-container"
      className="sm:hidden fixed bottom-2.5 inset-x-0 z-40 flex justify-center px-3.5 pointer-events-none pb-[env(safe-area-inset-bottom,0px)]"
    >
      <nav
        id="mobile-bottom-navigation"
        className="pointer-events-auto w-full max-w-[340px] bg-[#1A3668]/92 dark:bg-[#0B132B]/95 backdrop-blur-2xl border border-[#C5A059]/45 rounded-full px-2 py-1 shadow-[0_10px_30px_rgba(0,0,0,0.35),0_0_20px_rgba(197,160,89,0.18)] transition-all text-white"
        aria-label="شريط التنقل السفلي للهاتف"
      >
        <div className={`grid ${isOwner ? 'grid-cols-5' : 'grid-cols-4'} items-center gap-1`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <motion.button
                key={item.id}
                id={`bottom-nav-${item.id}`}
                type="button"
                onClick={() => onSelectTab(item.id)}
                whileTap={{ scale: 0.9 }}
                className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-full transition-all cursor-pointer select-none touch-manipulation min-h-[42px] ${
                  isActive
                    ? 'text-[#E6C275] font-black'
                    : 'text-white/70 font-semibold hover:text-white'
                }`}
              >
                {/* Active Indicator Pill */}
                {isActive && (
                  <motion.div
                    layoutId="bottom-nav-active-dock-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-gradient-to-r from-[#C5A059]/20 via-[#C5A059]/30 to-[#C5A059]/20 border border-[#C5A059]/50 shadow-[0_0_12px_rgba(197,160,89,0.25)] -z-10"
                  />
                )}

                <div className="relative flex items-center justify-center">
                  <Icon
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isActive ? 'scale-110 text-[#E6C275]' : 'text-white/80'
                    }`}
                  />

                  {item.badge !== undefined && item.badge > 0 && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="absolute -top-1.5 -right-2 z-20 min-w-3.5 h-3.5 px-0.5 bg-[#C5A059] text-[#1A3668] font-black text-[8px] rounded-full flex items-center justify-center shadow-md ring-1 ring-[#1A3668]"
                    >
                      {item.badge > 9 ? '9+' : item.badge}
                    </motion.span>
                  )}
                </div>

                <span
                  className={`text-[9.5px] mt-0.5 tracking-tight whitespace-nowrap leading-none transition-colors ${
                    isActive ? 'font-black text-[#E6C275]' : 'text-slate-300'
                  }`}
                >
                  {item.label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
