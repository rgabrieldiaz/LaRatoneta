'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Expense, Category, CategoryBudgets } from '../lib/types';
import { 
  PieChart as PieIcon, 
  BarChart3,
  Store, 
  Utensils, 
  Car, 
  Home, 
  HeartPulse, 
  CreditCard, 
  ShoppingBag, 
  Target
} from 'lucide-react';

interface CategoryPieChartProps {
  expenses: Expense[];
  selectedMonthLabel: string;
  categoryBudgets?: CategoryBudgets;
  onOpenBudgetsModal?: () => void;
}

interface CategorySlice {
  category: Category;
  amount: number;
  count: number;
  percentage: number;
  color: string;
  startAngle: number;
  endAngle: number;
  pathData: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  'Supermercados': '#FF6B6B', // Coral
  'Frescos & Panadería': '#2ECC71', // Green
  'Comida & Salidas': '#FF9F43', // Orange
  'Hogar & Servicios': '#A29BFE', // Purple
  'Transporte': '#54A0FF', // Blue
  'Salud & Farmacia': '#00D2D3', // Teal
  'Cuidado & Varios': '#FD79A8', // Pink
  'Resúmenes Tarjeta': '#FF7675', // Rose/Red
};

export function CategoryPieChart({
  expenses,
  selectedMonthLabel,
  categoryBudgets = {},
  onOpenBudgetsModal,
}: CategoryPieChartProps) {
  const [currency, setCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [chartType, setChartType] = useState<'PIE' | 'BAR'>('PIE');
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setIsOpen(true);
    }
  }, []);

  // 1. Group and calculate totals per category for active currency
  const { slices, totalAmount, totalCount } = useMemo(() => {
    const filtered = expenses.filter(e => e.currency === currency);
    const totals: Record<string, { amount: number; count: number }> = {};

    let total = 0;
    for (const exp of filtered) {
      total += exp.amount;
      if (!totals[exp.category]) {
        totals[exp.category] = { amount: 0, count: 0 };
      }
      totals[exp.category].amount += exp.amount;
      totals[exp.category].count += 1;
    }

    const sortedEntries = Object.entries(totals)
      .map(([cat, data]) => ({
        category: cat as Category,
        amount: data.amount,
        count: data.count,
        percentage: total > 0 ? Math.max(0, (data.amount / total) * 100) : 0,
        color: CATEGORY_COLORS[cat] || '#CBD5E1',
      }))
      .sort((a, b) => b.amount - a.amount);

    // Compute SVG Donut arc paths using positive amounts for geometry
    const positiveTotal = sortedEntries.reduce((sum, e) => sum + Math.max(0, e.amount), 0);
    const cx = 110;
    const cy = 110;
    const outerR = 95;
    const innerR = 56;
    let currentAngle = -Math.PI / 2; // Start from top (-90 degrees)

    const computedSlices: CategorySlice[] = sortedEntries.map((item) => {
      const sliceAmount = Math.max(0, item.amount);
      const sliceAngle = positiveTotal > 0 ? (sliceAmount / positiveTotal) * (2 * Math.PI) : 0;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sliceAngle;
      if (sliceAmount > 0) {
        currentAngle = endAngle;
      }

      // Handle zero or negative slice
      if (sliceAmount <= 0) {
        return {
          ...item,
          startAngle: 0,
          endAngle: 0,
          pathData: '',
        };
      }

      // Handle single-item edge case (full circle)
      const isFullCircle = sliceAngle >= 2 * Math.PI - 0.001;

      let pathData = '';
      if (isFullCircle) {
        // Draw complete donut with two semicircles
        const midAngle = startAngle + Math.PI;
        const x1 = cx + outerR * Math.cos(startAngle);
        const y1 = cy + outerR * Math.sin(startAngle);
        const x2 = cx + outerR * Math.cos(midAngle);
        const y2 = cy + outerR * Math.sin(midAngle);
        const ix1 = cx + innerR * Math.cos(startAngle);
        const iy1 = cy + innerR * Math.sin(startAngle);
        const ix2 = cx + innerR * Math.cos(midAngle);
        const iy2 = cy + innerR * Math.sin(midAngle);

        pathData = `
          M ${x1} ${y1}
          A ${outerR} ${outerR} 0 0 1 ${x2} ${y2}
          A ${outerR} ${outerR} 0 0 1 ${x1} ${y1}
          M ${ix1} ${iy1}
          A ${innerR} ${innerR} 0 0 0 ${ix2} ${iy2}
          A ${innerR} ${innerR} 0 0 0 ${ix1} ${iy1}
          Z
        `;
      } else {
        const x1 = cx + outerR * Math.cos(startAngle);
        const y1 = cy + outerR * Math.sin(startAngle);
        const x2 = cx + outerR * Math.cos(endAngle);
        const y2 = cy + outerR * Math.sin(endAngle);
        const x3 = cx + innerR * Math.cos(endAngle);
        const y3 = cy + innerR * Math.sin(endAngle);
        const x4 = cx + innerR * Math.cos(startAngle);
        const y4 = cy + innerR * Math.sin(startAngle);

        const largeArcFlag = sliceAngle > Math.PI ? 1 : 0;

        pathData = [
          `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
          `A ${outerR} ${outerR} 0 ${largeArcFlag} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
          `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
          `A ${innerR} ${innerR} 0 ${largeArcFlag} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
          'Z',
        ].join(' ');
      }

      return {
        ...item,
        startAngle,
        endAngle,
        pathData,
      };
    });

    return {
      slices: computedSlices,
      totalAmount: total,
      totalCount: filtered.length,
    };
  }, [expenses, currency]);

  // Formatter helpers
  const formatCurrency = (val: number) => {
    if (currency === 'USD') {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
      }).format(val);
    }
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      maximumFractionDigits: 0,
    }).format(val);
  };

  const activeHoveredSlice = slices.find(s => s.category === hoveredCategory);

  const getCategoryIcon = (cat: Category) => {
    switch (cat) {
      case 'Supermercados': return <Store className="w-3.5 h-3.5" />;
      case 'Comida & Salidas': return <Utensils className="w-3.5 h-3.5" />;
      case 'Transporte': return <Car className="w-3.5 h-3.5" />;
      case 'Hogar & Servicios': return <Home className="w-3.5 h-3.5" />;
      case 'Salud & Farmacia': return <HeartPulse className="w-3.5 h-3.5" />;
      case 'Resúmenes Tarjeta': return <CreditCard className="w-3.5 h-3.5" />;
      default: return <ShoppingBag className="w-3.5 h-3.5" />;
    }
  };

  return (
    <div className="w-full brutal-card p-5 space-y-5 bg-white border-[3.5px] border-black shadow-[4px_4px_0px_#000]">
      
      {/* Header with Title and Currency Toggle */}
      <div className="flex items-center justify-between flex-wrap gap-3 pb-2 border-b-[2px] border-black">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-[#FFE500] border-[2px] border-black rounded shadow-[2px_2px_0px_#000]">
            <PieIcon className="w-5 h-5 text-black" />
          </div>
          <div>
            <h2 className="font-black text-sm sm:text-base uppercase tracking-tight text-black leading-none">
              GASTOS POR CATEGORÍA
            </h2>
            <p className="text-[11px] text-slate-600 font-bold mt-0.5">
              Distribución porcentual de los consumos del período
            </p>
          </div>
        </div>

        {/* Triangle Toggle (collapsed on mobile, open on desktop) */}
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="py-1 flex items-center gap-1.5 text-xs font-black uppercase text-slate-700 hover:text-black"
          aria-label="Mostrar u ocultar gráfico por categoría"
        >
          <span>{isOpen ? 'Ocultar' : 'Ver'}</span>
          <span
            className={`inline-block text-xs text-black transition-transform duration-200 ${
              isOpen ? 'rotate-0' : '-rotate-90'
            }`}
          >
            ▼
          </span>
        </button>
      </div>

      {isOpen && (
      <div className="space-y-5">
        {/* Controls: Month badge + Pie / Bar Switch + Topes */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs bg-black text-white px-2.5 py-1 rounded uppercase font-black">
              {selectedMonthLabel}
            </span>
            <div className="inline-flex bg-white border-[2px] border-black rounded-lg overflow-hidden shadow-[2px_2px_0px_#000]">
            <button
              type="button"
              onClick={() => setChartType('PIE')}
              className={`px-2.5 py-1 text-xs font-black flex items-center gap-1 transition-colors ${
                chartType === 'PIE' ? 'bg-[#FFE500] text-black' : 'text-slate-600 hover:bg-slate-50'
              }`}
              title="Ver gráfico de torta"
            >
              <PieIcon className="w-3.5 h-3.5" />
              <span>Torta</span>
            </button>
            <button
              type="button"
              onClick={() => setChartType('BAR')}
              className={`px-2.5 py-1 text-xs font-black flex items-center gap-1 border-l-[2px] border-black transition-colors ${
                chartType === 'BAR' ? 'bg-[#FFE500] text-black' : 'text-slate-600 hover:bg-slate-50'
              }`}
              title="Ver gráfico de barras"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Barras</span>
            </button>
            </div>
          </div>

          {onOpenBudgetsModal && (
            <button
              type="button"
              onClick={onOpenBudgetsModal}
              className="brutal-btn bg-[#FFF9D2] hover:bg-[#FFE500] text-black px-3 py-1.5 rounded-lg text-xs sm:text-sm font-black flex items-center gap-1.5 shadow-[2px_2px_0px_#000]"
              title="Configurar topes mensuales por categoría"
            >
              <Target className="w-4 h-4 text-black" />
              <span>Topes</span>
            </button>
          )}
        </div>

      {/* Main Content Area */}
      {slices.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <div className="w-12 h-12 mx-auto bg-slate-100 rounded-full border border-black flex items-center justify-center text-xl">
            🧀
          </div>
          <p className="text-xs font-bold text-slate-600">
            No hay gastos registrados en {currency === 'ARS' ? 'Pesos' : 'Dólares'} para este mes.
          </p>
        </div>
      ) : chartType === 'BAR' ? (
        <div className="space-y-3 pt-1">
          {/* Interactive Detail Banner (tap on mobile / hover on desktop) */}
          <div className="min-h-[44px] flex items-center justify-between px-3 py-2 bg-[#F8F8F8] border-[2px] border-black rounded-xl shadow-[2px_2px_0px_#000] text-xs font-black">
            {activeHoveredSlice ? (
              <>
                <span className="flex items-center gap-1.5 text-black truncate">
                  <span
                    className="w-3 h-3 rounded-sm border border-black shrink-0"
                    style={{ backgroundColor: activeHoveredSlice.color }}
                  />
                  <span>{activeHoveredSlice.category}</span>
                </span>
                <span className="text-black shrink-0 ml-2">
                  {formatCurrency(activeHoveredSlice.amount)}{' '}
                  <span className="text-emerald-700">({activeHoveredSlice.percentage.toFixed(1)}%)</span>
                </span>
              </>
            ) : (
              <span className="text-slate-500 font-bold">
                👆 Tocá o pasá el mouse por una barra para ver el detalle
              </span>
            )}
          </div>

          {/* Aligned Vertical Bars + Icons Grid */}
          <div
            className="grid gap-1.5 sm:gap-3 items-end h-52 pt-6 px-1 border-b-[2.5px] border-black"
            style={{ gridTemplateColumns: `repeat(${slices.length}, minmax(0, 1fr))` }}
          >
            {slices.map((slice) => {
              const maxAmount = slices[0]?.amount || 1;
              const barHeightPct = Math.max(8, Math.round((slice.amount / maxAmount) * 100));
              const isSelected = hoveredCategory === slice.category;
              return (
                <button
                  key={slice.category}
                  type="button"
                  onClick={() =>
                    setHoveredCategory(isSelected ? null : slice.category)
                  }
                  onMouseEnter={() => setHoveredCategory(slice.category)}
                  onMouseLeave={() => setHoveredCategory(null)}
                  className="h-full flex flex-col items-center justify-end group focus:outline-none"
                  title={`${slice.category}: ${formatCurrency(slice.amount)} (${slice.percentage.toFixed(1)}%)`}
                >
                  <span className="text-[10px] sm:text-xs font-black text-black mb-1 whitespace-nowrap">
                    {slice.percentage.toFixed(0)}%
                  </span>
                  <div
                    className={`w-full max-w-[40px] border-[2px] border-b-0 border-black rounded-t-lg shadow-[2px_-1px_0px_#000] transition-all duration-300 ${
                      isSelected ? 'ring-2 ring-black scale-[1.03]' : 'group-hover:opacity-90'
                    }`}
                    style={{ height: `${barHeightPct}%`, backgroundColor: slice.color }}
                  />
                </button>
              );
            })}
          </div>

          {/* Aligned Category Icons Row */}
          <div
            className="grid gap-1.5 sm:gap-3 px-1 pt-1"
            style={{ gridTemplateColumns: `repeat(${slices.length}, minmax(0, 1fr))` }}
          >
            {slices.map((slice) => {
              const isSelected = hoveredCategory === slice.category;
              return (
                <button
                  key={`icon-${slice.category}`}
                  type="button"
                  onClick={() =>
                    setHoveredCategory(isSelected ? null : slice.category)
                  }
                  className={`flex flex-col items-center justify-center py-1 rounded-lg transition-colors ${
                    isSelected ? 'bg-[#FFE500] border border-black' : 'text-black'
                  }`}
                  title={slice.category}
                >
                  {getCategoryIcon(slice.category)}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          
          {/* Donut Chart (SVG) */}
          <div className="md:col-span-5 flex flex-col items-center justify-center relative">
            <div className="relative w-[230px] h-[230px]">
              <svg 
                viewBox="0 0 220 220" 
                className="w-full h-full transform transition-transform filter drop-shadow-[3px_3px_0px_#000]"
              >
                {slices.map((slice) => {
                  const isHovered = hoveredCategory === slice.category;
                  return (
                    <path
                      key={slice.category}
                      d={slice.pathData}
                      fill={slice.color}
                      stroke="#000000"
                      strokeWidth={isHovered ? '3.5' : '2'}
                      className="cursor-pointer transition-all duration-200 hover:opacity-95"
                      style={{
                        transformOrigin: '110px 110px',
                        transform: isHovered ? 'scale(1.04)' : 'scale(1)',
                      }}
                      onMouseEnter={() => setHoveredCategory(slice.category)}
                      onMouseLeave={() => setHoveredCategory(null)}
                    />
                  );
                })}
              </svg>

              {/* Center Info in the Donut Hole */}
              <div 
                className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none p-3"
              >
                {activeHoveredSlice ? (
                  <>
                    <span 
                      className="text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded border border-black mb-0.5 max-w-[100px] truncate"
                      style={{ backgroundColor: activeHoveredSlice.color }}
                    >
                      {activeHoveredSlice.category}
                    </span>
                    <span className="text-sm font-black text-black leading-tight">
                      {formatCurrency(activeHoveredSlice.amount)}
                    </span>
                    <span className="text-xs font-black text-[#22C55E]">
                      {activeHoveredSlice.percentage.toFixed(1)}%
                    </span>
                    <span className="text-[9px] font-bold text-slate-500">
                      {activeHoveredSlice.count} compras
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[9px] font-black uppercase text-slate-500 tracking-wider">
                      TOTAL {currency}
                    </span>
                    <span className="text-sm sm:text-base font-black text-black leading-none my-1">
                      {formatCurrency(totalAmount)}
                    </span>
                    <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-300">
                      {totalCount} gastos
                    </span>
                  </>
                )}
              </div>
            </div>

            <p className="text-[10px] font-bold text-slate-500 mt-2 text-center">
              💡 Pasá el cursor o tocá una porción para ver el detalle
            </p>
          </div>

          {/* Category Breakdown & Legend */}
          <div className="md:col-span-7 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto p-1.5">
              {slices.map((slice) => {
                const isHovered = hoveredCategory === slice.category;
                return (
                  <div
                    key={slice.category}
                    onMouseEnter={() => setHoveredCategory(slice.category)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    className={`p-2.5 rounded-lg border-[2px] transition-all cursor-pointer ${
                      isHovered
                        ? 'border-black bg-[#FFF9D2] shadow-[4px_4px_0px_#000] -translate-y-0.5'
                        : 'border-black/30 bg-slate-50 hover:border-black hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span 
                          className="w-4 h-4 rounded border border-black shrink-0 flex items-center justify-center text-black"
                          style={{ backgroundColor: slice.color }}
                        >
                          {getCategoryIcon(slice.category)}
                        </span>
                        <span className="text-sm font-black text-black truncate">
                          {slice.category}
                        </span>
                      </div>
                      <span className="text-xs sm:text-sm font-black text-black bg-white px-2 py-0.5 rounded border border-black shrink-0 shadow-[1px_1px_0px_#000]">
                        {slice.percentage.toFixed(1)}%
                      </span>
                    </div>

                    {/* Mini progress bar */}
                    <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden border border-black/40 mb-2">
                      <div 
                        className="h-full rounded-full"
                        style={{ 
                          width: `${slice.percentage}%`,
                          backgroundColor: slice.color 
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <span className="font-black text-black text-sm sm:text-base">
                        {formatCurrency(slice.amount)}
                      </span>
                      <span className="text-xs font-bold text-slate-500">
                        {slice.count} compras
                      </span>
                    </div>

                    {(() => {
                      const limit = categoryBudgets[slice.category];
                      if (!limit || limit <= 0) return null;
                      const pct = Math.round((slice.amount / limit) * 100);
                      const isExceeded = slice.amount >= limit;
                      const isNear = !isExceeded && slice.amount >= limit * 0.8;

                      return (
                        <div className="mt-2 pt-1.5 border-t border-black/10">
                          {isExceeded ? (
                            <span className="inline-block px-2 py-0.5 bg-[#FF5376]/15 text-[#c81e45] border border-[#FF5376] rounded text-[11px] font-black">
                              🚨 +{formatCurrency(slice.amount - limit)} sobre tope ({formatCurrency(limit)})
                            </span>
                          ) : isNear ? (
                            <span className="inline-block px-2 py-0.5 bg-[#FFE500]/60 text-black border border-black/40 rounded text-[11px] font-black">
                              ⚠️ {pct}% del tope ({formatCurrency(limit)})
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold text-slate-500">
                              🎯 Tope: {formatCurrency(limit)} ({pct}%)
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}
      </div>
      )}

    </div>
  );
}
