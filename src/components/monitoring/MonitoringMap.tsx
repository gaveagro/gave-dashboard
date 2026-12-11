import React, { useRef, useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useLanguage } from '@/contexts/LanguageContext';
import { MapPin } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ensureLeafletDefaultIcon, escapeHtml, normalizeGeoJson, plotPinIcon, toLatLng } from '@/lib/mapUtils';

export interface OverviewPlot {
  id: string;
  name: string;
  location?: string | null;
  area?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
}

interface MonitoringMapProps {
  plots?: OverviewPlot[];
  /** plot_id -> GeoJSON boundary, drawn when the map is zoomed in */
  polygons?: Record<string, unknown>;
  selectedId?: string | null;
  onSelectPlot?: (plotId: string) => void;
  /** Demo accounts: cap zoom so exact locations aren't exposed */
  approximate?: boolean;
  title?: string;
  heightClass?: string;
}

const EMPTY_POLYGONS: Record<string, unknown> = {};
const ESRI_IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_PLACES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';

const MonitoringMap: React.FC<MonitoringMapProps> = ({
  plots = [],
  polygons = EMPTY_POLYGONS,
  selectedId = null,
  onSelectPlot,
  approximate = false,
  title,
  heightClass = 'h-[400px]',
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const [ready, setReady] = useState(false);
  const { t } = useLanguage();
  const onSelectRef = useRef(onSelectPlot);
  onSelectRef.current = onSelectPlot;

  const located = plots.filter((p) => toLatLng(p.latitude, p.longitude));
  const missing = plots.length - located.length;

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;
    ensureLeafletDefaultIcon();
    const map = L.map(mapContainer.current, {
      center: [22.0, -99.6], // Huasteca / Altiplano potosino
      zoom: 8,
      zoomControl: true,
      scrollWheelZoom: false,
      maxZoom: approximate ? 10 : 19,
    });
    L.tileLayer(ESRI_IMAGERY, { attribution: 'Tiles &copy; Esri', maxZoom: 19, maxNativeZoom: 18 }).addTo(map);
    L.tileLayer(ESRI_PLACES, { maxZoom: 19, maxNativeZoom: 18 }).addTo(map);
    mapRef.current = map;
    setReady(true);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(mapContainer.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
      setReady(false);
    };
  }, [approximate]);

  // Markers + boundaries
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const layers: L.Layer[] = [];
    markersRef.current.clear();
    const coords: [number, number][] = [];

    plots.forEach((plot) => {
      const pos = toLatLng(plot.latitude, plot.longitude);
      if (!pos) return;
      coords.push(pos);

      if (!approximate) {
        const geo = normalizeGeoJson(polygons[plot.id]);
        if (geo) {
          layers.push(
            L.geoJSON(geo, {
              style: { color: 'hsl(142 76% 46%)', weight: 2, fillOpacity: 0.12 },
            })
              .on('click', () => onSelectRef.current?.(plot.id))
              .addTo(map)
          );
        }
      }

      const area = plot.area != null && plot.area !== '' ? `${Number(plot.area).toLocaleString()} ha` : '';
      const marker = L.marker(pos, { icon: plotPinIcon(plot.name, { active: plot.id === selectedId }), title: plot.name, riseOnHover: true })
        .bindTooltip(
          `<strong>${escapeHtml(plot.name)}</strong>${plot.location ? `<br/>${escapeHtml(plot.location)}` : ''}${area ? `<br/>${escapeHtml(area)}` : ''}`,
          { direction: 'top', offset: [0, -30] }
        )
        .on('click', () => onSelectRef.current?.(plot.id))
        .addTo(map);
      markersRef.current.set(plot.id, marker);
      layers.push(marker);
    });

    if (coords.length > 0) {
      map.fitBounds(L.latLngBounds(coords).pad(0.15), { maxZoom: approximate ? 9 : 14 });
    }

    return () => layers.forEach((l) => l.remove());
    // selectedId handled in its own effect to avoid refitting on every selection
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plots, polygons, approximate, ready]);

  // Highlight the selected plot
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const plot = plots.find((p) => p.id === id);
      if (!plot) return;
      marker.setIcon(plotPinIcon(plot.name, { active: id === selectedId }));
      if (id === selectedId) marker.setZIndexOffset(1000);
      else marker.setZIndexOffset(0);
    });
  }, [selectedId, plots]);

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <MapPin className="h-4 w-4 text-primary" />
            {title ?? t('monitoring.plotsOverview')}
          </CardTitle>
          <Badge variant="outline" className="text-primary border-primary">
            {located.length} {t('nav.plots')}
          </Badge>
        </div>
        {(onSelectPlot || missing > 0) && (
          <p className="text-xs text-muted-foreground">
            {onSelectPlot ? t('map.overviewHint') : ''}
            {missing > 0 ? `${onSelectPlot ? ' · ' : ''}${missing} ${t('map.noCoordinates').toLowerCase()}` : ''}
          </p>
        )}
      </CardHeader>
      <CardContent className="p-4 pt-2">
        <div ref={mapContainer} className={`w-full ${heightClass} rounded-lg overflow-hidden`} />
      </CardContent>
    </Card>
  );
};

export default MonitoringMap;
