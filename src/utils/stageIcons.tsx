import React from 'react';
import {
  Package,
  Plane,
  PlaneLanding,
  ShieldCheck,
  Building2,
  Truck,
  Boxes,
  Bike,
  Ship,
  Anchor,
  Warehouse,
  CheckCircle2,
  Check,
  MapPin,
  Clock,
  FileCheck,
  Navigation,
  Sparkles,
  LucideIcon,
} from 'lucide-react';

/**
 * Mapping of stage icon names to Lucide Icon components.
 */
export const STAGE_ICON_MAP: Record<string, LucideIcon> = {
  Package,
  Plane,
  PlaneLanding,
  ShieldCheck,
  Building2,
  Truck,
  Boxes,
  Bike,
  Ship,
  Anchor,
  Warehouse,
  CheckCircle2,
  Check,
  MapPin,
  Clock,
  FileCheck,
  Navigation,
  Sparkles,
};

/**
 * Emojis corresponding to the 8 standard stages
 */
export const STAGE_EMOJIS: Record<number, string> = {
  1: '📦',
  2: '✈️',
  3: '🛬',
  4: '🛡️',
  5: '🏢',
  6: '🚛',
  7: '📦',
  8: '🛵',
};

/**
 * Fallback icons based on stage number if iconName is not found
 */
export const STAGE_DEFAULT_ICONS_BY_NUMBER: Record<number, LucideIcon> = {
  1: Package,
  2: Plane,
  3: PlaneLanding,
  4: ShieldCheck,
  5: Building2,
  6: Truck,
  7: Boxes,
  8: Bike,
};

/**
 * Get the Lucide icon component dynamically with safe fallbacks
 */
export function getStageIconComponent(iconName?: string, stageNumber?: number): LucideIcon {
  if (iconName && STAGE_ICON_MAP[iconName]) {
    return STAGE_ICON_MAP[iconName];
  }
  if (stageNumber && STAGE_DEFAULT_ICONS_BY_NUMBER[stageNumber]) {
    return STAGE_DEFAULT_ICONS_BY_NUMBER[stageNumber];
  }
  return Package;
}

/**
 * Get dynamic stage emoji
 */
export function getStageEmoji(stageNumber: number, iconName?: string): string {
  if (STAGE_EMOJIS[stageNumber]) {
    return STAGE_EMOJIS[stageNumber];
  }
  if (iconName === 'Ship') return '🚢';
  if (iconName === 'Truck') return '🚛';
  if (iconName === 'Plane') return '✈️';
  return '📍';
}

/**
 * Available icons for administrative selection and display
 */
export const AVAILABLE_STAGE_ICONS = [
  { name: 'Package', label: 'طرد / تجهيز', icon: Package, emoji: '📦' },
  { name: 'Plane', label: 'طيران خارجي', icon: Plane, emoji: '✈️' },
  { name: 'PlaneLanding', label: 'هبوط جوي / ترانزيت', icon: PlaneLanding, emoji: '🛬' },
  { name: 'Ship', label: 'شحن بحري', icon: Ship, emoji: '🚢' },
  { name: 'Anchor', label: 'ميناء بحري', icon: Anchor, emoji: '⚓' },
  { name: 'ShieldCheck', label: 'جمارك / فحص', icon: ShieldCheck, emoji: '🛡️' },
  { name: 'Building2', label: 'مستودع إقليمي', icon: Building2, emoji: '🏢' },
  { name: 'Warehouse', label: 'مركز تخزين', icon: Warehouse, emoji: '🏬' },
  { name: 'Truck', label: 'شحن بري / حدودي', icon: Truck, emoji: '🚛' },
  { name: 'Boxes', label: 'فرز وتوزيع', icon: Boxes, emoji: '📦' },
  { name: 'Bike', label: 'توصيل مندوب', icon: Bike, emoji: '🛵' },
  { name: 'CheckCircle2', label: 'تسليم مكتمل', icon: CheckCircle2, emoji: '✅' },
];
