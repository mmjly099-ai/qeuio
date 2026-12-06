import React, { useState, useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from 'recharts';
import {
  TrendingUp,
  Calendar,
  Package,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Zap,
  Users,
  BarChart3,
  PieChart as PieIcon,
  Layers,
  ArrowUpRight,
} from 'lucide-react';
import { Shipment, ShipmentStatus } from '../../types';
import { formatArabicDateShort } from '../../utils/formatters';

interface ShipmentAnalyticsReportsProps {
  shipments: Shipment[];
}

// Brand Luxury Colors
const BRAND_COLORS = {
  navy: '#1A3668',
  gold: '#C5A059',
  goldLight: '#E6C275',
  navyLight: '#2B579A',
  delayed: '#C2410C',
  gray: '#94A3B8',
};

export const ShipmentAnalyticsReports: React.FC<ShipmentAnalyticsReportsProps> = ({ shipments }) => {
  const [timeRange, setTimeRange] = useState<'7d' | '14d' | '30d' | 'all'>('14d');
  const [chartType, setChartType] = useState<'bar' | 'area'>('bar');

  // 1. Group shipments by Day for the Daily Count & Statuses chart
  const dailyData = useMemo(() => {
    const daysMap: { [dateStr: string]: { date: string; displayDate: string; total: number; completed: number; current: number; delayed: number; timestamp: number } } = {};

    // Determine how many days back to look
    const now = new Date();
    const daysLimit = timeRange === '7d' ? 7 : timeRange === '14d' ? 14 : timeRange === '30d' ? 30 : 60;

    // Initialize past days so dates with 0 shipments appear smoothly
    for (let i = daysLimit - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const isoDate = d.toISOString().split('T')[0];
      const display = `${d.getDate()}/${d.getMonth() + 1}`;
      daysMap[isoDate] = {
        date: isoDate,
        displayDate: display,
        total: 0,
        completed: 0,
        current: 0,
        delayed: 0,
        timestamp: d.getTime(),
      };
    }

    // Populate actual shipments
    shipments.forEach((s) => {
      // Use createdAt or updatedAt
      const dateStr = (s.createdAt || s.updatedAt || new Date().toISOString()).split('T')[0];
      if (daysMap[dateStr]) {
        daysMap[dateStr].total += 1;
        if (s.status === 'completed') {
          daysMap[dateStr].completed += 1;
        } else if (s.status === 'delayed') {
          daysMap[dateStr].delayed += 1;
        } else {
          daysMap[dateStr].current += 1;
        }
      } else if (timeRange === 'all') {
        const d = new Date(dateStr);
        const display = `${d.getDate()}/${d.getMonth() + 1}`;
        daysMap[dateStr] = {
          date: dateStr,
          displayDate: display,
          total: 1,
          completed: s.status === 'completed' ? 1 : 0,
          current: s.status !== 'completed' && s.status !== 'delayed' ? 1 : 0,
          delayed: s.status === 'delayed' ? 1 : 0,
          timestamp: d.getTime(),
        };
      }
    });

    return Object.values(daysMap).sort((a, b) => a.timestamp - b.timestamp);
  }, [shipments, timeRange]);

  // 2. Status Distribution Data for Pie/Donut Chart
  const statusDistributionData = useMemo(() => {
    let completed = 0;
    let inTransit = 0;
    let delayed = 0;
    let expedited = 0;
    let consolidated = 0;

    shipments.forEach((s) => {
      if (s.status === 'completed') completed++;
      else if (s.status === 'delayed') delayed++;
      else inTransit++;

      if (s.isExpedited) expedited++;
      if (s.additionalCustomers && s.additionalCustomers.length > 0) consolidated++;
    });

    return [
      { name: 'مكتملة ومسلمة', value: completed, color: BRAND_COLORS.gold },
      { name: 'جارية في المسار', value: inTransit, color: BRAND_COLORS.navy },
      { name: 'متأخرة لوجستياً', value: delayed, color: BRAND_COLORS.delayed },
    ].filter((item) => item.value > 0);
  }, [shipments]);

  // 3. Stage Distribution (where packages currently are across stages 1 to 8)
  const stageDistributionData = useMemo(() => {
    const stageCounts: { [key: number]: number } = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 };
    const stageNames: { [key: number]: string } = {
      1: '1. شنتشن 🇨🇳',
      2: '2. مطار باوان 🛫',
      3: '3. رحلة الشحن ✈️',
      4: '4. مطار الرياض 🇸🇦',
      5: '5. الفرز اللوجستي 📦',
      6: '6. منفذ الوديعة 🛂',
      7: '7. مركز صنعاء 🇾🇪',
      8: '8. التسليم النهائي ✅',
    };

    shipments.forEach((s) => {
      const stageNum = Math.min(8, Math.max(1, s.currentStageNumber || 1));
      stageCounts[stageNum] = (stageCounts[stageNum] || 0) + 1;
    });

    return Object.keys(stageCounts).map((numStr) => {
      const stage = Number(numStr);
      return {
        stageName: stageNames[stage] || `المرحلة ${stage}`,
        stageNumber: stage,
        count: stageCounts[stage],
      };
    });
  }, [shipments]);

  // Summary Metrics
  const metrics = useMemo(() => {
    const total = shipments.length;
    const completed = shipments.filter((s) => s.status === 'completed').length;
    const delayed = shipments.filter((s) => s.status === 'delayed').length;
    const expedited = shipments.filter((s) => s.isExpedited).length;
    const consolidated = shipments.filter((s) => s.additionalCustomers && s.additionalCustomers.length > 0).length;

    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const delayRate = total > 0 ? Math.round((delayed / total) * 100) : 0;
    const expeditedRate = total > 0 ? Math.round((expedited / total) * 100) : 0;

    return {
      total,
      completed,
      delayed,
      expedited,
      consolidated,
      completionRate,
      delayRate,
      expeditedRate,
    };
  }, [shipments]);

  // Custom Chart Tooltip
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-[#1A3668] text-white p-3.5 rounded-2xl shadow-xl border border-[#C5A059]/40 text-right text-xs space-y-1.5 min-w-[170px]">
          <p className="font-black text-[#C5A059] border-b border-white/15 pb-1 flex items-center justify-between">
            <span>التاريخ:</span>
            <span dir="ltr">{label}</span>
          </p>
          {payload.map((entry: any, index: number) => (
            <div key={`item-${index}`} className="flex items-center justify-between gap-3 text-slate-200">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                <span>{entry.name}:</span>
              </span>
              <span className="font-bold text-white font-mono">{entry.value} شحنة</span>
            </div>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <div id="shipment-analytics-reports-section" className="w-full space-y-6">
      
      {/* Top Controls: Time Range & Switcher */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#F3F4F6] dark:bg-[#132240] p-4 sm:p-5 rounded-3xl border border-slate-300 dark:border-[#C5A059]/30 transition-colors">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold shadow-xs">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-[#1A3668] dark:text-[#F3F4F6]">
              التقارير البيانية والإحصاءات اليومية
            </h2>
            <p className="text-xs text-[#1A3668]/70 dark:text-slate-300">
              تحليل حركة الشحنات اليومية وتوزيع حالات ومراحل النقل (Recharts Visualizer)
            </p>
          </div>
        </div>

        {/* Time Filter & Chart Switcher */}
        <div className="flex items-center gap-2 flex-wrap self-end sm:self-auto">
          {/* Time Range Selector */}
          <div className="p-1 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 flex items-center">
            {[
              { id: '7d', label: '7 أيام' },
              { id: '14d', label: '14 يوم' },
              { id: '30d', label: '30 يوم' },
              { id: 'all', label: 'الكل' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTimeRange(t.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  timeRange === t.id
                    ? 'bg-[#1A3668] text-white shadow-xs'
                    : 'text-[#1A3668] dark:text-slate-300 hover:text-[#C5A059]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Type Toggle */}
          <div className="p-1 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 flex items-center">
            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                chartType === 'bar'
                  ? 'bg-[#C5A059] text-[#1A3668]'
                  : 'text-[#1A3668] dark:text-slate-300'
              }`}
              title="مخطط أعمدة بياني"
            >
              أعمدة
            </button>
            <button
              type="button"
              onClick={() => setChartType('area')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                chartType === 'area'
                  ? 'bg-[#C5A059] text-[#1A3668]'
                  : 'text-[#1A3668] dark:text-slate-300'
              }`}
              title="مخطط مساحي زمني"
            >
              مساحي
            </button>
          </div>
        </div>
      </div>

      {/* KPI Performance Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 transition-colors">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#1A3668]/70 dark:text-slate-300">نسبة الإنجاز والتسليم</span>
            <div className="w-8 h-8 rounded-xl bg-[#C5A059]/20 text-[#1A3668] dark:text-[#C5A059] flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-[#1A3668] dark:text-white">
            {metrics.completionRate}%
          </div>
          <span className="text-[11px] text-[#C5A059] font-bold">
            {metrics.completed} من أصل {metrics.total} شحنة مكتملة
          </span>
        </div>

        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 transition-colors">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#1A3668]/70 dark:text-slate-300">الشحنات النشطة</span>
            <div className="w-8 h-8 rounded-xl bg-[#1A3668]/10 dark:bg-[#0B132B] text-[#1A3668] dark:text-[#C5A059] flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-[#1A3668] dark:text-white">
            {metrics.total - metrics.completed}
          </div>
          <span className="text-[11px] text-[#1A3668]/70 dark:text-slate-300 font-bold">
            قيد المعالجة والانتقال في المسار
          </span>
        </div>

        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 transition-colors">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#1A3668]/70 dark:text-slate-300">الشحنات المستعجلة ⚡</span>
            <div className="w-8 h-8 rounded-xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center shadow-xs">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-[#1A3668] dark:text-white">
            {metrics.expedited}
          </div>
          <span className="text-[11px] text-[#C5A059] font-bold">
            {metrics.expeditedRate}% من إجمالي الشحنات
          </span>
        </div>

        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 transition-colors">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#1A3668]/70 dark:text-slate-300">الشحنات المجمعة</span>
            <div className="w-8 h-8 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-[#1A3668] dark:text-white">
            {metrics.consolidated}
          </div>
          <span className="text-[11px] text-[#1A3668]/70 dark:text-slate-300 font-bold">
            شحنات تضم طرود عدة عملاء
          </span>
        </div>
      </div>

      {/* Primary Chart: Daily Shipment Volume & Status Breakdown */}
      <div className="bg-[#F3F4F6] dark:bg-[#132240] p-5 sm:p-7 rounded-3xl border border-slate-300 dark:border-[#C5A059]/30 shadow-sm transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 pb-3 border-b border-slate-300/70 dark:border-[#C5A059]/20">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
              <h3 className="text-base sm:text-lg font-black text-[#1A3668] dark:text-white">
                حجم الشحنات اليومية وتوزيع حالتها (Daily Shipment Volume)
              </h3>
            </div>
            <p className="text-xs text-[#1A3668]/70 dark:text-slate-300 mt-0.5">
              متابعة نمو عدد الشحنات الصادرة وتحديثاتها على مدار الأيام
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs font-bold">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md bg-[#1A3668]" />
              <span className="text-[#1A3668] dark:text-slate-200">في المسار</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md bg-[#C5A059]" />
              <span className="text-[#1A3668] dark:text-slate-200">مكتملة</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md bg-[#C2410C]" />
              <span className="text-[#1A3668] dark:text-slate-200">متأخرة</span>
            </div>
          </div>
        </div>

        {/* Recharts Container */}
        <div className="w-full h-80 sm:h-96" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === 'bar' ? (
              <BarChart data={dailyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" opacity={0.25} />
                <XAxis
                  dataKey="displayDate"
                  tick={{ fill: '#64748B', fontSize: 11, fontWeight: 'bold' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 11, fontWeight: 'bold' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar dataKey="current" name="في المسار" stackId="a" fill={BRAND_COLORS.navy} radius={[0, 0, 0, 0]} />
                <Bar dataKey="completed" name="مكتملة" stackId="a" fill={BRAND_COLORS.gold} radius={[4, 4, 0, 0]} />
                <Bar dataKey="delayed" name="متأخرة" stackId="a" fill={BRAND_COLORS.delayed} radius={[4, 4, 0, 0]} />
              </BarChart>
            ) : (
              <AreaChart data={dailyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={BRAND_COLORS.navy} stopOpacity={0.8} />
                    <stop offset="95%" stopColor={BRAND_COLORS.navy} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={BRAND_COLORS.gold} stopOpacity={0.9} />
                    <stop offset="95%" stopColor={BRAND_COLORS.gold} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" opacity={0.25} />
                <XAxis
                  dataKey="displayDate"
                  tick={{ fill: '#64748B', fontSize: 11, fontWeight: 'bold' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 11, fontWeight: 'bold' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  type="monotone"
                  dataKey="total"
                  name="إجمالي الشحنات"
                  stroke={BRAND_COLORS.navy}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#colorTotal)"
                />
                <Area
                  type="monotone"
                  dataKey="completed"
                  name="مكتملة ومسلمة"
                  stroke={BRAND_COLORS.gold}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#colorCompleted)"
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {/* Two-Column Grid: Status Distribution Pie & Stage Distribution Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Pie Chart: Status Share */}
        <div className="bg-[#F3F4F6] dark:bg-[#132240] p-5 sm:p-7 rounded-3xl border border-slate-300 dark:border-[#C5A059]/30 shadow-sm transition-colors flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1 pb-3 border-b border-slate-300/70 dark:border-[#C5A059]/20">
              <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
              <h3 className="text-base font-black text-[#1A3668] dark:text-white">
                توزيع حالات الشحنات العامة
              </h3>
            </div>
            <p className="text-xs text-[#1A3668]/70 dark:text-slate-300 mb-4">
              النسبة المئوية للشحنات المكتملة مقابل الشحنات الجارية والمتأخرة
            </p>
          </div>

          <div className="w-full h-64 sm:h-72" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusDistributionData}
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={90}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {statusDistributionData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} stroke="#F3F4F6" strokeWidth={2} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0];
                      return (
                        <div className="bg-[#1A3668] text-white p-2.5 rounded-xl text-xs shadow-lg border border-[#C5A059]/40 text-right">
                          <span className="font-bold text-[#C5A059]">{item.name}: </span>
                          <span className="font-mono">{item.value} شحنة</span>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Legend Items */}
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-300/70 dark:border-[#C5A059]/20 text-center">
            {statusDistributionData.map((s, idx) => (
              <div key={idx} className="p-2 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/20">
                <div className="flex items-center justify-center gap-1.5 mb-0.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="text-xs font-bold text-[#1A3668] dark:text-slate-200">{s.name}</span>
                </div>
                <div className="text-sm font-black text-[#1A3668] dark:text-white font-mono">
                  {s.value} ({metrics.total > 0 ? Math.round((s.value / metrics.total) * 100) : 0}%)
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Horizontal Bar Chart: Active Stage Distribution */}
        <div className="bg-[#F3F4F6] dark:bg-[#132240] p-5 sm:p-7 rounded-3xl border border-slate-300 dark:border-[#C5A059]/30 shadow-sm transition-colors flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1 pb-3 border-b border-slate-300/70 dark:border-[#C5A059]/20">
              <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
              <h3 className="text-base font-black text-[#1A3668] dark:text-white">
                تمركز الشحنات عبر المراحل الـ 8
              </h3>
            </div>
            <p className="text-xs text-[#1A3668]/70 dark:text-slate-300 mb-4">
              عدد الشحنات المتواجدة حالياً في كل محطة من مسار النقل الدولي
            </p>
          </div>

          <div className="w-full h-64 sm:h-72" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={stageDistributionData}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 70, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" opacity={0.2} horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fill: '#64748B', fontSize: 11 }} />
                <YAxis
                  type="category"
                  dataKey="stageName"
                  tick={{ fill: '#1A3668', fontSize: 10, fontWeight: 'bold' }}
                  width={90}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-[#1A3668] text-white p-2.5 rounded-xl text-xs shadow-lg border border-[#C5A059]/40 text-right">
                          <span className="font-bold text-[#C5A059]">{item.stageName}: </span>
                          <span className="font-mono">{item.count} شحنة حالية</span>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Bar dataKey="count" fill={BRAND_COLORS.gold} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="pt-3 border-t border-slate-300/70 dark:border-[#C5A059]/20 text-xs text-[#1A3668]/80 dark:text-slate-300 flex items-center justify-between">
            <span>إجمالي المحطات المعتمدة: 8 محطات</span>
            <span className="font-bold text-[#C5A059]">تحديث لحظي ومباشر ✓</span>
          </div>
        </div>

      </div>

    </div>
  );
};
