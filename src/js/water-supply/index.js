/**
 * Öffentliche Hauptexporte von `openfiremap-water-supply`.
 */
export { haversineDistanceM, bearingDeg, compassLabelDe, polylineLengthM, resamplePolyline, latLonToTilePixel } from './geo.js';
export { DEFAULT_HYDRAULICS, frictionLossPer100mBar, calculateWaterSupply } from './hydraulics.js';
export { DEFAULT_TERRARIUM_URL, DEFAULT_ELEVATION_ZOOM, terrariumRgbToMeters, metersToTerrariumRgb, createTerrariumTileProvider, sampleElevationProfile } from './elevation.js';
export { DEFAULT_BROUTER_URL, DEFAULT_OSRM_BASE_URL, DEFAULT_PHOTON_URL, DEFAULT_PHOTON_REVERSE_URL, BROUTER_PROFILE_TRACKS, BROUTER_PROFILE_SW, extractBrouterObstacles, findViaInsertIndex, routeHoseLine, geocodePlace, reverseGeocodePlace } from './routing.js';
export {
  classifyVectorObstacleFeature,
  segmentIntersection,
  findVectorObstaclesInFeatures,
  detectVectorObstaclesFromMap,
  mergeObstaclesIntoPlan
} from './vector-obstacles.js';
export { planWaterSupply, recalculatePlanHydraulics } from './planner.js';
export {
  DEFAULT_COMPARE_MAX_CANDIDATES,
  MAX_COMPARE_CANDIDATES,
  DEFAULT_COMPARE_RADIUS_M,
  parseDiameterMm,
  parseVolumeM3,
  isWaterSourceElement,
  extractWaterSources,
  selectWaterSourceCandidates,
  compareWaterSources
} from './compare.js';
export {
  WATER_SUPPLY_TOOL_SCHEMA,
  COMPARE_WATER_SOURCES_TOOL_SCHEMA,
  SYSTEM_PROMPT_SNIPPET,
  formatPlanSummary,
  formatComparisonSummary
} from './tool-schema.js';
