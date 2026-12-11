import React, { useState, useEffect } from 'react';
import { ShieldCheck, X, Lock, Mail, AlertCircle, Loader2, KeyRound, Info } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { TrackingAPI } from '../../services/api';
import { AdminUser } from '../../types';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: AdminUser) => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSetupMode, setIsSetupMode] = useState(false);
  const [isServerlessHint, setIsServerlessHint] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setError(null);
    setIsCheckingStatus(true);
    TrackingAPI.getAdminAuthStatus()
      .then((status) => {
        if (!active) return;
        setIsSetupMode(!status.configured);
        setIsServerlessHint(!status.configured && status.runtime === 'vercel-serverless');
      })
      .finally(() => {
        if (active) setIsCheckingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('يرجى إدخال البريد الإلكتروني وكلمة المرور');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }

    if (isSetupMode) {
      if (password.trim().length < 8) {
        setError('كلمة المرور يجب ألا تقل عن 8 خانات للأمان.');
        return;
      }
      if (password !== confirmPassword) {
        setError('كلمتا المرور غير متطابقتين.');
        return;
      }
    }

    try {
      setIsLoading(true);
      setError(null);
      const user = isSetupMode
        ? await TrackingAPI.setupAdmin(cleanEmail, password)
        : await TrackingAPI.loginAdmin(cleanEmail, password);
      onLoginSuccess(user);
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدخول. تأكد من صحة البيانات.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-md bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 dark:border-[#C5A059]/30 transition-colors"
        >
          {/* Header */}
          <div className="p-6 bg-[#1A3668] text-white flex items-center justify-between relative overflow-hidden border-b border-[#C5A059]/30">
            <div className="absolute top-0 right-0 w-32 h-32 bg-[#C5A059]/15 rounded-full blur-2xl pointer-events-none" />

            <div className="flex items-center gap-3 relative z-10">
              <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668]">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black">
                  {isSetupMode ? 'تهيئة حساب الإدارة' : 'دخول لوحة الإدارة'}
                </h3>
                <p className="text-xs text-slate-200">
                  {isSetupMode
                    ? 'إنشاء بيانات اعتماد المدير لأول مرة'
                    : 'لوحة التحكم اللوجستية وإدارة الشحنات'}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors relative z-10 cursor-pointer"
              aria-label="إغلاق تسجيل الدخول"
            >
              <X className="w-5 h-5 text-[#C5A059]" />
            </button>
          </div>

          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {isSetupMode && (
              <div className="p-3.5 rounded-2xl bg-[#1A3668]/10 dark:bg-[#0B132B] border border-[#C5A059]/40 text-[#1A3668] dark:text-slate-200 text-xs leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 text-[#C5A059] shrink-0 mt-0.5" />
                <span>
                  {isServerlessHint
                    ? 'لم يتم ضبط متغيرات البيئة الإدارية بعد. يمكنك تهيئة حساب الإدارة الآن، ولضمان ثبات الجلسة على Vercel أضف ADMIN_EMAIL و ADMIN_PASSWORD و DARP_SESSION_SECRET في إعدادات المشروع.'
                    : 'هذه التهيئة لمرة واحدة لربط البريد الإلكتروني وكلمة المرور بحساب المدير بشكل مشفر على الخادم.'}
                </span>
              </div>
            )}

            {error && (
              <div className="p-3.5 rounded-2xl bg-[#1A3668]/10 dark:bg-[#0B132B] border border-[#C5A059]/40 text-[#1A3668] dark:text-[#C5A059] text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#C5A059] shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Email Field */}
            <div>
              <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                البريد الإلكتروني للإدارة
              </label>
              <div className="relative">
                <input
                  type="email"
                  value={email}
                  placeholder="أدخل البريد الإلكتروني"
                  autoComplete="username"
                  onChange={(e) => setEmail(e.target.value)}
                  dir="ltr"
                  className="w-full h-12 px-4 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
                <Mail className="w-4 h-4 text-[#C5A059] absolute left-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                كلمة المرور
              </label>
              <div className="relative">
                <input
                  type="password"
                  value={password}
                  placeholder="أدخل كلمة المرور"
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  onChange={(e) => setPassword(e.target.value)}
                  dir="ltr"
                  className="w-full h-12 px-4 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
                <Lock className="w-4 h-4 text-[#C5A059] absolute left-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* Confirm Password Field (First-run setup only) */}
            {isSetupMode && (
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  تأكيد كلمة المرور
                </label>
                <div className="relative">
                  <input
                    type="password"
                    value={confirmPassword}
                    placeholder="أعد إدخال كلمة المرور"
                    autoComplete="new-password"
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    dir="ltr"
                    className="w-full h-12 px-4 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <Lock className="w-4 h-4 text-[#C5A059] absolute left-3.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || isCheckingStatus}
              className="w-full h-12 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white border border-[#C5A059]/40 font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {isLoading || isCheckingStatus ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#C5A059]" />
                  <span>{isCheckingStatus ? 'جاري التحقق من التهيئة...' : 'جاري التحقق...'}</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4 text-[#C5A059]" />
                  <span>{isSetupMode ? 'حفظ والدخول للوحة التحكم' : 'تسجيل الدخول'}</span>
                </>
              )}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
