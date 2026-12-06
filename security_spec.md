# Security Specification — Darp Consolidated Shipments & Firestore Rules

## 1. Data Invariants
1. **Master-Child Order Integrity**: Every `ShipmentOrder` inside a consolidated `Shipment` is linked to a single `shipmentId`, `masterTrackingNumber`, unique `orderId`, `orderNumber`, and owning `customerId` + `customerPhone`.
2. **Strict PII & Order Isolation (Split Public Collections)**: Unauthenticated or non-admin clients MUST NEVER perform blanket reads/lists on `/shipments`, `/customers`, `/invoices`, `/notifications`, `/points_ledger`, `/redemptions`, `/referrals`, `/audit_logs`, `/public_tracking`, or `/public_phone_tracking`.
3. **Exact-Get SHA-256 Lookup Records**: Customers resolve their own shipments via `/api/track` / `/api/track/by-phone` or exact-`getDoc` on `/public_tracking/{lookupId}` and `/public_phone_tracking/{phoneKey}` keyed by SHA-256 hashes of tracking + normalized phone, where documents strictly exclude `additionalCustomers`, `notes`, and sibling orders (`orders.size() <= 1`).
4. **Immutable Audit Trail**: Documents in `/audit_logs` are append-only (`create` only by verified Admin; `update` and `delete` strictly forbidden).
5. **Notification Idempotency & Scoping**: Every notification carries `notificationKey`, `shipmentId`, `targetCustomerId`, `orderId`, `deliveryStatus`, and bounded string lengths.
6. **Path ID Hardening**: All single-document operations enforce `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, length 1..128) to prevent path poisoning or 1MB ID payloads.
7. **Verified Admin Bootstrap**: Admin identity requires `request.auth != null && request.auth.token.email_verified == true` matching either `/admins/$(request.auth.uid)` or the verified bootstrap admin email (`mmjly099@gmail.com`).

## 2. "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Shipment Read**: Unauthenticated client `getDoc(doc(db, 'shipments', 'ship-1'))` -> DENIED (blocks PII & sibling customer exposure).
2. **Unauthenticated Blanket Shipment / Lookup List**: Unauthenticated `getDocs(collection(db, 'shipments'))`, `getDocs(collection(db, 'public_tracking'))`, or `getDocs(collection(db, 'public_phone_tracking'))` -> DENIED.
3. **Unauthenticated Customer PII Read**: Unauthenticated `getDoc(doc(db, 'customers', 'cust-1'))` -> DENIED.
4. **Non-Admin Customer Directory Scrape**: Signed-in non-owner user `getDocs(collection(db, 'customers'))` -> DENIED.
5. **Unverified Email Admin Spoof**: Signed-in user with `email: 'mmjly099@gmail.com'` and `email_verified: false` trying to write `/shipments/ship-1` -> DENIED.
6. **Shadow Field Injection on Public Lookup Write**: Non-admin or admin writing `/public_tracking/{lookupId}` containing `shipment.additionalCustomers`, `shipment.notes`, or extra shadow keys (`isSuperAdmin`) -> DENIED.
7. **ID Poisoning (>128 chars or invalid chars)**: Write to `/shipments/${'a'.repeat(200)}` or `/public_tracking/bad$id` -> DENIED.
8. **Type Poisoning on Shipment Status**: Write to `/shipments/ship-1` with `status: 'hacked'` or `currentStageNumber: 'five'` -> DENIED.
9. **Audit Log Tampering**: Verified admin attempting `updateDoc` or `deleteDoc` on `/audit_logs/log-1` -> DENIED (immutable).
10. **Cross-Customer Invoice Read**: Non-admin user reading another user's `/invoices/inv-other` -> DENIED.
11. **Non-Admin Loyalty Ledger Forgery**: Non-admin user creating `/points_ledger/fake-1` to grant free points -> DENIED.
12. **Tombstone/Config Tampering**: Non-admin user writing `/settings/store_config` or `/settings/tombstones` -> DENIED.
