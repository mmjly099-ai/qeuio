import { relations } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// Authenticated admin users linked by Firebase Auth UID
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('admin'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// Master shipments table with indexed normalized tracking/phone columns + full JSONB payload
export const shipments = pgTable(
  'shipments',
  {
    id: text('id').primaryKey(),
    trackingNumber: text('tracking_number').notNull(),
    trackingNumberClean: text('tracking_number_clean').notNull(),
    customerId: text('customer_id'),
    customerName: text('customer_name').notNull(),
    phone: text('phone').notNull(),
    phoneClean: text('phone_clean').notNull(),
    status: text('status').notNull().default('current'),
    currentStageNumber: integer('current_stage_number').notNull().default(1),
    currentStage: text('current_stage').notNull().default(''),
    origin: text('origin').notNull().default(''),
    destination: text('destination').notNull().default(''),
    syncVersion: integer('sync_version').notNull().default(1),
    payload: jsonb('payload').$type<Record<string, any>>().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_shipments_tracking_clean').on(table.trackingNumberClean),
    index('idx_shipments_phone_clean').on(table.phoneClean),
    index('idx_shipments_updated_at').on(table.updatedAt),
  ]
);

// Shipment timeline events linked to shipments
export const shipmentEvents = pgTable(
  'shipment_events',
  {
    id: text('id').primaryKey(),
    shipmentId: text('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    payload: jsonb('payload').$type<Record<string, any>>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_shipment_events_shipment_id').on(table.shipmentId)]
);

// Customer directory
export const customers = pgTable(
  'customers',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    phoneClean: text('phone_clean').notNull(),
    payload: jsonb('payload').$type<Record<string, any>>().notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_customers_phone_clean').on(table.phoneClean)]
);

// Structured key-value JSONB store for settings, notifications, invoices, agents, loyalty & tombstones
export const appState = pgTable('app_state', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<any>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const shipmentsRelations = relations(shipments, ({ many }) => ({
  events: many(shipmentEvents),
}));

export const shipmentEventsRelations = relations(shipmentEvents, ({ one }) => ({
  shipment: one(shipments, {
    fields: [shipmentEvents.shipmentId],
    references: [shipments.id],
  }),
}));
