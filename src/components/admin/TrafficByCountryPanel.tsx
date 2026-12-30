'use client';

import React, { useMemo, useState } from 'react';
import {
  Globe,
  Search,
  TrendingUp,
  Users,
  Eye,
  ChevronDown,
  ChevronUp,
  Loader2,
  BarChart3,
  PieChart as PieChartIcon,
  Activity,
  Crown,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  LabelList,
  CartesianGrid,
  PieChart,
  Pie,
  AreaChart,
  Area,
} from 'recharts';
import CountryFlag, { getCountryNamePt, resolveCountryCode } from '@/components/CountryFlag';

export interface CountryTrafficStat {
  country: string;
  views: number;
  uniqueVisitors: number;
  percentage: number;
  lastVisit?: string;
}

interface TrafficByCountryPanelProps {
  countryStats: CountryTrafficStat[];
  totalCountries: number;
  totalViews: number;
  totalUniqueVisitors: number;
  topTimelineCountries?: string[];
  countryTimeline?: Array<Record<string, string | number>>;
  period: 'today' | 'week' | 'month' | 'all';
  onPeriodChange: (period: 'today' | 'week' | 'month' | 'all') => void;
  isLoading?: boolean;
  formatValue?: (val: number | string) => string | number;
}

const CHART_COLORS = [
  '#4f46e5', // indigo-600
  '#0ea5e9', // sky-500
  '#10b981', // emerald-500
  '#f59e0b', // amber-500
  '#8b5cf6', // violet-500
  '#ec4899', // pink-500
  '#14b8a6', // teal-500
  '#64748b', // slate-500
];

function formatShortDate(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [, m, d] = isoDate.split('-');
  return `${d}/${m}`;
}

export default function TrafficByCountryPanel({
  countryStats,
  totalCountries,
  totalViews,
  totalUniqueVisitors,
  topTimelineCountries = [],
  countryTimeline = [],
  period,
  onPeriodChange,
  isLoading = false,
  formatValue = (v) => v,
}: TrafficByCountryPanelProps) {
  const [metric, setMetric] = useState<'views' | 'uniqueVisitors'>('views');
  const [chartType, setChartType] = useState<'bar' | 'donut' | 'trend'>('bar');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const sortedStats = useMemo(() => {
    const list = [...countryStats].map((item) => {
      const code = resolveCountryCode(item.country);
      return {
        ...item,
        country: code,
        name: getCountryNamePt(code),
      };
    });

    list.sort((a, b) =>
      metric === 'views'
        ? b.views - a.views || b.uniqueVisitors - a.uniqueVisitors
        : b.uniqueVisitors - a.uniqueVisitors || b.views - a.views
    );

    if (!searchQuery.trim()) return list;
    const q = searchQuery.trim().toLowerCase();
    return list.filter(
      (c) => c.name.toLowerCase().includes(q) || c.country.toLowerCase().includes(q)
    );
  }, [countryStats, metric, searchQuery]);

  const topPodium = useMemo(() => {
    return sortedStats.filter((c) => c.country !== 'XX').slice(0, 3);
  }, [sortedStats]);

  const topCountry = topPodium[0] || sortedStats[0] || null;

  const internationalSummary = useMemo(() => {
    let mzViews = 0;
    let intlViews = 0;
    for (const c of countryStats) {
      const code = resolveCountryCode(c.country);
      if (code === 'MZ') mzViews += c.views;
      else if (code !== 'XX') intlViews += c.views;
    }
    const knownTotal = mzViews + intlViews;
    const intlPct = knownTotal > 0 ? Math.round((intlViews / knownTotal) * 1000) / 10 : 0;
    return { mzViews, intlViews, intlPct };
  }, [countryStats]);

  const maxMetricValue = useMemo(() => {
    if (sortedStats.length === 0) return 1;
    return Math.max(
      1,
      ...sortedStats.map((c) => (metric === 'views' ? c.views : c.uniqueVisitors))
    );
  }, [sortedStats, metric]);

  const barChartData = useMemo(() => {
    return sortedStats.slice(0, 8).map((c) => ({
      code: c.country,
      name: c.name,
      shortName: c.name.length > 14 ? `${c.name.slice(0, 12)}…` : c.name,
      value: metric === 'views' ? c.views : c.uniqueVisitors,
      views: c.views,
      uniqueVisitors: c.uniqueVisitors,
      percentage: c.percentage,
    }));
  }, [sortedStats, metric]);

  const donutChartData = useMemo(() => {
    const top5 = sortedStats.slice(0, 5);
    const rest = sortedStats.slice(5);
    const items = top5.map((c, idx) => ({
      code: c.country,
      name: c.name,
      value: metric === 'views' ? c.views : c.uniqueVisitors,
      views: c.views,
      uniqueVisitors: c.uniqueVisitors,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));
    const restValue = rest.reduce(
      (sum, c) => sum + (metric === 'views' ? c.views : c.uniqueVisitors),
      0
    );
    if (restValue > 0) {
      items.push({
        code: 'OUTROS',
        name: `Outros (${rest.length})`,
        value: restValue,
        views: rest.reduce((s, c) => s + c.views, 0),
        uniqueVisitors: rest.reduce((s, c) => s + c.uniqueVisitors, 0),
        color: '#94a3b8',
      });
    }
    const sumTotal = items.reduce((s, i) => s + i.value, 0) || 1;
    return items.map((i) => ({
      ...i,
      pct: Math.round((i.value / sumTotal) * 1000) / 10,
    }));
  }, [sortedStats, metric]);

  const visibleList = showAll ? sortedStats : sortedStats.slice(0, 8);

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden mb-6 sm:mb-8">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-center justify-between px-4 sm:px-6 py-4 border-b border-gray-100 bg-gray-50/80 gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-gray-900 text-sm sm:text-base">
                Tráfego por País de Origem
              </h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                {formatValue(totalCountries)} {totalCountries === 1 ? 'país' : 'países'}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-gray-500">
              Alcance geográfico e comparação visual de qual país mais acede à WeHost
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Alternar Métrica */}
          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-[11px] font-semibold bg-white">
            <button
              type="button"
              onClick={() => setMetric('views')}
              className={`px-2.5 py-1.5 flex items-center gap-1 transition cursor-pointer ${
                metric === 'views'
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Visualizações</span>
            </button>
            <button
              type="button"
              onClick={() => setMetric('uniqueVisitors')}
              className={`px-2.5 py-1.5 flex items-center gap-1 transition cursor-pointer ${
                metric === 'uniqueVisitors'
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Únicos</span>
            </button>
          </div>

          {/* Período */}
          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-[11px] font-semibold bg-white">
            {(['today', 'week', 'month', 'all'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onPeriodChange(p)}
                className={`px-2.5 py-1.5 transition cursor-pointer ${
                  period === p
                    ? 'bg-primary-600 text-white font-bold'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                {p === 'today' ? 'Hoje' : p === 'week' ? '7 dias' : p === 'month' ? '30 dias' : 'Todo'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Pódio Top 3 + Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 p-4 sm:p-5 border-b border-gray-100 bg-white">
        {/* País Líder (#1) */}
        <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/90 to-white p-3.5 flex items-center gap-3 shadow-xs">
          {topCountry ? (
            <>
              <div className="relative shrink-0">
                <CountryFlag code={topCountry.country} size="lg" />
                <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center shadow-xs">
                  <Crown className="w-3 h-3" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-wider font-bold text-indigo-600">
                  1º Lugar — País que mais visita
                </p>
                <p className="text-sm sm:text-base font-extrabold text-gray-900 truncate">
                  {topCountry.name}
                </p>
                <p className="text-[11px] text-indigo-700 font-semibold">
                  {formatValue(metric === 'views' ? topCountry.views : topCountry.uniqueVisitors)}{' '}
                  {metric === 'views' ? 'acessos' : 'visitantes'} ({topCountry.percentage}%)
                </p>
              </div>
            </>
          ) : (
            <div className="text-xs text-gray-500">Sem país líder ainda</div>
          )}
        </div>

        {/* Alcance Global */}
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-wider font-bold text-emerald-700">
              Alcance Internacional
            </p>
            <p className="text-lg sm:text-xl font-extrabold text-gray-900">
              {internationalSummary.intlPct}%{' '}
              <span className="text-xs font-semibold text-gray-500">fora de MZ</span>
            </p>
            <p className="text-[11px] text-emerald-700 font-medium">
              {formatValue(internationalSummary.intlViews)} acessos internacionais
            </p>
          </div>
        </div>

        {/* Base Analisada + Filtro */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500">
              Total no Período
            </p>
            <p className="text-lg sm:text-xl font-extrabold text-gray-900">
              {formatValue(totalViews)}{' '}
              <span className="text-xs font-semibold text-gray-500">views</span>
            </p>
            <p className="text-[11px] text-slate-600 font-medium">
              {formatValue(totalUniqueVisitors)} sessões únicas
            </p>
          </div>
          {countryStats.length > 6 && (
            <div className="relative w-32 sm:w-36">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar país..."
                className="w-full pl-7 pr-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>
      </div>

      {/* Conteúdo Principal: Ranking + Gráficos Ilustrados */}
      <div className="p-4 sm:p-6">
        {isLoading ? (
          <div className="flex items-center justify-center py-10 gap-2 text-indigo-600">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-xs font-semibold">A carregar tráfego por país...</span>
          </div>
        ) : sortedStats.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-gray-400">
            <Globe className="w-8 h-8 mb-2 opacity-40" />
            <p className="text-sm font-medium">Nenhum registo geográfico neste período</p>
            <p className="text-xs mt-1">
              Os países e bandeiras aparecerão automaticamente a cada novo acesso.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Lista com Bandeiras e Barras */}
            <div className="lg:col-span-6 space-y-2.5">
              {visibleList.map((item, idx) => {
                const val = metric === 'views' ? item.views : item.uniqueVisitors;
                const barWidth = Math.max(4, Math.round((val / maxMetricValue) * 100));
                const sharePct =
                  metric === 'views'
                    ? item.percentage
                    : totalUniqueVisitors > 0
                    ? Math.round((item.uniqueVisitors / totalUniqueVisitors) * 1000) / 10
                    : 0;

                return (
                  <div
                    key={item.country}
                    className="group p-2.5 rounded-xl border border-gray-100 hover:border-indigo-200 hover:bg-indigo-50/20 transition"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`text-xs font-bold w-6 text-center shrink-0 rounded-md py-0.5 ${
                            idx === 0
                              ? 'bg-amber-100 text-amber-800'
                              : idx === 1
                              ? 'bg-slate-200 text-slate-700'
                              : idx === 2
                              ? 'bg-orange-100 text-orange-800'
                              : 'text-gray-400'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <CountryFlag code={item.country} size="md" />
                        <span className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                          {item.name}
                        </span>
                        <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 shrink-0">
                          {item.country}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0 text-right">
                        <div className="text-xs sm:text-sm font-extrabold text-gray-900">
                          {formatValue(val)}
                        </div>
                        <span className="text-[10px] sm:text-xs font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded-md min-w-[44px] text-center">
                          {sharePct}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pl-8">
                      <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${barWidth}%`,
                            backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                          }}
                        />
                      </div>
                      <span className="text-[10px] text-gray-400 whitespace-nowrap">
                        {metric === 'views'
                          ? `${formatValue(item.uniqueVisitors)} únicos`
                          : `${formatValue(item.views)} views`}
                      </span>
                    </div>
                  </div>
                );
              })}

              {sortedStats.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className="w-full py-2 text-xs font-bold text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg border border-indigo-100 flex items-center justify-center gap-1 transition cursor-pointer"
                >
                  {showAll ? (
                    <>
                      <ChevronUp className="w-4 h-4" />
                      <span>Mostrar menos</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-4 h-4" />
                      <span>Ver todos os {sortedStats.length} países</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Painel de Gráficos Ilustrados */}
            <div className="lg:col-span-6 bg-gray-50/70 border border-gray-200/80 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <p className="text-xs font-bold text-gray-800 uppercase tracking-wider">
                    {chartType === 'bar'
                      ? `Comparação Top ${barChartData.length} Países`
                      : chartType === 'donut'
                      ? 'Distribuição Percentual por País'
                      : 'Evolução Diária (Top 5 Países)'}
                  </p>
                  <p className="text-[10px] text-gray-500">
                    {chartType === 'trend'
                      ? 'Visualizações diárias por país de origem'
                      : metric === 'views'
                      ? 'Baseado em total de visualizações'
                      : 'Baseado em sessões únicas'}
                  </p>
                </div>

                {/* Seletor de Tipo de Gráfico */}
                <div className="flex rounded-lg border border-gray-200 overflow-hidden bg-white text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setChartType('bar')}
                    className={`px-2.5 py-1.5 flex items-center gap-1 transition cursor-pointer ${
                      chartType === 'bar'
                        ? 'bg-indigo-600 text-white'
                        : 'text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Barras</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartType('donut')}
                    className={`px-2.5 py-1.5 flex items-center gap-1 transition cursor-pointer ${
                      chartType === 'donut'
                        ? 'bg-indigo-600 text-white'
                        : 'text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <PieChartIcon className="w-3.5 h-3.5" />
                    <span>Rosca</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartType('trend')}
                    className={`px-2.5 py-1.5 flex items-center gap-1 transition cursor-pointer ${
                      chartType === 'trend'
                        ? 'bg-indigo-600 text-white'
                        : 'text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Evolução</span>
                  </button>
                </div>
              </div>

              {/* Gráfico 1: Barras Horizontais com Nome do País e Rótulos */}
              {chartType === 'bar' && (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={barChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 38, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={96}
                        tick={{ fontSize: 11, fontWeight: 600, fill: '#1e293b' }}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(99, 102, 241, 0.08)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const d = payload[0].payload;
                          return (
                            <div className="bg-white border border-gray-200 rounded-lg shadow-lg p-2.5 text-xs">
                              <div className="flex items-center gap-2 font-bold text-gray-900 mb-1">
                                <CountryFlag code={d.code} size="sm" />
                                <span>{d.name} ({d.code})</span>
                              </div>
                              <p className="text-gray-600">
                                Visualizações: <strong className="text-indigo-700">{d.views}</strong>
                              </p>
                              <p className="text-gray-600">
                                Visitantes únicos: <strong className="text-emerald-700">{d.uniqueVisitors}</strong>
                              </p>
                              <p className="text-gray-500 mt-0.5">Participação: {d.percentage}%</p>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={22}>
                        {barChartData.map((entry, idx) => (
                          <Cell key={entry.code} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                        <LabelList
                          dataKey="value"
                          position="right"
                          style={{ fontSize: 11, fontWeight: 700, fill: '#334155' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* Gráfico 2: Rosca (Distribuição Percentual) com Legenda de Bandeiras */}
              {chartType === 'donut' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={donutChartData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={88}
                          paddingAngle={2}
                        >
                          {donutChartData.map((entry) => (
                            <Cell key={entry.code} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || !payload.length) return null;
                            const d = payload[0].payload;
                            return (
                              <div className="bg-white border border-gray-200 rounded-lg shadow-lg p-2.5 text-xs">
                                <div className="flex items-center gap-2 font-bold text-gray-900 mb-1">
                                  {d.code !== 'OUTROS' && <CountryFlag code={d.code} size="sm" />}
                                  <span>{d.name}</span>
                                </div>
                                <p className="text-gray-600">
                                  Total: <strong className="text-indigo-700">{d.value}</strong> ({d.pct}%)
                                </p>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-2">
                    {donutChartData.map((item) => (
                      <div
                        key={item.code}
                        className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-gray-100 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.code !== 'OUTROS' && <CountryFlag code={item.code} size="xs" />}
                          <span className="font-semibold text-gray-800 truncate">{item.name}</span>
                        </div>
                        <span className="font-bold text-gray-900 shrink-0">{item.pct}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Gráfico 3: Evolução Diária (Top 5 Países) */}
              {chartType === 'trend' && (
                <div>
                  {countryTimeline.length === 0 || topTimelineCountries.length === 0 ? (
                    <div className="h-64 flex flex-col items-center justify-center text-gray-400 text-xs">
                      <Activity className="w-7 h-7 mb-2 opacity-40" />
                      <p>Sem dados diários suficientes para este período</p>
                    </div>
                  ) : (
                    <>
                      <div className="h-60 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart
                            data={countryTimeline}
                            margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                            <XAxis
                              dataKey="date"
                              tickFormatter={formatShortDate}
                              tick={{ fontSize: 10, fill: '#64748b' }}
                            />
                            <YAxis tick={{ fontSize: 10, fill: '#64748b' }} allowDecimals={false} />
                            <Tooltip
                              content={({ active, payload, label }) => {
                                if (!active || !payload || !payload.length) return null;
                                return (
                                  <div className="bg-white border border-gray-200 rounded-lg shadow-lg p-2.5 text-xs space-y-1">
                                    <p className="font-bold text-gray-800 border-b border-gray-100 pb-1">
                                      Data: {formatShortDate(String(label || ''))}
                                    </p>
                                    {payload.map((entry: any) => (
                                      <div
                                        key={entry.dataKey}
                                        className="flex items-center justify-between gap-3"
                                      >
                                        <span className="flex items-center gap-1.5 text-gray-700">
                                          <CountryFlag code={String(entry.dataKey)} size="xs" />
                                          <span>{getCountryNamePt(String(entry.dataKey))}</span>
                                        </span>
                                        <strong className="text-gray-900">{entry.value}</strong>
                                      </div>
                                    ))}
                                  </div>
                                );
                              }}
                            />
                            {topTimelineCountries.map((code, idx) => (
                              <Area
                                key={code}
                                type="monotone"
                                dataKey={code}
                                stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                                fill={CHART_COLORS[idx % CHART_COLORS.length]}
                                fillOpacity={0.14}
                                strokeWidth={2}
                              />
                            ))}
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-3 pt-2 border-t border-gray-200/70">
                        {topTimelineCountries.map((code, idx) => (
                          <span
                            key={code}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 bg-white px-2 py-0.5 rounded-md border border-gray-200"
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                            />
                            <CountryFlag code={code} size="xs" />
                            <span>{getCountryNamePt(code)}</span>
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
