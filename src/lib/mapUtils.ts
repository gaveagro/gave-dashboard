import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

/**
 * Leaflet guesses its default marker image path from CSS. With Vite the image
 * is inlined as a data: URI, so Leaflet ends up requesting
 * "data:image/png;base64,...marker-icon.png" and every default marker renders
 * as a broken image. Point it to the bundled assets explicitly.
 */
let defaultIconPatched = false;
export const ensureLeafletDefaultIcon = () => {
  if (defaultIconPatched) return;
  delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
  });
  defaultIconPatched = true;
};

export const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Coerce numeric strings (Postgres numeric) and reject 0,0 / out-of-range values. */
export const toLatLng = (lat: unknown, lng: unknown): [number, number] | null => {
  const la = typeof lat === 'string' ? parseFloat(lat) : Number(lat);
  const ln = typeof lng === 'string' ? parseFloat(lng) : Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la === 0 && ln === 0) return null;
  if (Math.abs(la) > 90 || Math.abs(ln) > 180) return null;
  return [la, ln];
};

/** Accepts Feature, FeatureCollection, Polygon or MultiPolygon GeoJSON (or a JSON string of it). */
export const normalizeGeoJson = (raw: unknown): GeoJSON.GeoJsonObject | null => {
  type Geo = { type?: string; coordinates?: unknown; geometry?: Geo; features?: { geometry?: Geo }[] };
  let geo: Geo | null = raw as Geo;
  if (typeof geo === 'string') {
    try {
      geo = JSON.parse(geo) as Geo;
    } catch {
      return null;
    }
  }
  if (!geo || typeof geo !== 'object') return null;
  const okGeometry = (g?: Geo) =>
    g && (g.type === 'Polygon' || g.type === 'MultiPolygon') && Array.isArray(g.coordinates);
  const out = geo as unknown as GeoJSON.GeoJsonObject;
  if (geo.type === 'Feature') return okGeometry(geo.geometry) ? out : null;
  if (geo.type === 'FeatureCollection') {
    return Array.isArray(geo.features) && geo.features.some((f) => okGeometry(f?.geometry)) ? out : null;
  }
  return okGeometry(geo) ? out : null;
};

/** Branded pill marker with the plot name (Airbnb/Kiwi-style labelled pins). */
export const plotPinIcon = (label: string, opts: { active?: boolean } = {}) =>
  L.divIcon({
    className: 'gave-plot-pin',
    html: `<div class="gave-plot-pin__wrap${opts.active ? ' is-active' : ''}"><div class="gave-plot-pin__pill"><span class="gave-plot-pin__dot"></span>${escapeHtml(label)}</div><div class="gave-plot-pin__tip"></div></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
