import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Layers, Maximize2, Minimize2, Map as MapIcon, Mountain, Crosshair } from 'lucide-react';
import NDVITimeSlider from '@/components/monitoring/NDVITimeSlider';
import { AgromonitoringData, AgromonitoringPolygon } from '@/lib/agromonitoring';
import { useLanguage } from '@/contexts/LanguageContext';
import { ensureLeafletDefaultIcon, escapeHtml, normalizeGeoJson, plotPinIcon, toLatLng } from '@/lib/mapUtils';

interface PlotMapProps {
  latitude: number | string | null;
  longitude: number | string | null;
  name: string;
  plotId?: string;
  polygon?: AgromonitoringPolygon | null;
  satelliteHistory?: AgromonitoringData[];
  /** Hide the exact location (demo accounts): no pin, coarse zoom. */
  approximate?: boolean;
}

type BaseLayer = 'satellite' | 'street' | 'hybrid';

const ESRI_IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_PLACES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const ESRI_ROADS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}';
const OSM = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const APPROX_RADIUS_M = 2500;
const EMPTY_HISTORY: AgromonitoringData[] = [];

const PlotMap: React.FC<PlotMapProps> = ({
  latitude,
  longitude,
  name,
  polygon,
  satelliteHistory = EMPTY_HISTORY,
  approximate = false,
}) => {
  const { t } = useLanguage();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.Layer | null>(null);
  const featureLayerRef = useRef<L.Layer | null>(null);
  const polygonBoundsRef = useRef<L.LatLngBounds | null>(null);
  const overlayLayerRef = useRef<L.ImageOverlay | null>(null);

  const [visible, setVisible] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [baseLayer, setBaseLayer] = useState<BaseLayer>('hybrid');
  const [fullscreen, setFullscreen] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [activeFrame, setActiveFrame] = useState<AgromonitoringData | null>(null);

  const position = useMemo(() => toLatLng(latitude, longitude), [latitude, longitude]);
  const geo = useMemo(() => (approximate ? null : normalizeGeoJson(polygon?.geo_json)), [polygon, approximate]);

  // Lazy mount: only init the map once the card scrolls into view
  useEffect(() => {
    if (!containerRef.current || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [visible]);

  // Initialize map once
  useEffect(() => {
    if (!visible || !containerRef.current || mapRef.current) return;
    ensureLeafletDefaultIcon();
    const map = L.map(containerRef.current, {
      center: position ?? [21.98, -99.5],
      zoom: position ? 15 : 7,
      zoomControl: true,
      scrollWheelZoom: false, // don't hijack page scroll; ctrl/cmd + wheel or buttons still zoom
    });
    L.control.scale({ imperial: false, metric: true }).addTo(map);
    mapRef.current = map;
    setMapReady(true);

    // The container can be resized (fullscreen, collapsibles, responsive grid)
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      featureLayerRef.current = null;
      overlayLayerRef.current = null;
      polygonBoundsRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Base layer (satellite / hybrid / street)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (baseLayerRef.current) map.removeLayer(baseLayerRef.current);
    setTilesFailed(false);

    const onTileError = () => setTilesFailed(true);
    let layer: L.Layer;
    if (baseLayer === 'street') {
      layer = L.tileLayer(OSM, { attribution: '&copy; OpenStreetMap contributors', maxZoom: 19 }).on('tileerror', onTileError);
    } else {
      const imagery = L.tileLayer(ESRI_IMAGERY, {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
        maxNativeZoom: 18,
      }).on('tileerror', onTileError);
      const parts: L.Layer[] = [imagery];
      if (baseLayer === 'hybrid') {
        parts.push(L.tileLayer(ESRI_ROADS, { maxZoom: 19, maxNativeZoom: 18 }));
        parts.push(L.tileLayer(ESRI_PLACES, { maxZoom: 19, maxNativeZoom: 18 }));
      }
      layer = L.layerGroup(parts);
    }
    layer.addTo(map);
    baseLayerRef.current = layer;
  }, [baseLayer, mapReady]);

  // Plot geometry: polygon when we have one, otherwise a pin (or an approximate circle).
  // Re-runs when monitoring data arrives after the map was already mounted.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    featureLayerRef.current?.remove();
    featureLayerRef.current = null;
    polygonBoundsRef.current = null;

    if (geo) {
      try {
        const layer = L.geoJSON(geo, {
          style: {
            color: 'hsl(142 76% 46%)',
            weight: 2.5,
            opacity: 0.95,
            fillColor: 'hsl(142 76% 45%)',
            fillOpacity: 0.15,
          },
        }).bindTooltip(escapeHtml(name), { sticky: true });
        layer.addTo(map);
        featureLayerRef.current = layer;
        const bounds = layer.getBounds();
        if (bounds.isValid()) {
          polygonBoundsRef.current = bounds;
          map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
          return;
        }
      } catch (err) {
        console.warn('PlotMap: failed to render polygon', err);
      }
    }

    if (!position) return;
    if (approximate) {
      featureLayerRef.current = L.circle(position, {
        radius: APPROX_RADIUS_M,
        color: 'hsl(142 76% 46%)',
        weight: 1.5,
        fillOpacity: 0.1,
        dashArray: '4 4',
      }).addTo(map);
      map.setView(position, 12);
      return;
    }
    featureLayerRef.current = L.marker(position, { icon: plotPinIcon(name), title: name })
      .bindPopup(
        `<div style="padding:2px 4px"><strong>${escapeHtml(name)}</strong><br/><span style="font-size:11px;color:#666">${position[0].toFixed(5)}°, ${position[1].toFixed(5)}°</span></div>`,
        { offset: [0, -28] }
      )
      .addTo(map);
    map.setView(position, 16);
  }, [geo, position, name, approximate, mapReady]);

  // NDVI image overlay for the active frame (only meaningful over a real polygon)
  useEffect(() => {
    const map = mapRef.current;
    overlayLayerRef.current?.remove();
    overlayLayerRef.current = null;
    if (!map || !mapReady || !polygonBoundsRef.current) return;
    const url = activeFrame?.satellite_image_url;
    if (!url || /\{[xyz]\}/.test(url)) return; // tile templates can't be drawn as a single image
    overlayLayerRef.current = L.imageOverlay(url, polygonBoundsRef.current, { opacity: 0.7 }).addTo(map);
  }, [activeFrame, geo, mapReady]);

  // Esc closes fullscreen; lock page scroll while it's open
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFullscreen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    mapRef.current?.scrollWheelZoom.enable();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      mapRef.current?.scrollWheelZoom.disable();
    };
  }, [fullscreen]);

  const recenter = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (polygonBoundsRef.current) map.fitBounds(polygonBoundsRef.current, { padding: [40, 40], maxZoom: 18 });
    else if (position) map.setView(position, approximate ? 12 : 16);
  }, [position, approximate]);

  const hasHistory = !approximate && !!geo && satelliteHistory.length > 0;

  return (
    <div className={fullscreen ? 'fixed inset-0 z-50 bg-background p-4 flex flex-col' : 'relative w-full'}>
      <div className={fullscreen ? 'relative w-full flex-1 min-h-0' : 'relative w-full'}>
        <div
          ref={containerRef}
          className={
            fullscreen
              ? 'w-full h-full rounded-lg overflow-hidden border'
              : 'w-full h-64 md:h-80 lg:h-96 rounded-lg overflow-hidden border border-muted'
          }
          role="region"
          aria-label={`${t('plots.plotLocation')}: ${name}`}
        >
          {!visible && (
            <div className="w-full h-full flex items-center justify-center bg-muted/20 text-xs text-muted-foreground">
              {t('map.loadingOnScroll')}
            </div>
          )}
        </div>

        {visible && (
          <Card className="absolute top-3 right-3 z-[1000] p-1 bg-background/95 backdrop-blur-sm shadow-md">
            <div className="flex gap-1">
              {([
                { id: 'satellite', icon: Layers, label: t('map.satellite') },
                { id: 'hybrid', icon: MapIcon, label: t('map.hybrid') },
                { id: 'street', icon: Mountain, label: t('map.street') },
              ] as const).map((opt) => (
                <Button
                  key={opt.id}
                  size="sm"
                  variant={baseLayer === opt.id ? 'default' : 'ghost'}
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setBaseLayer(opt.id)}
                  title={opt.label}
                  aria-pressed={baseLayer === opt.id}
                >
                  <opt.icon className="h-3 w-3 md:mr-1" />
                  <span className="hidden md:inline">{opt.label}</span>
                </Button>
              ))}
              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={recenter} title={t('map.recenter')}>
                <Crosshair className="h-3 w-3" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                onClick={() => setFullscreen((f) => !f)}
                title={fullscreen ? t('map.exitFullscreen') : t('map.fullscreen')}
              >
                {fullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              </Button>
            </div>
          </Card>
        )}

        {visible && approximate && (
          <div className="absolute top-3 left-14 z-[1000] rounded-md bg-background/90 px-2 py-1 text-[11px] text-muted-foreground shadow">
            {t('map.approximate')}
          </div>
        )}

        {visible && tilesFailed && (
          <div className="absolute top-3 left-14 z-[1000] rounded-md bg-background/90 px-2 py-1 text-[11px] text-muted-foreground shadow">
            {t('map.tilesError')}
          </div>
        )}

        {hasHistory && (
          <div className="absolute bottom-3 left-3 right-3 z-[1000] md:left-auto md:right-3 md:w-80">
            <NDVITimeSlider history={satelliteHistory} onFrameChange={setActiveFrame} />
          </div>
        )}
      </div>
    </div>
  );
};

export default PlotMap;
