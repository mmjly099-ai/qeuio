import { describe, it, expect } from 'vitest';
import { manuallyAdvanceShipmentStage, evaluateShipmentStatus } from '../src/utils/stageEngine';
import { maskPhone, maskCustomerName, formatArabicDate } from '../src/utils/formatters';
import { Shipment, ShipmentStage } from '../src/types';

const createStage = (
  num: number,
  name: string,
  status: 'completed' | 'current' | 'pending',
  startedAt: string | null = null,
  completedAt: string | null = null
): ShipmentStage => ({
  stageNumber: num,
  stageName: name,
  icon: 'Package',
  status,
  description: `وصف المرحلة ${name}`,
  startedAt,
  completedAt,
  estimatedAt: null,
  location: 'صنعاء، اليمن',
  durationDays: 2,
});

const mockShipment: Shipment = {
  id: 'test-shipment-1',
  trackingNumber: 'TS-2026-9901',
  customerId: 'cust-1',
  customerName: 'محمد أحمد الجبلي',
  phone: '771234567',
  origin: 'تركيا',
  destination: 'صنعاء',
  currentLocation: 'مستودع صنعاء',
  currentStageNumber: 2,
  currentStage: 'تم استلام الشحنة في مستودع بلد المصدر',
  status: 'current',
  piecesCount: 3,
  notes: 'ملابس واكسسوارات',
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-01T10:00:00.000Z',
  estimatedDelivery: '2026-03-15T10:00:00.000Z',
  controlMode: 'manual',
  stages: [
    createStage(1, 'تم استلام الطلب وتجهيزه', 'completed', '2026-03-01T10:00:00.000Z', '2026-03-02T10:00:00.000Z'),
    createStage(2, 'تم استلام الشحنة في مستودع بلد المصدر', 'current', '2026-03-02T10:00:00.000Z', null),
    createStage(3, 'تمت مغادرة بلد المصدر عبر الشحن الجوي', 'pending'),
    createStage(4, 'وصلت إلى مطار العبور (الترانزيت)', 'pending'),
    createStage(5, 'غادرت محطة الترانزيت متجهة إلى مطار الوصول', 'pending'),
    createStage(6, 'وصلت إلى مطار الوصول (اليمن)', 'pending'),
    createStage(7, 'بدأت إجراءات التخليص الجمركي والفحص', 'pending'),
    createStage(8, 'جاهزة للاستلام والتوصيل للعميل', 'pending'),
  ],
  additionalCustomers: [
    {
      id: 'cust-2',
      name: 'عبدالله يحيى',
      phone: '772345678',
      packageDetails: 'أحذية رياضية',
      itemsCount: 1,
      currentStageNumber: 2,
      currentStage: 'تم استلام الشحنة في مستودع بلد المصدر',
      status: 'current',
      isDelivered: false,
    },
  ],
};

describe('Shipment Stage Engine & Manual Updates', () => {
  it('advances stages accurately and marks previous stages as completed', () => {
    const result = manuallyAdvanceShipmentStage(mockShipment, 4, 'مدير النظام', false, true);

    expect(result.hasChanged).toBe(true);
    expect(result.updatedShipment.currentStageNumber).toBe(4);
    expect(result.updatedShipment.status).toBe('current');

    // Stages 1, 2, 3 should now be completed
    const stage1 = result.updatedShipment.stages.find((s) => s.stageNumber === 1);
    const stage2 = result.updatedShipment.stages.find((s) => s.stageNumber === 2);
    const stage3 = result.updatedShipment.stages.find((s) => s.stageNumber === 3);
    const stage4 = result.updatedShipment.stages.find((s) => s.stageNumber === 4);
    const stage5 = result.updatedShipment.stages.find((s) => s.stageNumber === 5);

    expect(stage1?.status).toBe('completed');
    expect(stage2?.status).toBe('completed');
    expect(stage3?.status).toBe('completed');
    expect(stage4?.status).toBe('current');
    expect(stage5?.status).toBe('pending');

    // Consolidated customers should be synchronized when syncAllCustomers is true
    expect(result.updatedShipment.additionalCustomers?.[0].currentStageNumber).toBe(4);
  });

  it('marks shipment and all stages completed on final delivery', () => {
    const result = manuallyAdvanceShipmentStage(mockShipment, 8, 'مدير التوصيل', true, true, 'completed');

    expect(result.hasChanged).toBe(true);
    expect(result.updatedShipment.currentStageNumber).toBe(8);
    expect(result.updatedShipment.status).toBe('completed');

    const stage8 = result.updatedShipment.stages.find((s) => s.stageNumber === 8);
    expect(stage8?.status).toBe('completed');
    expect(result.updatedShipment.additionalCustomers?.[0].isDelivered).toBe(true);
  });

  it('respects manual controlMode without automatic changes', () => {
    const result = evaluateShipmentStatus(mockShipment, undefined, Date.now() + 1000 * 60 * 60 * 24 * 30);
    // When manual, it should never advance automatically
    expect(result.hasChanged).toBe(false);
    expect(result.updatedShipment.currentStageNumber).toBe(2);
  });

  it('sets status to paused when controlMode is paused', () => {
    const pausedShipment: Shipment = {
      ...mockShipment,
      controlMode: 'paused',
      status: 'current',
    };
    const result = evaluateShipmentStatus(pausedShipment);
    expect(result.hasChanged).toBe(true);
    expect(result.updatedShipment.status).toBe('paused');
  });
});

describe('Customer Privacy & Formatting Utilities', () => {
  it('masks phone numbers for privacy', () => {
    expect(maskPhone('771234567')).toBe('771****567');
    expect(maskPhone('0501234567')).toBe('050****567');
    expect(maskPhone('123')).toBe('****');
  });

  it('masks customer names properly', () => {
    const masked = maskCustomerName('محمد أحمد علي');
    expect(masked).toContain('محمد');
    expect(masked).toContain('***');
  });

  it('formats Arabic date correctly', () => {
    const formatted = formatArabicDate('2026-03-15T14:30:00.000Z');
    expect(formatted).toContain('2026');
    expect(formatted).toContain('مارس');
  });
});
