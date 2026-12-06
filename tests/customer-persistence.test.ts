import { describe, it, expect, beforeEach } from 'vitest';
import { cleanPhoneNumber, isPhoneMatching } from '../src/services/api';
import { Customer, Shipment } from '../src/types';

describe('Customer Management and Persistence Logic', () => {
  it('correctly normalizes diverse customer phone inputs', () => {
    expect(cleanPhoneNumber('777123456')).toBe('777123456');
    expect(cleanPhoneNumber('0777123456')).toBe('777123456');
    expect(cleanPhoneNumber('+967 777 123 456')).toBe('777123456');
    expect(cleanPhoneNumber('00967777123456')).toBe('777123456');
    expect(cleanPhoneNumber('٠٧٧٧١٢٣٤٥٦')).toBe('777123456');
  });

  it('matches customer records across different phone representations', () => {
    expect(isPhoneMatching('777123456', '+967 777 123 456')).toBe(true);
    expect(isPhoneMatching('0777123456', '777123456')).toBe(true);
    expect(isPhoneMatching('٠٧٧٧١٢٣٤٥٦', '777123456')).toBe(true);
    expect(isPhoneMatching('777123456', '770000000')).toBe(false);
  });

  it('correctly constructs customer from new addition payload', () => {
    const rawPhone = '+967-771-888-999';
    const cleanDigits = rawPhone.replace(/\D/g, '');
    const newCustomer: Customer = {
      id: `cust-${cleanDigits.slice(-6)}`,
      name: 'صالح اليافعي',
      phone: rawPhone,
      address: 'صنعاء، شارع الستين',
      notes: 'عميل جديد دائم',
      createdAt: '2026-03-29T10:00:00.000Z',
      totalShipments: 0,
      totalAmount: 0,
      totalPaid: 0,
      totalRemaining: 0,
    };

    expect(newCustomer.id).toBe('cust-888999');
    expect(newCustomer.name).toBe('صالح اليافعي');
    expect(cleanPhoneNumber(newCustomer.phone)).toBe('771888999');
  });

  it('aggregates customers from shipment primary and consolidated sub-customers', () => {
    const mockShipment: Shipment = {
      id: 'ship-test-101',
      customerId: 'cust-test-101',
      trackingNumber: 'TS-2026-TEST',
      customerName: 'فارس الشميري',
      phone: '773111222',
      origin: 'الصين',
      destination: 'عدن',
      currentLocation: 'مستودع عدن',
      currentStageNumber: 2,
      currentStage: 'في المستودع',
      status: 'current',
      piecesCount: 2,
      notes: '',
      createdAt: '2026-03-29T10:00:00.000Z',
      updatedAt: '2026-03-29T10:00:00.000Z',
      estimatedDelivery: '2026-04-10T10:00:00.000Z',
      controlMode: 'manual',
      stages: [],
      additionalCustomers: [
        {
          id: 'sub-cust-1',
          name: 'سمير عبده',
          phone: '774333444',
          packageDetails: 'هواتف ذكية',
          currentStageNumber: 2,
          currentStage: 'في المستودع',
          status: 'current',
          isDelivered: false,
        },
      ],
    };

    const customerMap = new Map<string, { name: string; phone: string }>();

    // Primary
    if (mockShipment.phone && mockShipment.customerName) {
      const clean = cleanPhoneNumber(mockShipment.phone);
      customerMap.set(clean, { name: mockShipment.customerName, phone: mockShipment.phone });
    }

    // Consolidated sub-customers
    mockShipment.additionalCustomers?.forEach((sub) => {
      const clean = cleanPhoneNumber(sub.phone);
      customerMap.set(clean, { name: sub.name, phone: sub.phone });
    });

    expect(customerMap.size).toBe(2);
    expect(customerMap.get('773111222')?.name).toBe('فارس الشميري');
    expect(customerMap.get('774333444')?.name).toBe('سمير عبده');
  });
});
