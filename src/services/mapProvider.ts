/**
 * Map Provider Service & Tile Configuration
 * Provides seamless abstraction for Satellite and Map imagery
 */

export type MapViewMode = 'satellite' | 'street';

export interface MapLayerConfig {
  name: string;
  url: string;
  options: {
    maxZoom: number;
    minZoom: number;
    attribution: string;
    subdomains?: string[];
    ext?: string;
  };
}

export interface MapProvider {
  getSatelliteLayer: () => MapLayerConfig;
  getSatelliteOverlayLayer?: () => MapLayerConfig;
  getStreetLayer: () => MapLayerConfig;
}

export const DefaultMapProvider: MapProvider = {
  getSatelliteLayer: () => ({
    name: 'ArcGIS World Imagery (High-Res Satellite)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxZoom: 19,
      minZoom: 2,
      attribution: 'Esri, Maxar, Earthstar Geographics, CNES/Airbus DS, USDA, USGS, AeroGRID, IGN, IGP',
    },
  }),

  // Optional labels/borders overlay for crystal clear geography over satellite images
  getSatelliteOverlayLayer: () => ({
    name: 'Esri Boundaries and Places',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxZoom: 19,
      minZoom: 2,
      attribution: 'Esri, HERE, Garmin',
    },
  }),

  getStreetLayer: () => ({
    name: 'CartoDB Voyager (Premium Clean Navigation)',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    options: {
      maxZoom: 19,
      minZoom: 2,
      subdomains: ['a', 'b', 'c', 'd'],
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    },
  }),
};
