import React from 'react';
import { Bell, X, Clock, CheckCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ShipmentNotification } from '../types';
import { formatArabicDate, formatTimeAgoArabic } from '../utils/formatters';
import { isForbiddenDelayNotification, isPrivacyLeakingAlert } from '../utils/stageEngine';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: ShipmentNotification[];
  onMarkAsRead: (id: string) => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAsRead,
}) => {
  if (!isOpen) return null;

  const visibleNotifications = (notifications || []).filter(
    (n) =>
      !isForbiddenDelayNotification(n) &&
      !isPrivacyLeakingAlert(n) &&
      (n as any)?.type !== 'review'
  );

  const unreadCount = visibleNotifications.filter((n) => !n.isRead).length;

  const getNotifIcon = (type: ShipmentNotification['type']) => {
    switch (type) {
      case 'delivery':
      case 'completed':
        return <CheckCircle className="w-5 h-5 text-emerald-600" />;
      default:
        return <Bell className="w-5 h-5 text-[#C5A059]" />;
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-lg bg-white dark:bg-[#132240] rounded-3xl shadow-xl overflow-hidden border border-slate-200 dark:border-[#C5A059]/30 flex flex-col max-h-[85dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-5 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668]">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">إشعارات الشحنة</h3>
                <p className="text-xs text-slate-300 dark:text-slate-300">
                  {unreadCount > 0
                    ? `لديك ${unreadCount} تنبيهات غير مقروءة`
                    : 'جميع الإشعارات محدثة'}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              aria-label="إغلاق الإشعارات"
            >
              <X className="w-5 h-5 text-[#C5A059]" />
            </button>
          </div>

          {/* Notifications List */}
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-3">
            {visibleNotifications.length === 0 ? (
              <div className="text-center py-12">
                <Bell className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3 opacity-60" />
                <p className="text-sm font-bold text-slate-600 dark:text-slate-300">لا توجد إشعارات حالياً</p>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                  سيتم إعلامك تلقائياً عند حدوث أي تغيير في مسار شحنتك
                </p>
              </div>
            ) : (
              visibleNotifications.map((notif, idx) => (
                <div
                  key={`${notif.id || 'notif'}-${idx}`}
                  onClick={() => onMarkAsRead(notif.id)}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                    notif.isRead
                      ? 'bg-[#F3F4F6] dark:bg-[#0B132B]/70 border-slate-200 dark:border-slate-800 opacity-80'
                      : 'bg-white dark:bg-[#0B132B] border-[#C5A059]/40 dark:border-[#C5A059]/60 shadow-xs ring-1 ring-[#C5A059]/20'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-[#F3F4F6] dark:bg-[#132240] flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700">
                    {getNotifIcon(notif.type)}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <h4 className="text-sm font-black text-[#1A3668] dark:text-white">
                        {notif.title}
                      </h4>
                      {!notif.isRead && (
                        <span className="w-2 h-2 rounded-full bg-[#C5A059]" />
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium leading-relaxed mb-2">
                      {notif.message}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-400">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#C5A059]" />
                        {formatArabicDate(notif.createdAt)}
                      </span>
                      <span>{formatTimeAgoArabic(notif.createdAt)}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer */}
          <div className="p-4 bg-[#F3F4F6] dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              يتم منع تكرار الإشعارات الذكية تلقائياً
            </span>
            <button
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs transition-colors cursor-pointer border border-[#C5A059]"
            >
              تم
            </button>
          </div>

        </motion.div>
      </div>
    </AnimatePresence>
  );
};
