import firebaseConfig from '../../firebase-applet-config.json';

export const EXPECTED_MASTER_COLLECTION = 'shipments';

export interface FirestoreDatabaseVerification {
  matches: boolean;
  projectMatches: boolean;
  databaseIdMatches: boolean;
  expectedProjectId: string;
  actualProjectId: string;
  expectedDatabaseId: string;
  actualDatabaseId: string;
}

export interface ShipmentPathDiagnostic {
  operation: 'FirebaseStore.saveShipment' | 'TrackingAPI.verifyShipment';
  timestamp: string;
  collection: string;
  expectedCollection: typeof EXPECTED_MASTER_COLLECTION;
  pointsToShipmentsCollection: boolean;
  fullPath: string;
  candidatePaths: string[];
  mirroredCollections: string[];
  masterCollectionPath: string;
  databaseVerification: FirestoreDatabaseVerification;
  trackingNumber?: string;
  note?: string;
}

interface InspectableFirestore {
  _databaseId?: {
    projectId?: string;
    database?: string;
  };
  app?: {
    options?: {
      projectId?: string;
    };
  };
}

const recentDiagnostics: ShipmentPathDiagnostic[] = [];
let hasLoggedStartupVerification = false;

/**
 * Build canonical Cloud Firestore resource path:
 * `projects/{projectId}/databases/{databaseId}/documents/{collection}[/{docId}]`
 */
export function buildFullFirestoreResourcePath(
  collectionName: string,
  docId?: string,
  overrides?: { projectId?: string; databaseId?: string }
): string {
  const projectId = overrides?.projectId || String(firebaseConfig.projectId || '');
  const databaseId =
    overrides?.databaseId || String(firebaseConfig.firestoreDatabaseId || '(default)');
  const base = `projects/${projectId}/databases/${databaseId}/documents/${collectionName}`;
  return docId ? `${base}/${docId}` : base;
}

/**
 * Inspect an initialized Firestore instance and verify its Project ID and Database ID
 * match `firebase-applet-config.json`. Never logs API keys, tokens, or PII.
 */
export function verifyFirestoreDatabaseId(
  runtimeDb?: InspectableFirestore | unknown,
  options?: { silent?: boolean; forceLog?: boolean }
): FirestoreDatabaseVerification {
  const expectedProjectId = String(firebaseConfig.projectId || '');
  const expectedDatabaseId = String(firebaseConfig.firestoreDatabaseId || '(default)');

  const dbObj = runtimeDb as InspectableFirestore | undefined;
  const actualProjectId = String(
    dbObj?._databaseId?.projectId || dbObj?.app?.options?.projectId || expectedProjectId
  );
  const actualDatabaseId = String(dbObj?._databaseId?.database || expectedDatabaseId);

  const projectMatches = actualProjectId === expectedProjectId;
  const databaseIdMatches = actualDatabaseId === expectedDatabaseId;
  const matches = projectMatches && databaseIdMatches;

  const result: FirestoreDatabaseVerification = {
    matches,
    projectMatches,
    databaseIdMatches,
    expectedProjectId,
    actualProjectId,
    expectedDatabaseId,
    actualDatabaseId,
  };

  if (!options?.silent && (!hasLoggedStartupVerification || options?.forceLog || !matches)) {
    hasLoggedStartupVerification = true;
    const prefix = '[Firestore Diagnostics] Database ID check';
    if (matches) {
      console.info(
        `${prefix}: MATCH — projectId="${actualProjectId}", databaseId="${actualDatabaseId}" (matches firebase-applet-config.json)`
      );
    } else {
      console.error(`${prefix}: MISMATCH — expected vs runtime differ!`, result);
    }
  }

  return result;
}

/**
 * Log the full canonical Firestore path(s) used by `FirebaseStore.saveShipment`
 * or `TrackingAPI.verifyShipment`, checking whether the path targets the
 * `shipments` collection and whether the active Firestore Database ID matches
 * `firebase-applet-config.json`. Never logs customer phone numbers or secrets.
 */
export function logShipmentPathDiagnostic(params: {
  operation: 'FirebaseStore.saveShipment' | 'TrackingAPI.verifyShipment';
  collection: string;
  documentId?: string;
  candidateDocIds?: string[];
  mirroredCollections?: string[];
  trackingNumber?: string;
  runtimeDb?: unknown;
  note?: string;
}): ShipmentPathDiagnostic {
  const databaseVerification = verifyFirestoreDatabaseId(params.runtimeDb, {
    forceLog: true,
  });

  const ids =
    params.candidateDocIds && params.candidateDocIds.length > 0
      ? params.candidateDocIds
      : params.documentId
      ? [params.documentId]
      : [];

  const candidatePaths = ids.map((id) =>
    buildFullFirestoreResourcePath(params.collection, id, {
      projectId: databaseVerification.actualProjectId,
      databaseId: databaseVerification.actualDatabaseId,
    })
  );

  const fullPath =
    candidatePaths[0] ||
    buildFullFirestoreResourcePath(params.collection, params.documentId, {
      projectId: databaseVerification.actualProjectId,
      databaseId: databaseVerification.actualDatabaseId,
    });

  const masterCollectionPath = buildFullFirestoreResourcePath(EXPECTED_MASTER_COLLECTION, undefined, {
    projectId: databaseVerification.actualProjectId,
    databaseId: databaseVerification.actualDatabaseId,
  });

  const pointsToShipmentsCollection = params.collection === EXPECTED_MASTER_COLLECTION;

  const entry: ShipmentPathDiagnostic = {
    operation: params.operation,
    timestamp: new Date().toISOString(),
    collection: params.collection,
    expectedCollection: EXPECTED_MASTER_COLLECTION,
    pointsToShipmentsCollection,
    fullPath,
    candidatePaths,
    mirroredCollections: params.mirroredCollections || [],
    masterCollectionPath,
    databaseVerification,
    trackingNumber: params.trackingNumber,
    note: params.note,
  };

  recentDiagnostics.push(entry);
  if (recentDiagnostics.length > 50) recentDiagnostics.shift();

  const summary = {
    operation: entry.operation,
    trackingNumber: entry.trackingNumber || null,
    collection: entry.collection,
    pointsToShipmentsCollection: entry.pointsToShipmentsCollection,
    fullPath: entry.fullPath,
    candidateCount: entry.candidatePaths.length,
    candidatePaths: entry.candidatePaths,
    mirroredCollections: entry.mirroredCollections,
    masterCollectionPath: entry.masterCollectionPath,
    databaseIdMatchesConfig: entry.databaseVerification.databaseIdMatches,
    databaseId: entry.databaseVerification.actualDatabaseId,
    expectedDatabaseId: entry.databaseVerification.expectedDatabaseId,
    note: entry.note || null,
  };

  if (!databaseVerification.matches) {
    console.error(`[Firestore Diagnostics] ${entry.operation} — DATABASE ID MISMATCH`, summary);
  } else if (!pointsToShipmentsCollection) {
    console.warn(
      `[Firestore Diagnostics] ${entry.operation} — querying "${entry.collection}" instead of master "${EXPECTED_MASTER_COLLECTION}"`,
      summary
    );
  } else {
    console.info(`[Firestore Diagnostics] ${entry.operation} — OK (${EXPECTED_MASTER_COLLECTION})`, summary);
  }

  return entry;
}

export function getRecentFirestoreDiagnostics(): ShipmentPathDiagnostic[] {
  return [...recentDiagnostics];
}

export function clearRecentFirestoreDiagnostics(): void {
  recentDiagnostics.length = 0;
  hasLoggedStartupVerification = false;
}
