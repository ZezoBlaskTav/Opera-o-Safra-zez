import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  MapPin,
  RefreshCw,
  Sprout,
  Sun,
  Thermometer,
  Wind,
  XCircle,
} from 'lucide-react';
import type {
  ActiveTab,
  FarmState,
  FarmWeatherForecast,
  SprayWindowStatus,
  WeatherConditionType,
} from '../types/agro';
import {
  DEFAULT_FARM_CENTER,
  formatDateTimeBR,
  formatNumberBR,
  getGeoPolygonCentroid,
  svgPointsToGeo,
} from '../utils/geometry';
import { authorizedFetch } from '../firebase';

interface WeatherForecastCardProps {
  state: FarmState;
  onNavigate: (tab: ActiveTab, plotId?: string) => void;
  canPlanApplication?: boolean;
}

function WeatherIcon({
  type,
  className = 'w-5 h-5',
}: {
  type: WeatherConditionType;
  className?: string;
}) {
  switch (type) {
    case 'clear':
      return <Sun className={`${className} text-amber-500`} />;
    case 'partly_cloudy':
      return <CloudSun className={`${className} text-amber-500`} />;
    case 'cloudy':
      return <Cloud className={`${className} text-slate-500`} />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-400`} />;
    case 'rain':
      return <CloudRain className={`${className} text-sky-600`} />;
    case 'storm':
      return <CloudLightning className={`${className} text-indigo-600`} />;
  }
}

function sprayStatusStyles(status: SprayWindowStatus) {
  if (status === 'Favorável') {
    return {
      badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      box: 'bg-emerald-50/70 border-emerald-200',
      dot: 'bg-emerald-600',
      text: 'text-emerald-800',
      Icon: CheckCircle2,
    };
  }
  if (status === 'Atenção') {
    return {
      badge: 'bg-amber-50 text-amber-800 border-amber-200',
      box: 'bg-amber-50/70 border-amber-200',
      dot: 'bg-amber-500',
      text: 'text-amber-800',
      Icon: AlertTriangle,
    };
  }
  return {
    badge: 'bg-red-50 text-red-800 border-red-200',
    box: 'bg-red-50/70 border-red-200',
    dot: 'bg-red-600',
    text: 'text-red-800',
    Icon: XCircle,
  };
}

export const WeatherForecastCard: React.FC<WeatherForecastCardProps> = ({
  state,
  onNavigate,
  canPlanApplication = true,
}) => {
  const [weather, setWeather] = useState<FarmWeatherForecast | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const farmCenter = useMemo(() => {
    const allGeo = state.plots.flatMap((p) =>
      p.geoPolygon && p.geoPolygon.length >= 3
        ? p.geoPolygon
        : svgPointsToGeo(p.polygon)
    );
    const pt = allGeo.length > 0 ? getGeoPolygonCentroid(allGeo) : DEFAULT_FARM_CENTER;
    return {
      lat: Math.round(pt.lat * 1000) / 1000,
      lng: Math.round(pt.lng * 1000) / 1000,
    };
  }, [state.plots]);

  const loadWeather = useCallback(
    async (force = false) => {
      try {
        if (force) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
        setError(null);
        const params = new URLSearchParams({
          lat: String(farmCenter.lat),
          lng: String(farmCenter.lng),
        });
        if (force) params.set('refresh', '1');
        const res = await authorizedFetch(`/api/weather?${params.toString()}`);
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error || 'Falha ao obter dados climáticos.');
        }
        const data = (await res.json()) as FarmWeatherForecast;
        setWeather(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao consultar meteorologia.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [farmCenter.lat, farmCenter.lng]
  );

  useEffect(() => {
    void loadWeather(false);
  }, [loadWeather]);

  if (loading && !weather) {
    return (
      <section className="bg-white border border-neutral-200 rounded-xl p-5 animate-pulse">
        <div className="flex items-center justify-between mb-4">
          <div className="h-5 w-64 bg-neutral-200 rounded-md" />
          <div className="h-6 w-32 bg-neutral-200 rounded-md" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 h-28 bg-neutral-100 rounded-lg" />
          <div className="lg:col-span-7 h-28 bg-neutral-100 rounded-lg" />
        </div>
      </section>
    );
  }

  if (error && !weather) {
    return (
      <section className="bg-white border border-neutral-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            Meteorologia e Janela de Aplicação
          </h2>
          <p className="text-xs text-red-700 mt-1">{error}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadWeather(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-800 border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Tentar Novamente
        </button>
      </section>
    );
  }

  if (!weather) return null;

  const statusMeta = sprayStatusStyles(weather.sprayWindow.status);
  const StatusIcon = statusMeta.Icon;

  return (
    <section className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-semibold text-neutral-900">
              Clima da Fazenda & Janela de Aplicação
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium border rounded-md ${statusMeta.badge}`}
            >
              <StatusIcon className="w-3.5 h-3.5 shrink-0" />
              Pulverização {weather.sprayWindow.status}
            </span>
          </div>
          <p className="text-xs text-neutral-500 mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              {state.farmName} ({weather.location.lat.toFixed(3)}, {weather.location.lng.toFixed(3)})
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Atualizado {formatDateTimeBR(weather.updatedAt)} ({weather.source})
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadWeather(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          {canPlanApplication && (
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sprout className="w-3.5 h-3.5" />
              Planejar Aplicação
            </button>
          )}
        </div>
      </div>

      {/* Main Current Telemetry + Spraying Advisory */}
      <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Current Conditions & Microclimate Metrics */}
        <div className="xl:col-span-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-neutral-100 border border-neutral-200 flex items-center justify-center shrink-0">
                <WeatherIcon type={weather.current.conditionType} className="w-7 h-7" />
              </div>
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight text-neutral-900 font-mono tabular-nums">
                    {formatNumberBR(weather.current.temperatureC, 1)}°C
                  </span>
                  <span className="text-xs text-neutral-500 font-mono tabular-nums">
                    Sensação {formatNumberBR(weather.current.apparentTempC, 1)}°C
                  </span>
                </div>
                <p className="text-sm font-medium text-neutral-700 mt-0.5">
                  {weather.current.conditionLabel}
                </p>
              </div>
            </div>
          </div>

          {/* 4 Agronomic Telemetry Sub-metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5">
            <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200/80">
              <p className="text-[11px] text-neutral-500 flex items-center gap-1">
                <Wind className="w-3.5 h-3.5 text-neutral-500" />
                Vento ({weather.current.windDirectionLabel})
              </p>
              <p className="mt-1 text-sm font-semibold font-mono text-neutral-900 tabular-nums">
                {weather.current.windSpeedKmh} km/h
              </p>
              <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
                Rajadas {weather.current.windGustKmh} km/h
              </p>
            </div>

            <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200/80">
              <p className="text-[11px] text-neutral-500 flex items-center gap-1">
                <Droplets className="w-3.5 h-3.5 text-sky-600" />
                Umidade Relativa
              </p>
              <p className="mt-1 text-sm font-semibold font-mono text-neutral-900 tabular-nums">
                {weather.current.humidityPct}%
              </p>
              <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
                Orvalho {formatNumberBR(weather.current.dewPointC, 1)}°C
              </p>
            </div>

            <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200/80">
              <p className="text-[11px] text-neutral-500 flex items-center gap-1">
                <Thermometer className="w-3.5 h-3.5 text-amber-600" />
                Delta-T (Evap.)
              </p>
              <p className="mt-1 text-sm font-semibold font-mono text-neutral-900 tabular-nums">
                {formatNumberBR(weather.current.deltaTC, 1)} °C
              </p>
              <p className="text-[11px] text-neutral-500">
                {weather.current.deltaTC >= 2 && weather.current.deltaTC <= 8
                  ? 'Faixa ideal (2–8°C)'
                  : 'Fora da faixa ideal'}
              </p>
            </div>

            <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200/80">
              <p className="text-[11px] text-neutral-500 flex items-center gap-1">
                <CloudRain className="w-3.5 h-3.5 text-sky-600" />
                Precipitação Atual
              </p>
              <p className="mt-1 text-sm font-semibold font-mono text-neutral-900 tabular-nums">
                {formatNumberBR(weather.current.precipitationMm, 1)} mm
              </p>
              <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
                Nuvens {weather.current.cloudCoverPct}%
              </p>
            </div>
          </div>
        </div>

        {/* Right: Agronomic Spray Decision & Next 18h Windows */}
        <div className="xl:col-span-7 flex flex-col justify-between gap-4">
          <div className={`p-3.5 rounded-lg border ${statusMeta.box}`}>
            <div className="flex items-start gap-2.5">
              <StatusIcon className={`w-4 h-4 mt-0.5 shrink-0 ${statusMeta.text}`} />
              <div className="min-w-0">
                <p className={`text-xs font-semibold ${statusMeta.text}`}>
                  {weather.sprayWindow.headline}
                </p>
                <ul className="mt-1.5 space-y-1 text-xs text-neutral-700">
                  {weather.sprayWindow.reasons.map((reason, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {reason}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Upcoming 3-hour Spraying Windows */}
          <div>
            <p className="text-xs font-medium text-neutral-500 mb-2">
              Janelas de Aplicação nas Próximas Horas
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {weather.hourly.map((slot) => {
                const slotMeta = sprayStatusStyles(slot.sprayStatus);
                return (
                  <div
                    key={slot.timeIso}
                    className="p-2.5 rounded-lg border border-neutral-200 bg-neutral-50/70 flex flex-col items-center text-center"
                  >
                    <span className="text-xs font-mono font-semibold text-neutral-900">
                      {slot.hourLabel}
                    </span>
                    <div className="my-1.5">
                      <WeatherIcon type={slot.conditionType} className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-medium text-neutral-900 tabular-nums">
                      {formatNumberBR(slot.temperatureC, 0)}°C
                    </span>
                    <span className="text-[11px] text-neutral-500 font-mono tabular-nums mt-0.5">
                      {slot.windSpeedKmh} km/h
                    </span>
                    <span className="text-[11px] text-sky-700 font-mono tabular-nums">
                      {slot.rainProbPct}% chuva
                    </span>
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-neutral-700">
                      <span className={`w-1.5 h-1.5 rounded-full ${slotMeta.dot}`} />
                      {slot.sprayStatus}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom 5-Day Forecast Strip */}
      <div className="px-5 py-3.5 bg-neutral-50/70 border-t border-neutral-200">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {weather.daily.map((day) => (
            <div
              key={day.dateIso}
              className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-neutral-200/80 rounded-lg"
            >
              <div className="flex items-center gap-2 min-w-0">
                <WeatherIcon type={day.conditionType} className="w-4 h-4 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-neutral-900 truncate">
                    {day.dayLabel}
                  </p>
                  <p className="text-[11px] text-neutral-500 truncate">
                    {day.rainProbPct}% · {formatNumberBR(day.precipitationMm, 1)} mm
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0 font-mono tabular-nums">
                <p className="text-xs font-semibold text-neutral-900">
                  {formatNumberBR(day.tempMaxC, 0)}°
                </p>
                <p className="text-[11px] text-neutral-500">
                  {formatNumberBR(day.tempMinC, 0)}°
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
