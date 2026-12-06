import React, { useState, useEffect } from 'react';
import {
  FileText,
  Search,
  Filter,
  Plus,
  Printer,
  Share2,
  CheckCircle2,
  Clock,
  AlertCircle,
  Phone,
  User,
  Package,
  CreditCard,
  DollarSign,
  TrendingUp,
  Wallet,
  ShieldCheck,
  Calendar,
  ExternalLink,
  ChevronLeft,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DeliveryInvoice, Shipment, AdminUser } from '../../types';
import { TrackingAPI } from '../../services/api';
import { formatArabicDateShort } from '../../utils/formatters';

interface DeliveryInvoicesTabProps {
  currentUser: AdminUser;
  shipments: Shipment[];
  onViewInvoice: (invoice: DeliveryInvoice) => void;
  onCreateInvoiceForShipment: (shipment: Shipment) => void;
  onOpenShipment: (trackingNumber: string, phone: string) => void;
}

export const DeliveryInvoicesTab: React.FC<DeliveryInvoicesTabProps> = ({
  currentUser,
  shipments,
  onViewInvoice,
  onCreateInvoiceForShipment,
  onOpenShipment,
}) => {
  const [invoices, setInvoices] = useState<DeliveryInvoice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');

  // Shipment selection modal for creating new invoice from scratch
  const [isSelectShipmentOpen, setIsSelectShipmentOpen] = useState(false);

  // Load invoices
  const loadInvoices = async () => {
    setIsLoading(true);
    try {
      const data = await TrackingAPI.getInvoices();
      setInvoices(data);
    } catch (e) {
      console.error('Error loading invoices:', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadInvoices();
  }, []);

  // Filtered invoices
  const filteredInvoices = invoices.filter((inv) => {
    if (statusFilter !== 'all' && inv.paymentStatus !== statusFilter) return false;
    if (methodFilter !== 'all' && inv.paymentMethod !== methodFilter) return false;
    if (agentFilter !== 'all' && inv.agentId !== agentFilter) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const phoneClean = q.replace(/\D/g, '');
      const matchText =
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.trackingNumber.toLowerCase().includes(q) ||
        (inv.orderId && inv.orderId.toLowerCase().includes(q)) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.agentName.toLowerCase().includes(q);

      const matchPhone =
        phoneClean.length > 3 &&
        (inv.customerPhone.includes(phoneClean) || (inv.recipientPhone && inv.recipientPhone.includes(phoneClean)));

      return matchText || matchPhone;
    }

    return true;
  });

  // Calculate KPIs
  const totalValue = invoices.reduce((sum, i) => sum + (i.totalAmount || 0), 0);
  const totalPaid = invoices.reduce((sum, i) => sum + (i.paidAmount || 0), 0);
  const totalRemaining = invoices.reduce((sum, i) => sum + (i.remainingAmount || 0), 0);
  const totalFees = invoices.reduce((sum, i) => sum + (i.deliveryFee || 0), 0);

  // Distinct agents for filter
  const distinctAgents = Array.from(new Set(invoices.map((i) => i.agentName))).filter(Boolean);

  const getPaymentBadge = (status: string) => {
    switch (status) {
      case 'paid':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#C5A059]/20 text-[#1A3668] border border-[#C5A059]/40 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-[#C5A059]" />
            <span>مدفوعة</span>
          </span>
        );
      case 'partial':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#C5A059]/15 text-[#1A3668] border border-[#C5A059]/30 flex items-center gap-1">
            <Clock className="w-3 h-3 text-[#C5A059]" />
            <span>مدفوعة جزئياً</span>
          </span>
        );
      case 'unpaid':
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#1A3668]/10 text-[#1A3668] border border-[#1A3668]/20 flex items-center gap-1">
            <AlertCircle className="w-3 h-3 text-[#1A3668]" />
            <span>غير مدفوعة</span>
          </span>
        );
    }
  };

  const getMethodLabel = (method: string) => {
    switch (method) {
      case 'cash':
        return '💵 نقداً';
      case 'wallet':
        return '📱 محفظة';
      case 'bank_transfer':
        return '🏦 بنك';
      case 'pos':
        return '💳 صراف';
      default:
        return method;
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Top Header & New Invoice Button */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-300 dark:border-[#C5A059]/20">
        <div>
          <h2 className="text-lg font-black text-[#1A3668] dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#C5A059]" />
            <span>سجل فواتير تسليم الطلبات والتحصيل المالي</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-300 mt-1">
            توثيق كامل لكافة فواتير التسليم المرتبطة بالعميل والشحنة والمندوب والمبالغ المحصلة
          </p>
        </div>

        <button
          onClick={() => setIsSelectShipmentOpen(true)}
          className="px-4 py-2.5 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black shadow-md flex items-center gap-2 transition-all active:scale-95 cursor-pointer border border-[#C5A059]"
        >
          <Plus className="w-4 h-4 text-[#C5A059]" />
          <span>إصدار فاتورة تسليم جديدة</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>عدد الفواتير الصادرة</span>
            <FileText className="w-4 h-4 text-[#C5A059]" />
          </div>
          <div className="text-xl font-black text-[#1A3668] dark:text-white mt-2">
            {invoices.length} <span className="text-xs font-bold text-slate-500 dark:text-slate-400">فاتورة</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>إجمالي قيمة الطلبات</span>
            <DollarSign className="w-4 h-4 text-[#C5A059]" />
          </div>
          <div className="text-xl font-black text-[#1A3668] dark:text-white mt-2">
            {totalValue.toLocaleString()} <span className="text-xs font-bold text-slate-500 dark:text-slate-400">ريال</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>المبالغ المحصلة فعلياً</span>
            <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
          </div>
          <div className="text-xl font-black text-[#1A3668] dark:text-white mt-2">
            {totalPaid.toLocaleString()} <span className="text-xs font-bold text-slate-500 dark:text-slate-400">ريال</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>المستحقات المتبقية</span>
            <Clock className="w-4 h-4 text-[#C5A059]" />
          </div>
          <div className="text-xl font-black text-[#1A3668] dark:text-white mt-2">
            {totalRemaining.toLocaleString()} <span className="text-xs font-bold text-slate-500 dark:text-slate-400">ريال</span>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="p-4 rounded-2xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row items-center gap-3">
          {/* Search */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-[#C5A059] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث برقم الفاتورة، رقم الشحنة، هاتف العميل، أو اسم المستلم..."
              className="w-full h-10 pr-9 pl-4 rounded-xl border border-slate-300 dark:border-[#C5A059]/30 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:ring-2 focus:ring-[#C5A059] focus:outline-none"
            />
          </div>

          {/* Payment Status Filter */}
          <div className="flex items-center gap-1.5 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
            {[
              { id: 'all', label: 'الكل' },
              { id: 'paid', label: 'مدفوعة' },
              { id: 'partial', label: 'جزئية' },
              { id: 'unpaid', label: 'غير مدفوعة' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[#1A3668] text-white shadow-xs border border-[#C5A059]'
                    : 'bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-slate-300 border border-slate-300 dark:border-[#C5A059]/30 hover:bg-[#F3F4F6] dark:hover:bg-[#1A3668]/30'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Payment Method Filter */}
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-300 dark:border-[#C5A059]/30 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
          >
            <option value="all">كافة طرق الدفع</option>
            <option value="cash">نقداً (Cash)</option>
            <option value="wallet">محفظة إلكترونية</option>
            <option value="bank_transfer">تحويل بنكي</option>
            <option value="pos">شبكة / صراف</option>
          </select>
        </div>
      </div>

      {/* Invoices List / Table */}
      {isLoading ? (
        <div className="p-12 text-center text-slate-500 dark:text-slate-400 text-xs">
          جارٍ تحميل فواتير التسليم...
        </div>
      ) : filteredInvoices.length === 0 ? (
        <div className="p-12 rounded-3xl bg-white dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 text-center space-y-3">
          <FileText className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <h3 className="text-sm font-bold text-[#1A3668] dark:text-white">لا توجد فواتير مطابقة للبحث</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">يمكنك إصدار فاتورة تسليم لأي شحنة مسجلة في النظام بسهولة</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredInvoices.map((inv) => (
            <div
              key={inv.id}
              className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs hover:border-[#C5A059] transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >
              {/* Invoice Main Details */}
              <div className="flex items-start gap-3.5 flex-1">
                <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold shrink-0 mt-0.5 border border-[#C5A059]/30">
                  <FileText className="w-5 h-5" />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-black text-[#1A3668] dark:text-white" dir="ltr">
                      {inv.invoiceNumber}
                    </span>
                    {getPaymentBadge(inv.paymentStatus)}
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F4F6] dark:bg-[#0B132B] text-[#1A3668] dark:text-[#C5A059] border border-slate-200 dark:border-[#C5A059]/30">
                      {getMethodLabel(inv.paymentMethod)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-bold text-[#1A3668] dark:text-slate-200 flex-wrap">
                    <span>العميل: {inv.customerName}</span>
                    <span className="text-slate-300 dark:text-slate-600">•</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400" dir="ltr">{inv.customerPhone}</span>
                    <span className="text-slate-300 dark:text-slate-600">•</span>
                    <button
                      onClick={() => onOpenShipment(inv.trackingNumber, inv.customerPhone)}
                      className="text-[#C5A059] hover:underline font-mono"
                      dir="ltr"
                    >
                      {inv.trackingNumber}
                    </button>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                    <span className="flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-[#C5A059]" />
                      <span>المندوب: {inv.agentName}</span>
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-[#C5A059]" />
                      <span>{formatArabicDateShort(inv.deliveryDate)}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Financial Box */}
              <div className="flex items-center justify-between md:justify-end gap-6 w-full md:w-auto pt-3 md:pt-0 border-t md:border-t-0 border-slate-200 dark:border-[#C5A059]/20">
                <div className="text-right">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">المبلغ الإجمالي</div>
                  <div className="text-sm font-black text-[#1A3668] dark:text-white">
                    {inv.totalAmount.toLocaleString()} <span className="text-[10px]">ريال</span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 font-bold">
                    مدفوع: {inv.paidAmount.toLocaleString()}
                  </div>
                </div>

                {inv.remainingAmount > 0 ? (
                  <div className="text-right">
                    <div className="text-[10px] text-[#C5A059] font-bold">المتبقي</div>
                    <div className="text-sm font-black text-[#1A3668] dark:text-[#C5A059]">
                      {inv.remainingAmount.toLocaleString()} <span className="text-[10px]">ريال</span>
                    </div>
                  </div>
                ) : (
                  <div className="text-right">
                    <div className="text-[10px] text-[#C5A059] font-bold">الحساب</div>
                    <div className="text-xs font-black text-[#1A3668] dark:text-white">
                      خالٍ من الذمة
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onViewInvoice(inv)}
                    className="px-3 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer border border-[#C5A059]"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>عرض وطباعة</span>
                  </button>
                </div>
              </div>

            </div>
          ))}
        </div>
      )}

      {/* Select Shipment Modal to Issue Invoice */}
      {isSelectShipmentOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-lg bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-6 border border-slate-300 dark:border-[#C5A059]/30 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-300 dark:border-[#C5A059]/20">
              <h3 className="text-sm font-black text-[#1A3668] dark:text-white">
                اختر شحنة لإصدار فاتورة تسليم لها:
              </h3>
              <button
                onClick={() => setIsSelectShipmentOpen(false)}
                className="p-1 rounded-lg text-[#1A3668] dark:text-white hover:bg-white dark:hover:bg-[#0B132B] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2">
              {shipments.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setIsSelectShipmentOpen(false);
                    onCreateInvoiceForShipment(s);
                  }}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-[#C5A059]/30 hover:border-[#C5A059] bg-white dark:bg-[#0B132B] text-right text-xs transition-all flex items-center justify-between cursor-pointer shadow-xs"
                >
                  <div>
                    <div className="font-mono font-bold text-[#1A3668] dark:text-[#C5A059]" dir="ltr">
                      {s.trackingNumber}
                    </div>
                    <div className="font-bold text-[#1A3668] dark:text-white mt-0.5">
                      {s.clientName} ({s.phone})
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                      المرحلة: {s.currentStage}
                    </div>
                  </div>
                  <div className="text-left">
                    <span className="text-[11px] font-bold text-[#1A3668] dark:text-[#C5A059] px-2.5 py-1 rounded-lg bg-[#C5A059]/20 border border-[#C5A059]/30">
                      إصدار فاتورة ←
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}

    </div>
  );
};
