import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  Satellite,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Compass,
  Navigation,
  Check,
  Plane,
  Truck,
  Package,
  X,
  MapPin,
  Layers,
  ArrowRight,
  Info,
  Clock,
  Sparkles,
  ChevronLeft,
  Plus,
  Minus,
} from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Shipment, ShipmentCustomer, RouteStation, ShipmentStage } from '../types';
import { ROUTE_STATIONS_COORDINATES } from '../data/initialData';
import { resolveEffectiveShipmentForCustomer } from '../utils/stageEngine';
import {
  calculateGeodesicPoints,
  buildMultiSegmentGeodesicRoute,
  calculateDistanceKm,
  calculateRouteTotalDistance,
  getMidpoint,
  interpolatePositionOnRoute,
} from '../utils/geoUtils';
import { DefaultMapProvider, MapViewMode } from '../services/mapProvider';

interface RouteMapProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
  onSelectStage?: (stageNumber: number) => void;
}

interface InteractiveRouteSegment {
  id: string;
  fromStation: RouteStation;
  toStation: RouteStation;
  distanceKm: number;
  transportType: 'flight' | 'truck' | 'local';
  transportNameAr: string;
  transportIcon: string;
  status: 'completed' | 'current' | 'upcoming';
  geodesicPoints: [number, number][];
  midpoint: [number, number];
}

export const RouteMap: React.FC<RouteMapProps> = ({ shipment: rawShipment, matchedCustomer, onSelectStage }) => {
  const shipment = useMemo(
    () => resolveEffectiveShipmentForCustomer(rawShipment, matchedCustomer),
    [rawShipment, matchedCustomer]
  );

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const polylineLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const vehicleLayerGroupRef = useRef<L.LayerGroup | null>(null);

  // Map view mode state (Satellite by default)
  const [viewMode, setViewMode] = useState<MapViewMode>(() => {
    try {
      const saved = sessionStorage.getItem('topstore_map_view_mode');
      return (saved as MapViewMode) || 'satellite';
    } catch {
      return 'satellite';
    }
  });

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showInfoOverlay, setShowInfoOverlay] = useState(false);
  const [activeStationIndex, setActiveStationIndex] = useState<number>(() => {
    return Math.max(0, (shipment.currentStageNumber || 1) - 1);
  });
  const [selectedStation, setSelectedStation] = useState<RouteStation | null>(null);
  const [showLocationCard, setShowLocationCard] = useState<boolean>(true);
  const stationMarkersMapRef = useRef<Map<number, L.Marker>>(new Map());
  const [selectedSegment, setSelectedSegment] = useState<InteractiveRouteSegment | null>(null);

  const getFlag = (stageNum: number) => {
    if (stageNum <= 2) return '🇨🇳';
    if (stageNum <= 5) return '🇸🇦';
    if (stageNum === 6) return '🛂';
    return '🇾🇪';
  };

  // 1. Resolve Dynamic Stations & Coordinates from the shipment object
  const dynamicStations: RouteStation[] = useMemo(() => {
    // Known regional hub coordinates fallback lookup
    const locationCoordsMap: Record<string, [number, number]> = {
      shenzhen: [22.5431, 114.0579],
      baoan: [22.6393, 113.8107],
      riyadh: [24.9576, 46.6988],
      wadiah: [17.2605, 47.112],
      sanaa: [15.3464, 44.1689],
      aden: [12.7855, 45.0187],
      taiz: [13.5789, 44.0187],
      mukalla: [14.5425, 49.1242],
      hodeidah: [14.7978, 42.9545],
    };

    const isShipmentCompleted = shipment.status === 'completed';
    const currentStageNum = isShipmentCompleted
      ? 8
      : Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1)));
    const stagesList: ShipmentStage[] = shipment.stages && shipment.stages.length > 0
      ? shipment.stages
      : [];

    return ROUTE_STATIONS_COORDINATES.map((fallbackStation) => {
      const stageNum = fallbackStation.stageNumber;
      const matchedStage = stagesList.find((st) => st.stageNumber === stageNum);

      // Determine Coordinates from resolved shipment & stage object
      let resolvedCoords: [number, number] = fallbackStation.coordinates;

      if (stageNum === 8 && shipment.destination) {
        const destLower = shipment.destination.toLowerCase();
        if (shipment.destinationCoordinates && Array.isArray(shipment.destinationCoordinates) && shipment.destinationCoordinates.length === 2) {
          resolvedCoords = shipment.destinationCoordinates;
        } else if (destLower.includes('عدن') || destLower.includes('aden')) {
          resolvedCoords = locationCoordsMap.aden;
        } else if (destLower.includes('تعز') || destLower.includes('taiz')) {
          resolvedCoords = locationCoordsMap.taiz;
        } else if (destLower.includes('المكلا') || destLower.includes('mukalla')) {
          resolvedCoords = locationCoordsMap.mukalla;
        } else if (destLower.includes('الحديدة') || destLower.includes('hodeidah')) {
          resolvedCoords = locationCoordsMap.hodeidah;
        } else if (destLower.includes('صنعاء') || destLower.includes('sanaa')) {
          resolvedCoords = locationCoordsMap.sanaa;
        } else if (matchedStage?.coordinates && Array.isArray(matchedStage.coordinates) && matchedStage.coordinates.length === 2) {
          resolvedCoords = matchedStage.coordinates;
        }
      } else if (matchedStage?.coordinates && Array.isArray(matchedStage.coordinates) && matchedStage.coordinates.length === 2) {
        resolvedCoords = matchedStage.coordinates;
      } else if (typeof matchedStage?.latitude === 'number' && typeof matchedStage?.longitude === 'number') {
        resolvedCoords = [matchedStage.latitude, matchedStage.longitude];
      }

      // Determine Status from resolved shipment state
      let status: RouteStation['status'] = fallbackStation.status;
      if (isShipmentCompleted || currentStageNum > stageNum) {
        status = 'completed';
      } else if (currentStageNum === stageNum) {
        status =
          shipment.status === 'delayed'
            ? 'delayed'
            : shipment.status === 'paused'
            ? 'paused'
            : 'current';
      } else {
        status = 'pending';
      }

      const resolvedNameAr =
        stageNum === 8 && isShipmentCompleted
          ? 'تم التسليم بنجاح للعميل'
          : matchedStage?.stageName || fallbackStation.nameAr;

      const resolvedLocation =
        stageNum === 8
          ? shipment.orderLocation || shipment.destination || matchedStage?.location || fallbackStation.location
          : matchedStage?.location || fallbackStation.location;

      const resolvedDescription =
        stageNum === 8 && isShipmentCompleted
          ? `تم تسليم الطلب بنجاح في ${resolvedLocation}`
          : matchedStage?.description || fallbackStation.description;

      return {
        ...fallbackStation,
        nameAr: resolvedNameAr,
        location: resolvedLocation,
        description: resolvedDescription,
        coordinates: resolvedCoords,
        status,
      };
    });
  }, [shipment]);

  // Active Station based on current stage (Stage 8 when delivered)
  const activeStation = useMemo(() => {
    if (shipment.status === 'completed') {
      return dynamicStations[dynamicStations.length - 1];
    }
    return (
      dynamicStations.find(
        (s) => s.status === 'current' || s.status === 'delayed' || s.status === 'paused'
      ) || dynamicStations[Math.max(0, (shipment.currentStageNumber || 1) - 1)] || dynamicStations[0]
    );
  }, [dynamicStations, shipment.status, shipment.currentStageNumber]);

  // Keep active station index & selected station synchronized whenever customer or stage changes
  useEffect(() => {
    const targetIdx =
      shipment.status === 'completed'
        ? Math.max(0, dynamicStations.length - 1)
        : Math.max(0, Math.min(dynamicStations.length - 1, (shipment.currentStageNumber || 1) - 1));
    setActiveStationIndex(targetIdx);
    if (activeStation) {
      setSelectedStation(activeStation);
    }
    setSelectedSegment(null);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.closePopup();
    }
  }, [
    rawShipment.id,
    matchedCustomer?.id,
    shipment.currentStageNumber,
    shipment.status,
    shipment.currentLocation,
    shipment.destination,
    shipment.updatedAt,
    activeStation,
    dynamicStations.length,
  ]);

  // 2. Build Interactive Route Segments between consecutive stations
  const routeSegments: InteractiveRouteSegment[] = useMemo(() => {
    const segments: InteractiveRouteSegment[] = [];

    for (let i = 0; i < dynamicStations.length - 1; i++) {
      const fromSt = dynamicStations[i];
      const toSt = dynamicStations[i + 1];
      const dist = calculateDistanceKm(fromSt.coordinates, toSt.coordinates);
      const geodesicPoints = calculateGeodesicPoints(fromSt.coordinates, toSt.coordinates, 35);
      const midpoint = getMidpoint(fromSt.coordinates, toSt.coordinates);

      // Determine transportation mode
      let transportType: 'flight' | 'truck' | 'local' = 'local';
      let transportNameAr = 'نقل وتجميع لوجستي محلي';
      let transportIcon = '📦';

      if (fromSt.stageNumber === 2 && toSt.stageNumber === 3) {
        transportType = 'flight';
        transportNameAr = 'رحلة الشحن الجوي الدولي المباشر (Air Cargo)';
        transportIcon = '✈️';
      } else if (fromSt.stageNumber >= 5 && toSt.stageNumber <= 7) {
        transportType = 'truck';
        transportNameAr = 'أسطول الشحن البري الدولي عبر منفذ الوديعة';
        transportIcon = '🚚';
      }

      // Determine consecutive segment status without marking two segments current at once
      let segStatus: 'completed' | 'current' | 'upcoming' = 'upcoming';
      const isCompletedShip = shipment.status === 'completed';
      const curStage = Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1)));

      if (isCompletedShip || curStage > toSt.stageNumber) {
        segStatus = 'completed';
      } else if (curStage === toSt.stageNumber || (curStage === 1 && fromSt.stageNumber === 1)) {
        segStatus = 'current';
      } else {
        segStatus = 'upcoming';
      }

      segments.push({
        id: `seg-${fromSt.id}-${toSt.id}`,
        fromStation: fromSt,
        toStation: toSt,
        distanceKm: dist,
        transportType,
        transportNameAr,
        transportIcon,
        status: segStatus,
        geodesicPoints,
        midpoint,
      });
    }

    return segments;
  }, [dynamicStations, shipment.currentStageNumber, shipment.status]);

  // Total and completed route distance
  const totalRouteDistance = useMemo(() => {
    return routeSegments.reduce((acc, seg) => acc + seg.distanceKm, 0);
  }, [routeSegments]);

  const completedRouteDistance = useMemo(() => {
    return routeSegments
      .filter((s) => s.status === 'completed')
      .reduce((acc, seg) => acc + seg.distanceKm, 0);
  }, [routeSegments]);

  // Persist View Mode
  const handleToggleViewMode = (mode: MapViewMode) => {
    setViewMode(mode);
    try {
      sessionStorage.setItem('topstore_map_view_mode', mode);
    } catch {}
  };

  // Fullscreen Toggle
  const handleToggleFullscreen = () => {
    if (!mapWrapperRef.current) return;
    if (!document.fullscreenElement) {
      mapWrapperRef.current
        .requestFullscreen()
        .then(() => {
          setIsFullscreen(true);
          mapInstanceRef.current?.dragging.enable();
          setTimeout(() => mapInstanceRef.current?.invalidateSize(), 200);
        })
        .catch(() => {
          setIsFullscreen(!isFullscreen);
        });
    } else {
      document
        .exitFullscreen()
        .then(() => {
          setIsFullscreen(false);
          mapInstanceRef.current?.dragging.enable();
          setTimeout(() => mapInstanceRef.current?.invalidateSize(), 200);
        })
        .catch(() => {
          setIsFullscreen(false);
        });
    }
  };

  // Fullscreen change listener to sync map size and ensure dragging stays enabled
  useEffect(() => {
    const handleFsChange = () => {
      const isFs = !!document.fullscreenElement;
      setIsFullscreen(isFs);
      mapInstanceRef.current?.dragging.enable();
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 200);
    };

    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Manual Zoom Controls: Zoom In & Zoom Out
  const handleZoomIn = useCallback(() => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.zoomIn();
  }, []);

  const handleZoomOut = useCallback(() => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.zoomOut();
  }, []);

  // Fit Full Route View without abrupt zoom jumps
  const handleFitRoute = useCallback(() => {
    if (!mapInstanceRef.current) return;
    const allCoords = dynamicStations.map((s) => s.coordinates as [number, number]);
    const bounds = L.latLngBounds(allCoords);
    mapInstanceRef.current.fitBounds(bounds, {
      padding: [35, 35],
      animate: true,
    });
  }, [dynamicStations]);

  // Select and focus on specific station, immediately showing its location data card and opening its marker popup
  const handleSelectStation = useCallback(
    (station: RouteStation, index: number, zoomLevel?: number) => {
      setActiveStationIndex(index);
      setSelectedStation(station);
      setShowLocationCard(true);

      if (mapInstanceRef.current) {
        if (zoomLevel) {
          mapInstanceRef.current.flyTo(station.coordinates, zoomLevel, {
            animate: true,
            duration: 0.6,
          });
        } else {
          mapInstanceRef.current.panTo(station.coordinates, {
            animate: true,
            duration: 0.5,
          });
        }

        const marker = stationMarkersMapRef.current.get(station.stageNumber);
        if (marker) {
          setTimeout(() => {
            marker.openPopup();
          }, 120);
        }
      }
    },
    []
  );

  // Focus on specific station smoothly
  const handleFocusStation = useCallback(
    (station: RouteStation) => {
      const idx = dynamicStations.findIndex((s) => s.stageNumber === station.stageNumber);
      handleSelectStation(station, idx !== -1 ? idx : 0, 7);
    },
    [dynamicStations, handleSelectStation]
  );

  // Initialize and Update Map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Create Leaflet Map Instance once with full manual controls enabled
    if (!mapInstanceRef.current) {
      const allCoords = dynamicStations.map((s) => s.coordinates as [number, number]);
      const initialBounds = L.latLngBounds(allCoords);

      const map = L.map(mapContainerRef.current, {
        zoomControl: false, // Custom luxury UI buttons rendered below
        attributionControl: false,
        scrollWheelZoom: true, // Manual mouse wheel zoom
        touchZoom: true, // Manual mobile pinch zoom
        doubleClickZoom: true, // Manual double click zoom
        boxZoom: true,
        keyboard: true,
        dragging: true, // Manual panning and dragging across entire map
        tapHold: true,
        maxBoundsViscosity: 0.8,
        worldCopyJump: true,
      });

      map.fitBounds(initialBounds, {
        padding: [35, 35],
      });

      // Dedicated layer groups
      tileLayerGroupRef.current = L.layerGroup().addTo(map);
      polylineLayerGroupRef.current = L.layerGroup().addTo(map);
      markersLayerGroupRef.current = L.layerGroup().addTo(map);
      vehicleLayerGroupRef.current = L.layerGroup().addTo(map);

      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;

    // 1. Update Tile Layer (Satellite vs Street)
    if (tileLayerGroupRef.current) {
      tileLayerGroupRef.current.clearLayers();

      if (viewMode === 'satellite') {
        const satConfig = DefaultMapProvider.getSatelliteLayer();
        const satTile = L.tileLayer(satConfig.url, satConfig.options);
        satTile.addTo(tileLayerGroupRef.current);

        const overlayConfig = DefaultMapProvider.getSatelliteOverlayLayer?.();
        if (overlayConfig) {
          const overlayTile = L.tileLayer(overlayConfig.url, {
            ...overlayConfig.options,
            opacity: 0.75,
          });
          overlayTile.addTo(tileLayerGroupRef.current);
        }
      } else {
        const streetConfig = DefaultMapProvider.getStreetLayer();
        const streetTile = L.tileLayer(streetConfig.url, streetConfig.options);
        streetTile.addTo(tileLayerGroupRef.current);
      }
    }

    // 2. Render Interactive Polylines for each Route Segment
    if (polylineLayerGroupRef.current) {
      polylineLayerGroupRef.current.clearLayers();

      routeSegments.forEach((segment) => {
        const isCompleted = segment.status === 'completed';
        const isCurrent = segment.status === 'current';

        // Wide invisible clickable buffer line to ensure effortless touch & clicks on mobile
        const hitBuffer = L.polyline(segment.geodesicPoints, {
          color: 'transparent',
          weight: 22,
          opacity: 0.001,
          lineCap: 'round',
        });

        // Visible polyline styling
        let strokeColor = '#94a3b8';
        let strokeWidth = 3;
        let strokeOpacity = 0.5;
        let dashArray = '8, 8';
        let className = '';

        if (isCompleted) {
          strokeColor = '#C5A059';
          strokeWidth = 4.5;
          strokeOpacity = 0.95;
          dashArray = undefined as any;
          className = 'route-polyline-glow';
        } else if (isCurrent) {
          strokeColor = '#E6C275';
          strokeWidth = 5.5;
          strokeOpacity = 1;
          dashArray = '10, 10';
          className = 'route-polyline-animated route-polyline-glow';
        }

        const visiblePolyline = L.polyline(segment.geodesicPoints, {
          color: strokeColor,
          weight: strokeWidth,
          opacity: strokeOpacity,
          dashArray,
          className,
          lineCap: 'round',
        });

        // Interactive Popup on Segment Click
        const segmentPopupHtml = `
          <div class="bg-[#1A3668] text-white p-3.5 rounded-2xl shadow-2xl border border-[#C5A059]/40 min-w-[240px] text-right font-sans" dir="rtl">
            <div class="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
              <span class="text-sm font-black text-[#E6C275] flex items-center gap-1.5">
                <span>${segment.transportIcon}</span>
                <span>${segment.transportNameAr}</span>
              </span>
              <span class="px-2 py-0.5 text-[10px] font-bold rounded-md ${
                isCompleted
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  : isCurrent
                  ? 'bg-[#C5A059]/30 text-[#E6C275] border border-[#C5A059]/50 animate-pulse'
                  : 'bg-slate-700 text-slate-300'
              }">
                ${isCompleted ? '✓ مسار مكتمل' : isCurrent ? '⚡ قيد الشحن حالياً' : '⏳ مسار متبقي'}
              </span>
            </div>

            <div class="space-y-1.5 text-xs text-slate-200">
              <div class="flex items-center justify-between">
                <span class="text-slate-400">نقطة الانطلاق:</span>
                <span class="font-bold text-white">${segment.fromStation.nameAr}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-slate-400">نقطة الوصول:</span>
                <span class="font-bold text-white">${segment.toStation.nameAr}</span>
              </div>
              <div class="flex items-center justify-between pt-1 border-t border-white/10">
                <span class="text-slate-400">مسافة المسار:</span>
                <span class="font-mono font-bold text-[#E6C275]">${segment.distanceKm.toLocaleString('ar-EG')} كم</span>
              </div>
            </div>

            <button
              id="seg-fly-btn-${segment.id}"
              class="w-full mt-3 py-1.5 px-3 rounded-xl bg-[#C5A059] text-[#1A3668] font-black text-xs hover:bg-[#b08d47] active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1 shadow-sm"
            >
              <span>التركيز على هذا المقطع</span>
              <span>🔍</span>
            </button>
          </div>
        `;

        // Tooltip on Hover
        const tooltipContent = `
          <div class="px-2 py-1 text-xs font-bold text-white bg-[#1A3668] rounded-lg shadow-md border border-[#C5A059]/40 flex items-center gap-1.5">
            <span>${segment.transportIcon}</span>
            <span>${segment.fromStation.nameAr} ➔ ${segment.toStation.nameAr}</span>
            <span class="font-mono text-[#E6C275]">(${segment.distanceKm} كم)</span>
          </div>
        `;

        hitBuffer.bindTooltip(tooltipContent, {
          sticky: true,
          direction: 'top',
          className: 'custom-segment-tooltip',
        });

        hitBuffer.bindPopup(segmentPopupHtml, {
          closeButton: false,
          maxWidth: 280,
        });

        hitBuffer.on('popupopen', () => {
          setSelectedSegment(segment);
          const btn = document.getElementById(`seg-fly-btn-${segment.id}`);
          if (btn) {
            btn.onclick = () => {
              map.flyTo(segment.midpoint, 6, { duration: 1 });
            };
          }
        });

        // Hover effect on the polyline
        hitBuffer.on('mouseover', () => {
          visiblePolyline.setStyle({
            weight: strokeWidth + 2.5,
            opacity: 1,
            color: isCurrent ? '#FFFFFF' : '#E6C275',
          });
        });

        hitBuffer.on('mouseout', () => {
          visiblePolyline.setStyle({
            weight: strokeWidth,
            opacity: strokeOpacity,
            color: strokeColor,
          });
        });

        hitBuffer.addTo(polylineLayerGroupRef.current);
        visiblePolyline.addTo(polylineLayerGroupRef.current);
      });
    }

    // 3. Render Station Markers with Interactive Flag/Pin Badges
    if (markersLayerGroupRef.current) {
      markersLayerGroupRef.current.clearLayers();
      stationMarkersMapRef.current.clear();

      dynamicStations.forEach((station, idx) => {
        const isDelayed = station.status === 'delayed';
        const isPaused = station.status === 'paused';
        const isCurrent = station.status === 'current' || isDelayed || isPaused;
        const isCompleted = station.status === 'completed';
        const isDeliveredStage8 = isCompleted && station.stageNumber === 8 && shipment.status === 'completed';
        const isAlWadiah = station.stageNumber === 6;

        // Emoji Flag by Stage
        const flag =
          station.stageNumber <= 2
            ? '🇨🇳'
            : station.stageNumber <= 5
            ? '🇸🇦'
            : isAlWadiah
            ? '🛂'
            : '🇾🇪';

        let markerHtml = '';

        if (isCurrent) {
          markerHtml = `
            <div class="relative flex items-center justify-center cursor-pointer group" style="width: 52px; height: 52px;">
              <div class="absolute inset-0 rounded-full bg-[#C5A059]/40 ${isPaused ? '' : 'marker-radar'} pointer-events-none"></div>
              <div class="absolute -inset-1 rounded-full bg-[#C5A059]/30 ${isPaused ? '' : 'animate-pulse'} pointer-events-none"></div>
              
              <div class="relative w-12 h-12 rounded-2xl bg-gradient-to-br from-[#C5A059] to-[#9E7B35] text-[#1A3668] shadow-2xl flex flex-col items-center justify-center border-2 border-white ring-3 ring-[#C5A059] transform transition-transform group-hover:scale-110">
                <div class="text-sm leading-none">${flag}</div>
                <div class="text-[10px] font-black mt-0.5 leading-none">${isDelayed ? '⚠️' : isPaused ? '⏸️' : isAlWadiah ? '🛂' : '🔄'}</div>
              </div>

              <div class="absolute -top-7 whitespace-nowrap bg-[#1A3668] text-[#E6C275] border border-[#C5A059] text-[10px] font-black px-2 py-0.5 rounded-full shadow-lg pointer-events-none flex items-center gap-1">
                <span class="w-1.5 h-1.5 rounded-full bg-[#E6C275] ${isPaused ? '' : 'animate-ping'}"></span>
                <span>${isDelayed ? 'تأخير مؤقت بالمحطة' : isPaused ? 'متوقفة مؤقتاً هنا' : isAlWadiah ? 'منفذ الوديعة (شحنتك الآن)' : 'شحنتك الآن'}</span>
              </div>
            </div>
          `;
        } else if (isCompleted) {
          markerHtml = `
            <div class="relative flex items-center justify-center cursor-pointer group" style="width: 38px; height: 38px;">
              <div class="w-9 h-9 rounded-2xl bg-[#1A3668] text-white shadow-lg flex flex-col items-center justify-center border-2 border-[#C5A059] transition-transform group-hover:scale-115">
                <div class="text-xs leading-none">${flag}</div>
                <div class="text-[9px] text-[#C5A059] font-black leading-none mt-0.5">✓</div>
              </div>
              ${
                isDeliveredStage8
                  ? `<div class="absolute -top-7 whitespace-nowrap bg-emerald-700 text-white border border-[#C5A059] text-[10px] font-black px-2 py-0.5 rounded-full shadow-lg pointer-events-none flex items-center gap-1">
                      <span>✓ تم التسليم هنا</span>
                    </div>`
                  : ''
              }
            </div>
          `;
        } else {
          markerHtml = `
            <div class="relative flex items-center justify-center cursor-pointer group opacity-85 hover:opacity-100" style="width: 36px; height: 36px;">
              <div class="w-8 h-8 rounded-2xl bg-slate-900/90 text-slate-300 shadow-md flex flex-col items-center justify-center border border-slate-500 transition-transform group-hover:scale-110">
                <div class="text-[11px] leading-none">${flag}</div>
                <div class="text-[8px] text-slate-400 font-bold leading-none mt-0.5">${isAlWadiah ? '🛂' : '⏳'}</div>
              </div>
            </div>
          `;
        }

        const customIcon = L.divIcon({
          html: markerHtml,
          className: 'custom-topstore-marker',
          iconSize: isCurrent ? [52, 52] : [38, 38],
          iconAnchor: isCurrent ? [26, 26] : [19, 19],
          popupAnchor: [0, isCurrent ? -30 : -22],
        });

        const marker = L.marker(station.coordinates, { icon: customIcon });

        // Status Badge (check delayed & paused BEFORE generic current)
        const statusBadge = isDelayed
          ? '<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">⚠️ تأخير بالمحطة</span>'
          : isPaused
          ? '<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-slate-600/60 text-slate-200 border border-slate-400/40">⏸️ متوقفة مؤقتاً</span>'
          : isCurrent
          ? '<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-[#C5A059]/20 text-[#E6C275] border border-[#C5A059]/50">🔄 المحطة الحالية</span>'
          : isDeliveredStage8
          ? '<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">✓ تم التسليم بنجاح</span>'
          : isCompleted
          ? '<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">✓ محطة مكتملة</span>'
          : '<span class="px-2 py-0.5 text-[10px] font-black rounded-full bg-slate-700 text-slate-300 border border-slate-600">⏳ محطة قادمة</span>';

        const popupHtml = `
          <div class="bg-[#1A3668] text-white p-4 rounded-2xl shadow-2xl border border-white/15 min-w-[270px] text-right font-sans" dir="rtl">
            <div class="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-white/10">
              <div class="flex items-center gap-2">
                <span class="text-xl">${flag}</span>
                <div>
                  <h4 class="font-black text-sm text-white">${station.nameAr}</h4>
                  <div class="text-[10px] text-slate-300 font-sans" dir="ltr">${station.nameEn}</div>
                </div>
              </div>
              ${statusBadge}
            </div>

            ${
              isAlWadiah
                ? '<div class="mb-2 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold">🛂 منفذ الوديعة البري - شريان الشحن إلى كافة محافظات اليمن</div>'
                : ''
            }

            <p class="text-xs text-slate-300 mb-2 leading-relaxed">
              ${station.description}
            </p>

            <div class="bg-black/30 rounded-xl p-2.5 my-2 border border-white/10 text-xs text-right space-y-1">
              <div class="flex items-center justify-between text-slate-300 font-bold">
                <span>🛰️ نظام التتبع:</span>
                <span class="text-[#E6C275] font-sans">${station.satelliteName || 'BeiDou / Arabsat SAT'}</span>
              </div>
              <div class="flex items-center justify-between text-[11px] text-slate-400">
                <span>الإحداثيات:</span>
                <span dir="ltr" class="font-mono text-slate-200 font-bold">${station.coordinates[0].toFixed(4)}°N, ${station.coordinates[1].toFixed(4)}°E</span>
              </div>
              <div class="flex items-center justify-between text-[11px] text-slate-400">
                <span>المرحلة:</span>
                <span class="text-[#E6C275] font-bold">المرحلة ${station.stageNumber} من 8</span>
              </div>
            </div>

            <div class="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300">
              <span>📍 ${station.location}</span>
              <button 
                id="btn-station-timeline-${station.id}" 
                class="text-[11px] font-black text-[#C5A059] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>المرحلة بالجدول</span>
                <span>←</span>
              </button>
            </div>
          </div>
        `;

        marker.bindPopup(popupHtml, {
          closeButton: false,
          maxWidth: 310,
        });

        marker.on('popupopen', () => {
          setActiveStationIndex(idx);
          setSelectedStation(station);
          setShowLocationCard(true);
          const btn = document.getElementById(`btn-station-timeline-${station.id}`);
          if (btn) {
            btn.onclick = () => {
              const el = document.getElementById('shipment-timeline-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
              if (onSelectStage) onSelectStage(station.stageNumber);
            };
          }
        });

        marker.on('click', () => {
          setActiveStationIndex(idx);
          setSelectedStation(station);
          setShowLocationCard(true);
        });

        stationMarkersMapRef.current.set(station.stageNumber, marker);
        marker.addTo(markersLayerGroupRef.current);
      });
    }

    // 4. Render Live Vehicle Beacons along Active Routes (when not delivered or paused)
    if (vehicleLayerGroupRef.current) {
      vehicleLayerGroupRef.current.clearLayers();

      const currentSegment =
        shipment.status !== 'completed' && shipment.status !== 'paused'
          ? routeSegments.find((s) => s.status === 'current')
          : undefined;

      if (currentSegment) {
        // Interpolate cleanly along the active segment so vehicle beacon never hides the station pin or uses stale stage coords
        let liveVehicleCoord: [number, number] = interpolatePositionOnRoute(
          currentSegment.geodesicPoints,
          0.65
        );
        if (
          shipment.coordinates &&
          Array.isArray(shipment.coordinates) &&
          shipment.coordinates.length === 2 &&
          activeStation &&
          (Math.abs(shipment.coordinates[0] - activeStation.coordinates[0]) > 0.05 ||
            Math.abs(shipment.coordinates[1] - activeStation.coordinates[1]) > 0.05)
        ) {
          liveVehicleCoord = shipment.coordinates;
        }

        const isFlight = currentSegment.transportType === 'flight';

        const vehicleIconHtml = isFlight
          ? `
            <div class="relative flex items-center justify-center cursor-pointer group" style="width: 44px; height: 44px;">
              <div class="absolute inset-0 rounded-full bg-[#C5A059]/30 animate-ping pointer-events-none"></div>
              <div class="w-10 h-10 rounded-2xl bg-[#1A3668] border-2 border-[#C5A059] shadow-2xl flex items-center justify-center text-[#E6C275] transform -rotate-45 transition-transform group-hover:scale-115">
                <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
                </svg>
              </div>
            </div>
          `
          : `
            <div class="relative flex items-center justify-center cursor-pointer group" style="width: 44px; height: 44px;">
              <div class="absolute inset-0 rounded-full bg-amber-400/30 animate-ping pointer-events-none"></div>
              <div class="w-10 h-10 rounded-2xl bg-[#1A3668] border-2 border-amber-400 shadow-2xl flex items-center justify-center text-amber-300 transition-transform group-hover:scale-115">
                <span class="text-lg">🚚</span>
              </div>
            </div>
          `;

        const vehicleIcon = L.divIcon({
          html: vehicleIconHtml,
          className: 'cargo-live-vehicle-marker',
          iconSize: [44, 44],
          iconAnchor: [22, 22],
          popupAnchor: [0, -24],
        });

        const vehicleMarker = L.marker(liveVehicleCoord, { icon: vehicleIcon });

        const vehiclePopupHtml = `
          <div class="bg-[#1A3668] text-white p-3.5 rounded-2xl shadow-2xl border border-[#C5A059] min-w-[240px] text-right font-sans" dir="rtl">
            <div class="flex items-center gap-2 pb-2 mb-2 border-b border-white/10">
              <span class="text-xl">${isFlight ? '✈️' : '🚚'}</span>
              <div>
                <h4 class="font-black text-xs text-[#E6C275]">موقع الشحنة اللحظي في المسار</h4>
                <div class="text-[10px] text-slate-300">متصل عبر أجهزة التتبع اللوجستي GPS/SAT</div>
              </div>
            </div>

            <div class="space-y-1 text-xs text-slate-200">
              <div class="flex items-center justify-between">
                <span class="text-slate-400">بين:</span>
                <span class="font-bold">${currentSegment.fromStation.nameAr}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-slate-400">إلى:</span>
                <span class="font-bold">${currentSegment.toStation.nameAr}</span>
              </div>
              <div class="flex items-center justify-between pt-1 border-t border-white/10">
                <span class="text-slate-400">إحداثيات الرصد:</span>
                <span dir="ltr" class="font-mono text-[#E6C275] font-bold">${liveVehicleCoord[0].toFixed(3)}°N, ${liveVehicleCoord[1].toFixed(3)}°E</span>
              </div>
            </div>
          </div>
        `;

        vehicleMarker.bindPopup(vehiclePopupHtml, { closeButton: false, maxWidth: 280 });
        vehicleMarker.addTo(vehicleLayerGroupRef.current);
      }
    }

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(resizeTimer);
    };
  }, [viewMode, dynamicStations, routeSegments, shipment]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={mapWrapperRef}
      id="route-map-section"
      className={`w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl shadow-sm border border-slate-200/90 dark:border-[#C5A059]/30 overflow-hidden flex flex-col transition-all ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none h-screen' : ''
      }`}
    >
      {/* 🛰️ Premium Header Bar with Toggle & Telemetry */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-[#1A3668] via-[#214378] to-[#1A3668] text-white flex flex-wrap items-center justify-between gap-3 border-b border-[#C5A059]/30">
        {/* Title and Satellite Status */}
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] shadow-md font-bold ring-2 ring-[#C5A059]/40 shrink-0">
            <Satellite className="w-5 h-5 text-[#1A3668] animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-white">
                خريطة المسار اللوجستي التفاعلية
              </h2>
              <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-[#C5A059] text-[#1A3668] shadow-xs">
                SATELLITE LIVE
              </span>
            </div>
            <p className="text-xs text-slate-300 font-medium hidden sm:block">
              مسار الشحن الدولي: شنتشن 🇨🇳 ➔ الرياض 🇸🇦 ➔ منفذ الوديعة 🛂 ➔ {shipment.destination || 'صنعاء، اليمن 🇾🇪'}
            </p>
          </div>
        </div>

        {/* View Mode (Satellite / Street) & Controls */}
        <div className="flex items-center gap-1.5">
          {/* Toggle Satellite / Map Mode */}
          <div className="p-0.5 rounded-xl bg-[#14294E] border border-white/15 backdrop-blur-md flex items-center">
            <button
              id="map-toggle-satellite-btn"
              type="button"
              onClick={() => handleToggleViewMode('satellite')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer touch-manipulation ${
                viewMode === 'satellite'
                  ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Satellite className="w-3 h-3" />
              <span>🛰️ قمر صناعي</span>
            </button>

            <button
              id="map-toggle-street-btn"
              type="button"
              onClick={() => handleToggleViewMode('street')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer touch-manipulation ${
                viewMode === 'street'
                  ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MapIcon className="w-3 h-3" />
              <span>🗺️ خريطة</span>
            </button>
          </div>

          {/* Fullscreen Button */}
          <button
            id="map-fullscreen-btn"
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors cursor-pointer touch-manipulation"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* 🗺️ Interactive Leaflet Map View Container */}
      <div className="relative w-full flex-1 overflow-hidden bg-slate-950 min-h-[440px] sm:min-h-[520px] lg:min-h-[580px]">
        {/* Leaflet DOM Anchor */}
        <div
          ref={mapContainerRef}
          className="w-full h-full absolute inset-0 z-0 cursor-grab active:cursor-grabbing"
          style={{ touchAction: 'none' }}
        />

        {/* 📍 Dedicated Live Location Info Card (بيانات الموقع الفورية عند الضغط) */}
        {showLocationCard && selectedStation && (
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-20 w-[92vw] sm:w-80 max-w-sm bg-[#1A3668]/95 dark:bg-[#0E1A33]/95 backdrop-blur-md text-white p-3.5 rounded-2xl border border-[#C5A059]/60 shadow-2xl transition-all">
            {/* Card Header */}
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="text-xl">{getFlag(selectedStation.stageNumber)}</span>
                <div>
                  <h4 className="font-black text-xs sm:text-sm text-white flex items-center gap-1.5">
                    <span>{selectedStation.nameAr}</span>
                  </h4>
                  <span className="text-[10px] text-slate-300 font-mono" dir="ltr">
                    {selectedStation.nameEn}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span
                  className={`px-2 py-0.5 text-[10px] font-black rounded-full border ${
                    selectedStation.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                      : selectedStation.status === 'delayed'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                      : selectedStation.status === 'paused'
                      ? 'bg-slate-600/60 text-slate-200 border-slate-400/40'
                      : selectedStation.status === 'current'
                      ? 'bg-[#C5A059]/25 text-[#E6C275] border-[#C5A059]/50 animate-pulse'
                      : 'bg-slate-700/60 text-slate-300 border-slate-600'
                  }`}
                >
                  {selectedStation.status === 'completed'
                    ? selectedStation.stageNumber === 8 && shipment.status === 'completed'
                      ? '✓ تم التسليم بنجاح'
                      : '✓ مكتملة'
                    : selectedStation.status === 'delayed'
                    ? '⚠️ تأخير بالمحطة'
                    : selectedStation.status === 'paused'
                    ? '⏸️ متوقفة مؤقتاً'
                    : selectedStation.status === 'current'
                    ? '🔄 شحنتك هنا'
                    : '⏳ قادمة'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowLocationCard(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title="إغلاق بطاقة بيانات الموقع"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Location & Coordinates Box */}
            <div className="space-y-1.5 text-xs text-slate-200">
              <div className="bg-black/30 rounded-xl p-2.5 border border-white/10 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-400 shrink-0 flex items-center gap-1 text-[11px]">
                    <MapPin className="w-3 h-3 text-[#C5A059]" />
                    <span>الموقع والعنوان:</span>
                  </span>
                  <span className="font-bold text-right text-white text-[11px] leading-tight">
                    {selectedStation.location}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Compass className="w-3 h-3 text-[#C5A059]" />
                    <span>الإحداثيات:</span>
                  </span>
                  <span dir="ltr" className="font-mono text-[#E6C275] font-bold text-[11px]">
                    {selectedStation.coordinates[0].toFixed(4)}°N, {selectedStation.coordinates[1].toFixed(4)}°E
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Satellite className="w-3 h-3 text-[#C5A059]" />
                    <span>نظام التتبع الفضائي:</span>
                  </span>
                  <span className="font-sans text-slate-300 text-[10px]">
                    {selectedStation.satelliteName || 'BeiDou / Arabsat SAT'}
                  </span>
                </div>
              </div>

              {/* Description */}
              <p className="text-[11px] text-slate-300 leading-relaxed px-0.5">
                {selectedStation.description}
              </p>

              {/* Action Buttons */}
              <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (mapInstanceRef.current) {
                      mapInstanceRef.current.flyTo(selectedStation.coordinates, 8, { duration: 0.8 });
                    }
                  }}
                  className="flex-1 py-1 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer"
                >
                  <span>تقريب أكثر 🔍</span>
                </button>

                {onSelectStage && (
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById('shipment-timeline-section');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                      onSelectStage(selectedStation.stageNumber);
                    }}
                    className="flex-1 py-1 px-2 rounded-lg bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] font-black text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs"
                  >
                    <span>المرحلة بالجدول ➔</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {!showLocationCard && (
          <button
            type="button"
            onClick={() => setShowLocationCard(true)}
            className="absolute top-3 right-3 z-10 px-2 py-1 rounded-lg bg-[#1A3668]/95 hover:bg-[#14294E] text-[#C5A059] border border-[#C5A059]/50 backdrop-blur-md shadow-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer"
            title="إظهار بيانات الموقع"
          >
            <MapPin className="w-3 h-3" />
            <span>بيانات الموقع</span>
          </button>
        )}

        {/* 🎛️ Map Quick Navigation & Zoom Controls (Smaller & Sleeker) */}
        <div className="absolute bottom-3 left-2.5 sm:bottom-4 sm:left-3 z-10 flex flex-col gap-1">
          {/* Zoom In & Out Buttons */}
          <div className="flex flex-col bg-[#1A3668]/95 border border-[#C5A059]/40 rounded-lg shadow-md overflow-hidden backdrop-blur-md">
            <button
              id="map-zoom-in-btn"
              type="button"
              onClick={handleZoomIn}
              className="w-6 h-6 text-white hover:text-[#C5A059] hover:bg-white/10 transition-colors flex items-center justify-center cursor-pointer border-b border-white/10 touch-manipulation active:scale-90"
              title="تقريب الخريطة (+)"
              aria-label="تقريب الخريطة"
            >
              <Plus className="w-3 h-3 text-[#C5A059]" />
            </button>
            <button
              id="map-zoom-out-btn"
              type="button"
              onClick={handleZoomOut}
              className="w-6 h-6 text-white hover:text-[#C5A059] hover:bg-white/10 transition-colors flex items-center justify-center cursor-pointer touch-manipulation active:scale-90"
              title="إبعاد الخريطة (-)"
              aria-label="إبعاد الخريطة"
            >
              <Minus className="w-3 h-3 text-[#C5A059]" />
            </button>
          </div>

          {/* Fit Full Route Button */}
          <button
            id="map-fit-route-btn"
            type="button"
            onClick={handleFitRoute}
            className="px-2 py-1 rounded-lg bg-[#1A3668]/95 hover:bg-[#14294E] text-white border border-[#C5A059]/40 backdrop-blur-md shadow-md text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer touch-manipulation"
            title="عرض كامل المسار"
          >
            <Compass className="w-3 h-3 text-[#C5A059]" />
            <span>كامل المسار</span>
          </button>

          {/* Current Location Focus Button */}
          <button
            id="map-focus-current-btn"
            type="button"
            onClick={() => {
              const curIdx = dynamicStations.findIndex(
                (s) => s.status === 'current' || s.status === 'delayed' || s.status === 'paused'
              );
              const fallbackIdx =
                shipment.status === 'completed' ? Math.max(0, dynamicStations.length - 1) : 0;
              const resolvedIdx = curIdx !== -1 ? curIdx : fallbackIdx;
              handleSelectStation(dynamicStations[resolvedIdx], resolvedIdx, 7);
            }}
            className="px-2 py-1 rounded-lg bg-[#1A3668]/95 hover:bg-[#14294E] text-[#C5A059] border border-[#C5A059]/40 backdrop-blur-md shadow-md text-[10px] font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1 touch-manipulation"
            title="تحديد وإظهار بيانات موقع الشحنة الحالي"
          >
            <Navigation className="w-3 h-3" />
            <span>موقع الشحنة</span>
          </button>

          {/* Focus Al-Wadiah Border Post Button */}
          <button
            id="map-focus-alwadiah-btn"
            type="button"
            onClick={() => {
              const wadiahIdx = dynamicStations.findIndex((s) => s.stageNumber === 6);
              if (wadiahIdx !== -1) {
                handleSelectStation(dynamicStations[wadiahIdx], wadiahIdx, 7);
              }
            }}
            className="px-2 py-1 rounded-lg bg-[#1A3668]/95 hover:bg-[#14294E] text-[#C5A059] border border-[#C5A059]/50 backdrop-blur-md shadow-md text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer touch-manipulation"
            title="الانتقال المباشر وإظهار بيانات منفذ الوديعة الحدودي"
          >
            <span className="text-[10px]">🛂</span>
            <span>منفذ الوديعة</span>
          </button>
        </div>

        {/* Real Shipping Hubs Notice */}
        <div className="absolute bottom-4 right-3 z-10 hidden sm:flex items-center gap-1.5 bg-[#1A3668]/90 backdrop-blur-md text-white px-2.5 py-1 rounded-lg border border-[#C5A059]/30 text-[10px]">
          <Info className="w-3 h-3 text-[#C5A059]" />
          <span>تحكم يدوي: انقر أي زر أو محطة لعرض بيانات الموقع فوراً</span>
        </div>
      </div>

      {/* 🧭 Interactive Station Selector Bar (Touch Scroll) */}
      <div className="p-3 bg-white dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5 text-[11px]">
            <Layers className="w-3.5 h-3.5 text-[#C5A059]" />
            <span>محطات المسار (انقر أي محطة لإظهار بيانات موقعها فوراً):</span>
          </span>
          <span className="text-[#1A3668] dark:text-[#E6C275] font-mono text-[11px]">
            {completedRouteDistance.toLocaleString('ar-EG')} / {totalRouteDistance.toLocaleString('ar-EG')} كم
          </span>
        </div>

        {/* Horizontal Scrollable Station Pills (Smaller & Sleeker) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 select-none scrollbar-none">
          {dynamicStations.map((station, index) => {
            const isCurrent =
              station.status === 'current' ||
              station.status === 'delayed' ||
              station.status === 'paused';
            const isCompleted = station.status === 'completed';
            const isSelected = activeStationIndex === index;

            return (
              <button
                key={`${station.id || station.stageNumber}-${index}`}
                type="button"
                onClick={() => {
                  handleSelectStation(station, index, 7);
                }}
                className={`h-8 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer touch-manipulation active:scale-95 border ${
                  isSelected
                    ? 'bg-[#1A3668] text-[#E6C275] border-[#C5A059] shadow-sm ring-2 ring-[#C5A059]/40'
                    : isCurrent
                    ? 'bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border-[#C5A059]/50'
                    : isCompleted
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                    : 'bg-[#F3F4F6] dark:bg-[#132240] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
                title={`عرض بيانات موقع ${station.nameAr}`}
              >
                <span className="w-4 h-4 rounded-md bg-black/10 dark:bg-white/10 flex items-center justify-center text-[9px] font-mono">
                  {station.stageNumber}
                </span>
                <span className="whitespace-nowrap">{station.nameAr}</span>
                {isCompleted && <span className="text-emerald-600 dark:text-emerald-400 text-[10px]">✓</span>}
                {isCurrent && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full bg-[#C5A059] ${
                      station.status === 'paused' ? '' : 'animate-ping'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Interactive Segment Progress & Legend Footer */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Status Indicators */}
          <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-[#1A3668] dark:text-slate-300 font-bold">
            <div className="flex items-center gap-1.5">
              <span className="w-3.5 h-1.5 rounded-full bg-[#C5A059]" />
              <span>مسار مكتمل ({completedRouteDistance} كم)</span>
            </div>

            {shipment.status === 'completed' ? (
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="text-emerald-700 dark:text-emerald-300 font-black">
                  ✓ تم إكمال كامل المسار وتوصيل الطلب
                </span>
              </div>
            ) : shipment.status === 'paused' ? (
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-1.5 rounded-full bg-slate-400" />
                <span className="text-[#1A3668] dark:text-[#E6C275] font-black">
                  ⏸️ الشحنة متوقفة مؤقتاً عند هذه المحطة
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-1.5 rounded-full bg-[#E6C275] animate-pulse" />
                <span className="text-[#1A3668] dark:text-[#E6C275] font-black">
                  {shipment.status === 'delayed'
                    ? '⚠️ يوجد تأخير مؤقت في هذه المحطة'
                    : 'المسار الجاري حالياً (شحنتك هنا)'}
                </span>
              </div>
            )}

            {shipment.status !== 'completed' && (
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-1.5 rounded-full bg-slate-400 opacity-50" />
                <span className="text-slate-500">مسار متبقي</span>
              </div>
            )}
          </div>

          {/* Quick Timeline Link */}
          {onSelectStage && (
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('shipment-timeline-section');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
                onSelectStage(shipment.currentStageNumber || 1);
              }}
              className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>استعراض جدول المراحل التفصيلي ➔</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
