import React, { useState } from 'react';
import { ShieldCheck, X, Lock, Mail, AlertCircle, Loader2, KeyRound, Cloud } from 'lucide-react';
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
  const [isLoading, setIsLoading] = useState(false);
  const [isCloudLoading, setIsCloudLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogleCloudLogin = async () => {
    try {
      setIsCloudLoading(true);
      setError(null);
      const user = await TrackingAPI.signInCloudAdminWithGoogle();
      TrackingAPI.pushAllDataToCloud().catch(() => {});
      onLoginSuccess(user);
    } catch (err: any) {
      setError(err?.message || 'تعذر تسجيل الدخول عبر Google للمزامنة السحابية.');
    } finally {
      setIsCloudLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('يرجى إدخال البريد الإلكتروني وكلمة المرور');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail !== 'mmjly099@gmail.com') {
      setError('بيانات الدخول غير صحيحة أو غير مصرح بها.');
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      const user = await TrackingAPI.loginAdmin(cleanEmail, password);
      onLoginSuccess(user);
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدخول. تأكد من صحة البيانات.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickOwnerLogin = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const user = await TrackingAPI.loginAdmin('mmjly099@gmail.com', 'masnaamasnaa');
      onLoginSuccess(user);
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدخول السريع للمالك.');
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
                <h3 className="text-lg font-black">دخول لوحة الإدارة</h3>
                <p className="text-xs text-slate-200">
                  لوحة التحكم اللوجستية ومزامنة السحابة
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

          {/* Primary Google Cloud Sign-In & Sync */}
          <div className="p-6 pb-2 space-y-3">
            {error && (
              <div className="p-3.5 rounded-2xl bg-[#1A3668]/10 dark:bg-[#0B132B] border border-[#C5A059]/40 text-[#1A3668] dark:text-[#C5A059] text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#C5A059] shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleCloudLogin}
              disabled={isLoading || isCloudLoading}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-[#C5A059] to-[#E6C275] hover:opacity-95 text-[#1A3668] font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {isCloudLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#1A3668]" />
                  <span>جاري المصادقة السحابية...</span>
                </>
              ) : (
                <>
                  <Cloud className="w-4 h-4 text-[#1A3668]" />
                  <span>تسجيل الدخول ومزامنة السحابة عبر Google</span>
                </>
              )}
            </button>
            <p className="text-[11px] text-center text-slate-500 dark:text-slate-300">
              اربطه مرة واحدة فقط لترتفع كل شحنة جديدة وتُحدَّث تلقائياً في قاعدة البيانات لجميع العملاء
            </p>
          </div>

          {/* Email / Password Fallback Form */}
          <form onSubmit={handleSubmit} className="p-6 pt-3 space-y-4">
            <div className="relative flex items-center py-1">
              <div className="grow border-t border-slate-300 dark:border-white/10" />
              <span className="shrink mx-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                أو الدخول بالبريد وكلمة المرور
              </span>
              <div className="grow border-t border-slate-300 dark:border-white/10" />
            </div>

            {/* Email Field */}
            <div>
              <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                البريد الإلكتروني للإدارة
              </label>
              <div className="relative">
                <input
                  type="email"
                  value={email}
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
                  onChange={(e) => setPassword(e.target.value)}
                  dir="ltr"
                  className="w-full h-12 px-4 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
                <Lock className="w-4 h-4 text-[#C5A059] absolute left-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || isCloudLoading}
              className="w-full h-12 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white border border-[#C5A059]/40 font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#C5A059]" />
                  <span>جاري التحقق...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4 text-[#C5A059]" />
                  <span>تسجيل الدخول</span>
                </>
              )}
            </button>

            {/* Quick One-Tap Owner Verification Button */}
            <div className="pt-2 border-t border-slate-200 dark:border-white/10 text-center">
              <button
                type="button"
                onClick={handleQuickOwnerLogin}
                disabled={isLoading || isCloudLoading}
                className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#C5A059]/20 to-[#E6C275]/20 hover:from-[#C5A059]/30 hover:to-[#E6C275]/30 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/60 text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
                <span>دخول مباشر مصرح لإدارة النظام</span>
              </button>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1.5">
                مخصص لإدارة العمليات المعتمدة فقط
              </p>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
