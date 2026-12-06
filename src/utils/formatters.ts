import { Shipment, ShipmentStage } from '../types';

export function maskPhone(phone: string): string {
  if (!phone) return '';
  const clean = phone.trim();
  if (clean.length <= 4) return '****';
  const start = clean.slice(0, 3);
  const end = clean.slice(-3);
  return `${start}****${end}`;
}

export function maskCustomerName(name: string): string {
  if (!name) return 'عميل محترم';
  const parts = name.trim().split(' ');
  if (parts.length === 1) {
    const single = parts[0];
    return single.length > 2 ? `${single[0]}***${single[single.length - 1]}` : `${single}***`;
  }
  return parts
    .map((p, idx) => {
      if (idx === 0) return p;
      return p.length > 1 ? `${p[0]}***` : '***';
    })
    .join(' ');
}

/**
 * Robust date parser supporting WebKit (Safari / iOS) quirks:
 * Normalizes space separators to 'T', replaces slashes with dashes,
 * and handles ISO strings and numeric timestamps safely without returning NaN.
 */
export function safeParseDate(dateInput?: string | number | Date | null): Date | null {
  if (!dateInput) return null;
  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return isNaN(d.getTime()) ? null : d;
  }
  const str = String(dateInput).trim();
  if (!str) return null;

  // Try direct parse first
  let parsed = new Date(str);
  if (!isNaN(parsed.getTime())) return parsed;

  // iOS Safari / WebKit fix: replace slashes with dashes and space with 'T'
  // e.g., "2026/10/25 14:30:00" -> "2026-10-25T14:30:00"
  const normalized = str.replace(/\//g, '-').replace(' ', 'T');
  parsed = new Date(normalized);
  if (!isNaN(parsed.getTime())) return parsed;

  return null;
}

export function formatArabicDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  try {
    const date = safeParseDate(dateStr);
    if (!date) return dateStr;

    const months = [
      'يناير', 'فبراير', 'مارس', 'إبريل', 'مايو', 'يونيو',
      'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
    ];

    const day = date.getDate();
    const month = months[date.getMonth()];
    const year = date.getFullYear();

    let hours = date.getHours();
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'م' : 'ص';
    hours = hours % 12 || 12;

    return `${day} ${month} ${year} — ${hours}:${minutes} ${ampm}`;
  } catch {
    return dateStr;
  }
}

export function formatArabicDateShort(dateStr?: string | null): string {
  if (!dateStr) return '—';
  try {
    const date = safeParseDate(dateStr);
    if (!date) return dateStr;

    const months = [
      'يناير', 'فبراير', 'مارس', 'إبريل', 'مايو', 'يونيو',
      'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
    ];

    const day = date.getDate();
    const month = months[date.getMonth()];
    const year = date.getFullYear();

    return `${day} ${month} ${year}`;
  } catch {
    return dateStr;
  }
}

export function formatTimeAgoArabic(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const date = safeParseDate(dateStr);
    if (!date) return '';
    const now = new Date();
    const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffSec < 60) return 'الآن';
    if (diffSec < 3600) {
      const mins = Math.floor(diffSec / 60);
      return `منذ ${mins} ${mins === 1 ? 'دقيقة' : mins === 2 ? 'دقيقتين' : mins <= 10 ? 'دقائق' : 'دقيقة'}`;
    }
    if (diffSec < 86400) {
      const hours = Math.floor(diffSec / 3600);
      return `منذ ${hours} ${hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتين' : hours <= 10 ? 'ساعات' : 'ساعة'}`;
    }
    const days = Math.floor(diffSec / 86400);
    return `منذ ${days} ${days === 1 ? 'يوم' : days === 2 ? 'يومين' : days <= 10 ? 'أيام' : 'يوم'}`;
  } catch {
    return '';
  }
}

/**
 * Calculates dynamic shipment progress percentage based on completed stages
 * and elapsed time in the current active stage.
 */
export function calculateShipmentProgress(shipment: Shipment): number {
  if (!shipment.stages || shipment.stages.length === 0) return 0;
  if (shipment.status === 'completed') return 100;

  const totalStages = shipment.stages.length;
  let completedCount = 0;
  let currentStageFraction = 0;

  for (const stage of shipment.stages) {
    if (stage.status === 'completed') {
      completedCount++;
    } else if (stage.status === 'current' || stage.status === 'delayed' || stage.status === 'paused') {
      if (stage.startedAt && stage.estimatedAt) {
        const startDate = safeParseDate(stage.startedAt);
        const endDate = safeParseDate(stage.estimatedAt);
        const start = startDate ? startDate.getTime() : 0;
        const end = endDate ? endDate.getTime() : 0;
        const now = Date.now();

        if (end > start && start > 0) {
          const elapsed = Math.max(0, now - start);
          const total = end - start;
          // Fraction between 0.1 and 0.85 so active stage always looks dynamic and progressing
          currentStageFraction = Math.min(0.85, Math.max(0.15, elapsed / total));
        } else {
          currentStageFraction = 0.5;
        }
      } else {
        currentStageFraction = 0.35;
      }
      break;
    }
  }

  const rawPercent = ((completedCount + currentStageFraction) / totalStages) * 100;
  return Math.min(99, Math.max(5, Math.round(rawPercent)));
}

/**
 * Status color & label helper
 */
export function getStatusDetails(status: Shipment['status']) {
  switch (status) {
    case 'completed':
      return {
        label: 'مكتملة ومُسلّمة',
        badgeClass: 'bg-[#C5A059]/15 text-[#1A3668] border-[#C5A059]/40',
        dotClass: 'bg-[#C5A059]',
      };
    case 'delayed':
      return {
        label: 'يوجد تأخير لوجستي',
        badgeClass: 'bg-[#C5A059]/20 text-[#1A3668] border-[#C5A059]/50',
        dotClass: 'bg-[#C5A059] animate-pulse',
      };
    case 'paused':
      return {
        label: 'متوقفة مؤقتاً',
        badgeClass: 'bg-[#1A3668]/10 text-[#1A3668] border-[#1A3668]/20',
        dotClass: 'bg-[#1A3668]',
      };
    case 'current':
    default:
      return {
        label: 'قيد التتبع والتقدم',
        badgeClass: 'bg-[#1A3668]/10 text-[#1A3668] border-[#1A3668]/20',
        dotClass: 'bg-[#C5A059] animate-ping',
      };
  }
}
