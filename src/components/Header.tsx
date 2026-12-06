import React, { useState, useRef } from 'react';
import {
  Package,
  Bell,
  MessageSquare,
  Home,
  Menu,
  X,
  Sun,
  Moon,
  Lock,
  ShieldCheck,
  LogOut,
  User,
  BookOpen,
} from 'lucide-react';
import { StoreSettings, AdminUser } from '../types';
import { PWAInstallButton } from './PWA/PWAInstallButton';

interface HeaderProps {
  settings?: StoreSettings | null;
  storeName?: string;
  storeTagline?: string;
  logoUrl?: string;
  unreadCount: number;
  currentView?: string;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenAIAssistant: () => void;
  onOpenNotifications: () => void;
  onOpenMyShipments?: () => void;
  onOpenCustomerService: () => void;
  onOpenGuide?: () => void;
  onOpenAdmin: () => void;
  onGoHome?: () => void;
  onHomeClick?: () => void;
  isAdminLoggedIn: boolean;
  adminUser?: AdminUser | null;
  customerPhone?: string;
  onLogoutCustomer?: () => void;
  onLogoutAdmin?: () => void;
  onSecretAdminTrigger?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  settings,
  storeName,
  storeTagline,
  logoUrl,
  unreadCount,
  currentView,
  isDarkMode,
  onToggleDarkMode,
  onOpenAIAssistant,
  onOpenNotifications,
  onOpenMyShipments,
  onOpenCustomerService,
  onOpenGuide,
  onOpenAdmin,
  onGoHome,
  onHomeClick,
  isAdminLoggedIn,
  adminUser,
  customerPhone,
  onLogoutCustomer,
  onLogoutAdmin,
  onSecretAdminTrigger,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const displayName = storeName || settings?.storeName || 'Darp';
  const handleHome = onGoHome || onHomeClick || (() => {});
  const headerLogo = logoUrl || settings?.logoUrl || '/logo.png';

  // Secret multiple-clicks detection on brand logo for admin convenience
  const logoClicksRef = useRef<number[]>([]);
  const handleLogoClick = () => {
    handleHome();
    if (!isAdminLoggedIn && onSecretAdminTrigger) {
      const now = Date.now();
      logoClicksRef.current = [...logoClicksRef.current.filter((t) => now - t < 2500), now];
      if (logoClicksRef.current.length >= 3) {
        logoClicksRef.current = [];
        onSecretAdminTrigger();
      }
    }
  };

  return (
    <header
      id="main-header"
      className="sticky top-0 z-40 bg-[#1A3668] text-white border-b border-[#C5A059]/30 shadow-md transition-colors pt-[env(safe-area-inset-top,0px)]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-18">
          
          {/* Right Side (in RTL): Brand Logo + Store Name */}
          <button
            id="brand-logo-btn"
            onClick={handleLogoClick}
            className="flex items-center gap-2.5 sm:gap-3 text-right group focus:outline-none cursor-pointer select-none transition-all active:scale-95 py-1 px-1"
            aria-label="العودة للصفحة الرئيسية - Darp"
          >
            <div className="relative shrink-0">
              <img
                src={headerLogo}
                alt={displayName}
                width={44}
                height={44}
                loading="eager"
                decoding="async"
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl object-cover border border-[#C5A059] shadow-md group-hover:border-[#E6C275] group-hover:scale-105 transition-all"
                onError={(e) => {
                  if ((e.currentTarget as HTMLImageElement).src !== '/logo.png') {
                    (e.currentTarget as HTMLImageElement).src = '/logo.png';
                  }
                }}
              />
              <span className="absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#1A3668]" />
            </div>

            <div className="flex flex-col text-right">
              <span className="font-black text-xl sm:text-2xl tracking-wider leading-none text-white group-hover:text-[#C5A059] transition-colors">
                {displayName}
              </span>
              <span className="text-[11px] sm:text-xs font-bold mt-1 tracking-wider text-[#C5A059] transition-colors">
                {(storeTagline || settings?.storeTagline || 'نظام تتبع الطلبات اللوجستي').replace(/الشحنات/g, 'الطلبات').replace(/الشحنة/g, 'الطلب')}
              </span>
            </div>
          </button>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-1.5 p-1.5 rounded-2xl bg-white/10 border border-white/15">
            <button
              id="header-nav-home"
              type="button"
              onClick={handleHome}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                currentView === 'home' || currentView === 'search' || currentView === 'details'
                  ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <Home className={`w-4 h-4 ${currentView === 'home' || currentView === 'search' || currentView === 'details' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
              <span>الرئيسية</span>
            </button>

            {onOpenMyShipments && (
              <button
                id="header-nav-my-shipments"
                type="button"
                onClick={onOpenMyShipments}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  currentView === 'my_shipments'
                    ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                    : 'text-white/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <Package className={`w-4 h-4 ${currentView === 'my_shipments' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
                <span>طلباتي</span>
              </button>
            )}

            <button
              id="header-nav-customer-service"
              type="button"
              onClick={onOpenCustomerService}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                currentView === 'customer_service'
                  ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <MessageSquare className={`w-4 h-4 ${currentView === 'customer_service' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
              <span>خدمة العملاء</span>
            </button>

            {/* Owner Portal / Admin Navigation (خاص بحساب mmjly099@gmail.com فقط) */}
            {isAdminLoggedIn && adminUser?.email?.toLowerCase() === 'mmjly099@gmail.com' && (
              <button
                id="header-nav-admin"
                type="button"
                onClick={onOpenAdmin}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  currentView === 'admin'
                    ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                    : 'text-[#E6C275] bg-white/10 hover:bg-white/20 border border-[#C5A059]/40'
                }`}
                title="إدارة الشحنات"
              >
                <ShieldCheck className={`w-4 h-4 ${currentView === 'admin' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
                <span>إدارة الشحنات</span>
              </button>
            )}
          </nav>

          {/* Left Side (in RTL): Action Icons & Features */}
          <div className="flex items-center gap-2 sm:gap-2.5">

            {/* Admin Profile indicator on desktop/tablet when logged in */}
            {isAdminLoggedIn && adminUser && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-white/10 border border-[#C5A059]/40 text-xs">
                <span className="font-bold text-slate-100">
                  لوحة الإدارة
                </span>
                {onLogoutAdmin && (
                  <button
                    onClick={onLogoutAdmin}
                    className="text-[11px] text-[#C5A059] hover:underline font-bold mr-1 cursor-pointer"
                    title="تسجيل الخروج من لوحة الإدارة"
                  >
                    خروج
                  </button>
                )}
              </div>
            )}

            {/* Customer Logged-in indicator (Desktop only - mobile stays clean in drawer) */}
            {!isAdminLoggedIn && customerPhone && (
              <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-white/10 border border-[#C5A059]/40 text-xs">
                <span className="font-mono text-slate-100 max-w-[120px] truncate" dir="ltr" title={`العميل المسجل: ${customerPhone}`}>
                  {customerPhone}
                </span>
                {onLogoutCustomer && (
                  <button
                    onClick={onLogoutCustomer}
                    className="text-[11px] text-[#C5A059] hover:underline font-bold mr-1 cursor-pointer"
                    title="تسجيل الخروج برقم الهاتف والعودة لشاشة الدخول"
                  >
                    خروج
                  </button>
                )}
              </div>
            )}

            {/* Single Compact PWA Install Button */}
            <div className="flex items-center">
              <PWAInstallButton variant="header" />
            </div>

            {/* Dark Mode Toggle Button */}
            <button
              id="header-dark-mode-toggle"
              type="button"
              onClick={onToggleDarkMode}
              className="p-2.5 rounded-2xl border border-white/15 bg-white/10 text-[#C5A059] hover:bg-white/20 transition-all cursor-pointer focus:ring-2 focus:ring-[#C5A059]"
              title={isDarkMode ? 'التحويل إلى الوضع الفاتح (النهاري)' : 'التحويل إلى الوضع الليلي (الداكن)'}
              aria-label={isDarkMode ? 'الوضع الفاتح' : 'الوضع الليلي'}
            >
              {isDarkMode ? (
                <Sun className="w-4.5 h-4.5 text-[#C5A059]" />
              ) : (
                <Moon className="w-4.5 h-4.5 text-[#C5A059]" />
              )}
            </button>

            {/* Quick Mobile Admin Button strictly for logged-in owner mmjly099@gmail.com */}
            {isAdminLoggedIn && adminUser?.email?.toLowerCase() === 'mmjly099@gmail.com' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="md:hidden flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#C5A059] bg-[#C5A059]/25 text-[#E6C275] hover:bg-[#C5A059]/35 text-xs font-black cursor-pointer shadow-xs active:scale-95 transition-all"
                title="إدارة الشحنات"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>إدارة الشحنات</span>
              </button>
            )}

            {/* Notifications Button */}
            <button
              id="header-notifications-btn"
              type="button"
              onClick={onOpenNotifications}
              className="relative p-2.5 rounded-2xl border border-white/15 bg-white/10 hover:bg-white/20 text-white transition-colors focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
              title="الإشعارات"
              aria-label="عرض الإشعارات"
            >
              <Bell className={`w-4.5 h-4.5 text-[#C5A059] ${unreadCount > 0 ? 'animate-bounce' : ''}`} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 bg-[#C5A059] text-[#1A3668] font-black text-xs rounded-full flex items-center justify-center shadow-xs animate-pulse">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {/* Mobile Menu Hamburger Button */}
            <button
              id="header-mobile-menu-btn"
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="md:hidden p-2.5 rounded-2xl border border-white/15 bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              aria-label="القائمة الرئيسية"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5 text-[#C5A059]" /> : <Menu className="w-5 h-5 text-[#C5A059]" />}
            </button>

          </div>
        </div>
      </div>

      {/* Mobile Drawer Dropdown */}
      {isMobileMenuOpen && (
        <div className="md:hidden border-t border-[#C5A059]/30 bg-[#1A3668] px-4 py-4 space-y-2 shadow-lg animate-in slide-in-from-top duration-200 text-white">
          {/* Brand Header inside Mobile Menu */}
          <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-white/10 border border-[#C5A059]/30 mb-2">
            <img
              src={headerLogo}
              alt={displayName}
              width={40}
              height={40}
              loading="eager"
              decoding="async"
              className="w-10 h-10 rounded-xl object-cover border border-[#C5A059] shadow-xs"
              onError={(e) => {
                if ((e.currentTarget as HTMLImageElement).src !== '/logo.png') {
                  (e.currentTarget as HTMLImageElement).src = '/logo.png';
                }
              }}
            />
            <div className="flex flex-col">
              <span className="font-black text-lg text-white leading-tight">{displayName}</span>
              <span className="text-xs text-[#C5A059] font-medium">{storeTagline || settings?.storeTagline || 'Darp'}</span>
            </div>
          </div>

          {/* Customer Logged-in info in mobile drawer */}
          {!isAdminLoggedIn && customerPhone && (
            <div className="flex items-center justify-between p-3 rounded-2xl bg-white/10 border border-[#C5A059]/40 text-xs mb-2">
              <div className="flex items-center gap-2">
                <User className="w-3.5 h-3.5 text-[#C5A059] shrink-0" />
                <span className="font-mono text-slate-100 text-xs font-bold" dir="ltr">{customerPhone}</span>
              </div>
              {onLogoutCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    onLogoutCustomer();
                    setIsMobileMenuOpen(false);
                  }}
                  className="text-xs text-[#C5A059] font-bold hover:underline cursor-pointer px-2 py-0.5 rounded-lg bg-black/20"
                >
                  تسجيل الخروج
                </button>
              )}
            </div>
          )}


          {/* Dark Mode toggle in mobile menu */}
          <button
            type="button"
            onClick={() => {
              onToggleDarkMode();
            }}
            className="w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold text-right transition-colors bg-white/10 text-white hover:bg-white/20"
          >
            <div className="flex items-center gap-3">
              {isDarkMode ? (
                <Sun className="w-4 h-4 text-[#C5A059]" />
              ) : (
                <Moon className="w-4 h-4 text-[#C5A059]" />
              )}
              <span>{isDarkMode ? 'الوضع النهاري (الفاتح)' : 'الوضع الليلي (الداكن)'}</span>
            </div>
            <span className="text-[10px] text-[#C5A059] font-bold">
              {isDarkMode ? 'مفعل الآن' : 'معطل'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleHome();
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold text-right transition-colors ${
              currentView === 'home' || currentView === 'search' || currentView === 'details'
                ? 'bg-[#C5A059] text-[#1A3668]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Home className={`w-4 h-4 ${currentView === 'home' || currentView === 'search' || currentView === 'details' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
            <span>الرئيسية (تتبع شحنة)</span>
          </button>

          {onOpenMyShipments && (
            <button
              type="button"
              onClick={() => {
                onOpenMyShipments();
                setIsMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold text-right transition-colors ${
                currentView === 'my_shipments'
                  ? 'bg-[#C5A059] text-[#1A3668]'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Package className={`w-4 h-4 ${currentView === 'my_shipments' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
              <span>شحناتي (My Shipments)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onOpenCustomerService();
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold text-right transition-colors ${
              currentView === 'customer_service'
                ? 'bg-[#C5A059] text-[#1A3668]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <MessageSquare className={`w-4 h-4 ${currentView === 'customer_service' ? 'text-[#1A3668]' : 'text-[#C5A059]'}`} />
            <span>خدمة العملاء والدعم</span>
          </button>

          {/* Owner Admin Navigation in Drawer */}
          {isAdminLoggedIn && adminUser?.email?.toLowerCase() === 'mmjly099@gmail.com' && (
            <div className="pt-2 border-t border-[#C5A059]/20 space-y-2">
              <button
                id="mobile-nav-admin"
                type="button"
                onClick={() => {
                  onOpenAdmin();
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-black text-right transition-colors ${
                  currentView === 'admin'
                    ? 'bg-[#C5A059] text-[#1A3668]'
                    : 'bg-[#C5A059]/20 text-[#E6C275] border border-[#C5A059]/40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
                  <span>إدارة الشحنات</span>
                </div>
                <span className="text-[10px] bg-[#1A3668] text-[#C5A059] px-2 py-0.5 rounded-full font-bold">
                  مدير النظام
                </span>
              </button>
              {onLogoutAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onLogoutAdmin();
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-red-200 bg-red-900/40 hover:bg-red-900/60 border border-red-500/30 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>تسجيل الخروج (إخفاء لوحة الإدارة)</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </header>
  );
};
