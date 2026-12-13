import React, { useState, useEffect } from 'react';
import {
  User,
  X,
  Phone,
  MapPin,
  Calendar,
  Package,
  ShoppingBag,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Customer, Shipment } from '../../types';
import { TrackingAPI } from '../../services/api';
import { formatArabicDateShort } from '../../utils/formatters';

interface CustomerRecordModalProps {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenShipment: (trackingNumber: string, phone: string) => void;
}

export const CustomerRecordModal: React.FC<CustomerRecordModalProps> = ({
  customer,
  isOpen,
  onClose,
  onOpenShipment,
}) => {
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!customer) return;
    setIsLoading(true);
    TrackingAPI.getCustomerDetails(customer.id)
      .then((res) => {
        if (res) {
          setShipments(res.shipments || []);
        }
      })
      .catch(console.error)
      .finally(() => setIsLoading(false));
  }, [customer]);

  if (!isOpen || !customer) return null;

  const cleanCustomerPhone = (customer.phone || '').replace(/[^0-9]/g, '');

  const computedTotals = shipments.reduce(
    (acc, s) => {
      const subMatch = s.additionalCustomers?.find(
        (c) => (c.phone || '').replace(/[^0-9]/g, '') === cleanCustomerPhone && cleanCustomerPhone !== ''
      );
      if (subMatch) {
        acc.total += Number(subMatch.totalAmount || 0);
        acc.paid += Number(subMatch.paidAmount || 0);
        acc.remaining += Number(subMatch.remainingAmount || 0);
      } else {
        acc.total += Number(s.totalAmount || 0);
        acc.paid += Number(s.paidAmount || 0);
        acc.remaining += Number(s.remainingAmount || 0);
      }
      return acc;
    },
    { total: 0, paid: 0, remaining: 0 }
  );

  const totalAmount = computedTotals.total || Number(customer.totalAmount || 0);
  const totalPaid = computedTotals.paid || Number(customer.totalPaid || 0);
  const totalRemaining = computedTotals.remaining || Number(customer.totalRemaining || 0);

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
                <span className="text-slate-300">ملف العميل الموحد والسجل المالي</span>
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
              <div className="text-[10px] text-slate-500 font-bold">إجمالي الطلبات</div>
              <div className="text-lg font-black text-[#1A3668] mt-1">
                {totalAmount.toLocaleString()} <span className="text-[10px] text-slate-400">ريال</span>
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

          {/* Shipments Header */}
          <div className="flex items-center gap-2 border-b border-slate-300 pb-2">
            <div className="px-4 py-2 rounded-xl text-xs font-black bg-[#1A3668] text-white shadow-xs border border-[#C5A059] flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>كافة الشحنات والطلبات ({shipments.length})</span>
            </div>
          </div>

          {/* Shipments List */}
          <div className="space-y-3">
            {isLoading ? (
              <div className="p-8 text-center text-xs text-slate-500 font-bold">جارٍ تحميل الشحنات...</div>
            ) : shipments.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white border border-slate-300 text-center text-xs text-slate-500 font-bold shadow-xs">
                لا توجد شحنات مرتبطة بهذا العميل حالياً.
              </div>
            ) : (
              shipments.map((s, sIdx) => (
                <div
                  key={`cust-rec-ship-${s.id || 'ship'}-${sIdx}`}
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
                  </div>
                </div>
              ))
            )}
          </div>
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
