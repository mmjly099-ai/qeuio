import React, { useState, useEffect } from 'react';
import {
  User,
  X,
  Phone,
  MapPin,
  Calendar,
  Package,
  FileText,
  CreditCard,
  CheckCircle2,
  Clock,
  AlertCircle,
  ExternalLink,
  ShieldCheck,
  DollarSign,
  Plus,
  Printer,
  Share2,
  ShoppingBag,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Customer, DeliveryInvoice, Shipment } from '../../types';
import { TrackingAPI } from '../../services/api';
import { formatArabicDate, formatArabicDateShort } from '../../utils/formatters';

interface CustomerRecordModalProps {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onViewInvoice: (invoice: DeliveryInvoice) => void;
  onCreateInvoiceForShipment: (shipment: Shipment, targetCustomer?: any) => void;
  onOpenShipment: (trackingNumber: string, phone: string) => void;
}

export const CustomerRecordModal: React.FC<CustomerRecordModalProps> = ({
  customer,
  isOpen,
  onClose,
  onViewInvoice,
  onCreateInvoiceForShipment,
  onOpenShipment,
}) => {
  const [invoices, setInvoices] = useState<DeliveryInvoice[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'invoices' | 'shipments'>('invoices');

  useEffect(() => {
    if (!customer) return;
    setIsLoading(true);
    TrackingAPI.getCustomerDetails(customer.id)
      .then((res) => {
        if (res) {
          setInvoices(res.invoices || []);
          setShipments(res.shipments || []);
        }
      })
      .catch(console.error)
      .finally(() => setIsLoading(false));
  }, [customer]);

  if (!isOpen || !customer) return null;

  const totalBilled = invoices.reduce((sum, i) => sum + (i.totalAmount || 0), 0);
  const totalPaid = invoices.reduce((sum, i) => sum + (i.paidAmount || 0), 0);
  const totalRemaining = invoices.reduce((sum, i) => sum + (i.remainingAmount || 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#1A3668]/70 backdrop-blur-xs overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-3xl bg-[#F3F4F6] rounded-3xl shadow-2xl border border-slate-300 overflow-hidden my-auto max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-5 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30 shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black text-lg shadow-xs">
              <User className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-black text-white">{customer.name}</h2>
              <div className="flex items-center gap-2 text-xs text-[#C5A059] mt-0.5">
                <span className="font-mono font-bold" dir="ltr">{customer.phone}</span>
                <span>•</span>
                <span className="text-slate-300">ملف العميل الموحد والعمليات المالية</span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 flex-1 max-h-[82dvh] overflow-y-auto text-[#1A3668]">
          
          {/* Customer Profile Cards & Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-white border border-slate-300 shadow-xs">
              <div className="text-[10px] text-slate-500 font-bold">إجمالي الشحنات</div>
              <div className="text-lg font-black text-[#1A3668] mt-1">
                {shipments.length || customer.totalShipments || 1} <span className="text-[10px] text-slate-400">شحنة</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-slate-300 shadow-xs">
              <div className="text-[10px] text-slate-500 font-bold">إجمالي الفواتير</div>
              <div className="text-lg font-black text-[#1A3668] mt-1">
                {invoices.length} <span className="text-[10px] text-slate-400">فاتورة</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-slate-300 shadow-xs">
              <div className="text-[10px] text-slate-500 font-bold">المبالغ المسددة</div>
              <div className="text-lg font-black text-[#1A3668] mt-1">
                {totalPaid.toLocaleString()} <span className="text-[10px] text-slate-400">ريال</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-slate-300 shadow-xs">
              <div className="text-[10px] text-slate-500 font-bold">المتبقي المطلوب</div>
              <div className="text-lg font-black text-[#C5A059] mt-1">
                {totalRemaining.toLocaleString()} <span className="text-[10px] text-slate-400">ريال</span>
              </div>
            </div>
          </div>

          {/* Customer Meta Details */}
          <div className="p-4 rounded-2xl bg-white border border-slate-300 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
            <div className="flex items-center gap-1.5 text-slate-700">
              <Phone className="w-3.5 h-3.5 text-[#C5A059]" />
              <span className="font-bold">رقم الهاتف الأساسي:</span>
              <span className="font-mono font-black text-[#1A3668]" dir="ltr">{customer.phone}</span>
            </div>

            {(customer.orderLocation || customer.address) && (
              <div className="flex items-center gap-1.5 text-slate-700">
                <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
                <span className="font-bold">موقع الطلب والتسليم:</span>
                <span className="font-black text-[#1A3668]">{customer.orderLocation || customer.address}</span>
              </div>
            )}

            {customer.shipmentSource && (
              <div className="flex items-center gap-1.5 text-slate-700">
                <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
                <span className="font-bold">المصدر / المتجر:</span>
                <span className="font-black text-[#1A3668] bg-[#C5A059]/20 px-2 py-0.5 rounded-md border border-[#C5A059]/30">
                  {customer.shipmentSource}
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-slate-500 text-[11px] font-medium">
              <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>تاريخ التسجيل: {formatArabicDateShort(customer.createdAt)}</span>
            </div>
          </div>

          {/* Tabs: Invoices vs Shipments */}
          <div className="flex items-center gap-2 border-b border-slate-300 pb-2">
            <button
              onClick={() => setActiveTab('invoices')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'invoices'
                  ? 'bg-[#1A3668] text-white shadow-xs border border-[#C5A059]'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-[#F3F4F6]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>فواتير التسليم المسجلة ({invoices.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('shipments')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'shipments'
                  ? 'bg-[#1A3668] text-white shadow-xs border border-[#C5A059]'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-[#F3F4F6]'
              }`}
            >
              <Package className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>كافة الشحنات والطلبات ({shipments.length})</span>
            </button>
          </div>

          {/* TAB 1: Invoices */}
          {activeTab === 'invoices' && (
            <div className="space-y-3">
              {isLoading ? (
                <div className="p-8 text-center text-xs text-slate-500 font-bold">جارٍ تحميل الفواتير...</div>
              ) : invoices.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-300 text-center space-y-2 shadow-xs">
                  <FileText className="w-8 h-8 text-[#C5A059] mx-auto" />
                  <p className="text-xs font-bold text-[#1A3668]">
                    لا توجد فواتير تسليم مسجلة لهذا العميل حتى الآن.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    يمكنك إصدار فاتورة تسليم عند تسليم أي من شحنات العميل.
                  </p>
                </div>
              ) : (
                invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-4 rounded-2xl bg-white border border-slate-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-black text-[#1A3668]" dir="ltr">
                          {inv.invoiceNumber}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668] text-[#C5A059]">
                          {inv.paymentStatus === 'paid' ? 'مدفوعة بالكامل' : inv.paymentStatus === 'partial' ? 'مدفوعة جزئياً' : 'غير مدفوعة'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 font-medium">
                        الشحنة: <span className="font-mono font-bold text-[#1A3668]" dir="ltr">{inv.trackingNumber}</span> • المندوب: {inv.agentName}
                      </div>
                      <div className="text-[11px] text-slate-500 font-medium">
                        تاريخ التسليم: {formatArabicDate(inv.deliveryDate)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200">
                      <div className="text-right">
                        <div className="text-xs font-black text-[#1A3668]">
                          {inv.totalAmount.toLocaleString()} ريال
                        </div>
                        <div className="text-[10px] text-slate-500">
                          المتبقي: {inv.remainingAmount.toLocaleString()} ريال
                        </div>
                      </div>

                      <button
                        onClick={() => onViewInvoice(inv)}
                        className="px-3.5 py-1.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer border border-[#C5A059]"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>عرض الفاتورة</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 2: Shipments */}
          {activeTab === 'shipments' && (
            <div className="space-y-3">
              {shipments.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-300 text-center text-xs text-slate-500 font-bold shadow-xs">
                  لا توجد شحنات مرتبطة بهذا العميل حالياً.
                </div>
              ) : (
                shipments.map((s) => {
                  const hasInvoice = invoices.some((inv) => inv.shipmentId === s.id || inv.trackingNumber === s.trackingNumber);
                  return (
                    <div
                      key={s.id}
                      className="p-4 rounded-2xl bg-white border border-slate-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-black text-[#1A3668]" dir="ltr">
                            {s.trackingNumber}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668] text-[#C5A059]">
                            {s.currentStage}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 font-medium">
                          من {s.origin} إلى {s.destination} • الحالة: {s.status === 'completed' ? 'مكتملة' : 'قيد المعالجة'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                        <button
                          onClick={() => onOpenShipment(s.trackingNumber, customer.phone)}
                          className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F3F4F6] text-[#1A3668] text-xs font-bold transition-all cursor-pointer"
                        >
                          تتبع الشحنة
                        </button>

                        {!hasInvoice && (
                          <button
                            onClick={() => onCreateInvoiceForShipment(s, customer)}
                            className="px-3 py-1.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold transition-all flex items-center gap-1 shadow-xs cursor-pointer border border-[#C5A059]"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                            <span>إصدار فاتورة</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white border-t border-slate-300 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 border border-slate-300 text-[#1A3668] text-xs font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </motion.div>
    </div>
  );
};
