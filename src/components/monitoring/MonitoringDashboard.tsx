import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RefreshCw, Map, Satellite, Ruler, CalendarClock } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useDemo } from '@/contexts/DemoContext';
import MonitoringMap from './MonitoringMap';
import { syncAllData } from '@/lib/agromonitoring';

interface MonitoringDashboardProps {
  /** kept for backwards compatibility; the dashboard now covers every plot */
  plotId?: string;
  plotName?: string;
}

/**
 * Portfolio-level monitoring summary. Every number here comes from the
 * database; when there's no data we say so instead of showing placeholders.
 */
const MonitoringDashboard: React.FC<MonitoringDashboardProps> = () => {
  const { t, language } = useLanguage();
  const { profile } = useAuth();
  const { isDemoMode } = useDemo();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isAdmin = profile?.role === 'admin';
  const isDemoUser = profile?.role === 'demo' || isDemoMode;

  const { data: plots } = useQuery({
    queryKey: ['plots-for-monitoring'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('plots')
        .select('id, name, location, latitude, longitude, area, status')
        .order('name');
      if (error) throw error;
      return data || [];
    },
    staleTime: 60 * 1000,
  });

  const { data: polygons } = useQuery({
    queryKey: ['monitoring-polygons'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('agromonitoring_polygons')
        .select('plot_id, polygon_id, geo_json');
      if (error) throw error;
      return data || [];
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: lastReading } = useQuery({
    queryKey: ['monitoring-last-reading'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('agromonitoring_data')
        .select('measurement_date')
        .order('measurement_date', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data?.measurement_date ?? null;
    },
    staleTime: 5 * 60 * 1000,
  });

  const polygonsByPlot = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const p of polygons ?? []) if (p.plot_id) out[p.plot_id] = p.geo_json;
    return out;
  }, [polygons]);

  const totalHa = (plots ?? []).reduce((sum, p) => sum + (Number(p.area) || 0), 0);
  const connected = Object.keys(polygonsByPlot).length;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await syncAllData();
      await queryClient.invalidateQueries({ queryKey: ['monitoring-last-reading'] });
      await queryClient.invalidateQueries({ queryKey: ['plots-monitoring'] });
      toast.success(t('monitoring.updateData'));
    } catch (error) {
      console.error('Error refreshing data:', error);
      toast.error((error as Error)?.message ?? 'Error');
    } finally {
      setIsRefreshing(false);
    }
  };

  const fmtDate = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString(language === 'en' ? 'en-US' : 'es-MX', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  const metrics = [
    { title: t('monitoring.monitoredPlots'), value: plots?.length ?? '—', icon: Map },
    { title: t('monitoring.totalArea'), value: plots ? `${totalHa.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha` : '—', icon: Ruler },
    { title: t('monitoring.connectedPlots'), value: polygons ? `${connected} / ${plots?.length ?? 0}` : '—', icon: Satellite },
    { title: t('monitoring.lastUpdateLabel'), value: lastReading ? fmtDate(lastReading) : t('monitoring.noData'), icon: CalendarClock },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Satellite className="h-5 w-5 text-primary" />
                {t('monitoring.monitoringCenter')}
                {lastReading && (
                  <Badge variant="default" className="bg-green-600">
                    {t('monitoring.systemActive')}
                  </Badge>
                )}
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-1">{t('monitoring.integratedDescription')}</p>
            </div>
            {isAdmin && (
              <Button onClick={handleRefresh} disabled={isRefreshing} variant="outline">
                <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
                {t('monitoring.updateData')}
              </Button>
            )}
          </div>
        </CardHeader>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map((m) => (
          <Card key={m.title}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <m.icon className="h-7 w-7 text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="text-xl md:text-2xl font-bold truncate">{m.value}</div>
                  <div className="text-xs md:text-sm text-muted-foreground">{m.title}</div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <MonitoringMap
        plots={plots ?? []}
        polygons={polygonsByPlot}
        approximate={isDemoUser}
        onSelectPlot={(id) => navigate(`/plots#plot-${id}`)}
      />
    </div>
  );
};

export default MonitoringDashboard;
