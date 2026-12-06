/**
 * Geodesic / Great Circle path generator between coordinates
 * Creates smooth curved arcs representing long-distance flights/routes on Earth
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/**
 * Calculates intermediate points along a Great Circle (Geodesic) path
 */
export function calculateGeodesicPoints(
  start: [number, number],
  end: [number, number],
  numPoints: number = 30
): [number, number][] {
  const [lat1, lon1] = start;
  const [lat2, lon2] = end;

  const φ1 = toRadians(lat1);
  const λ1 = toRadians(lon1);
  const φ2 = toRadians(lat2);
  const λ2 = toRadians(lon2);

  // Angular distance between points
  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.pow(Math.sin((φ1 - φ2) / 2), 2) +
          Math.cos(φ1) * Math.cos(φ2) * Math.pow(Math.sin((λ1 - λ2) / 2), 2)
      )
    );

  if (d === 0 || isNaN(d)) {
    return [start, end];
  }

  const points: [number, number][] = [];

  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);

    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);

    const φi = Math.atan2(z, Math.sqrt(Math.pow(x, 2) + Math.pow(y, 2)));
    const λi = Math.atan2(y, x);

    points.push([toDegrees(φi), toDegrees(λi)]);
  }

  return points;
}

/**
 * Generates continuous full route geodesic path connecting multiple stops
 */
export function buildMultiSegmentGeodesicRoute(
  stops: [number, number][],
  pointsPerSegment: number = 25
): [number, number][] {
  if (stops.length < 2) return stops;

  const fullPath: [number, number][] = [];

  for (let i = 0; i < stops.length - 1; i++) {
    const segment = calculateGeodesicPoints(stops[i], stops[i + 1], pointsPerSegment);
    if (i > 0) {
      segment.shift(); // Remove duplicate junction point
    }
    fullPath.push(...segment);
  }

  return fullPath;
}

/**
 * Finds approximate position at fraction t (0..1) on a multi-segment coordinate array
 */
export function interpolatePositionOnRoute(
  route: [number, number][],
  fraction: number
): [number, number] {
  if (!route || route.length === 0) return [0, 0];
  if (route.length === 1 || fraction <= 0) return route[0];
  if (fraction >= 1) return route[route.length - 1];

  const totalSegments = route.length - 1;
  const targetIndex = fraction * totalSegments;
  const index = Math.floor(targetIndex);
  const localFraction = targetIndex - index;

  if (index >= totalSegments) return route[totalSegments];

  const p1 = route[index];
  const p2 = route[index + 1];

  return [
    p1[0] + (p2[0] - p1[0]) * localFraction,
    p1[1] + (p2[1] - p1[1]) * localFraction,
  ];
}

/**
 * Calculates Great Circle distance between two points in Kilometers (Haversine formula)
 */
export function calculateDistanceKm(
  p1: [number, number],
  p2: [number, number]
): number {
  const [lat1, lon1] = p1;
  const [lat2, lon2] = p2;
  const R = 6371; // Earth's mean radius in km

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Computes total route distance in kilometers across consecutive points
 */
export function calculateRouteTotalDistance(coords: [number, number][]): number {
  if (!coords || coords.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    total += calculateDistanceKm(coords[i], coords[i + 1]);
  }
  return total;
}

/**
 * Calculates geographic midpoint between two coordinates
 */
export function getMidpoint(
  p1: [number, number],
  p2: [number, number]
): [number, number] {
  return [
    (p1[0] + p2[0]) / 2,
    (p1[1] + p2[1]) / 2,
  ];
}
