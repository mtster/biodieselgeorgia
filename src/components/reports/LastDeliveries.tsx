import React, { useState, useMemo } from 'react';
import { ChevronRight, Loader2, RefreshCw, AlertCircle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Vendor, Order, User, City, District } from '../../types';
import PageHeader from '../PageHeader';
import CentralSearchBar from '../CentralSearchBar';
import { t } from '../../utils/lang';
import { fetchOverdueVendorsReport, OverdueVendorRawRow } from '../../services/overdueVendorsService';

interface Props {
  suppliers: Vendor[];
  orders: Order[];
  users: User[];
  cities?: City[];
  districts?: District[];
  onBack: () => void;
}

export interface OverdueVendorRow {
  id: string;
  id_code: string;
  company_name: string;
  trade_name: string;
  city: string;
  region: string;
  managerName: string;
  status: string;
  finalDeliveryDate: string;
  daysAgo: number;
  overdueDays: number;
  threshold: number;
}

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case 'Active':
      return 'bg-emerald-50 text-emerald-700';
    case 'Under Negotiation':
      return 'bg-amber-50 text-amber-700';
    case 'Seasonal':
      return 'bg-blue-50 text-blue-700';
    case 'Unclear':
      return 'bg-slate-100 text-slate-700';
    default:
      return 'bg-rose-50 text-rose-700';
  }
}

export default function LastDeliveries({
  suppliers,
  orders,
  users,
  cities = [],
  districts = [],
  onBack,
}: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const todayKey = getLocalDateKey();

  // Cached via TanStack Query with event-driven invalidation (DB_DEPENDENCY_MAP in realtime.ts).
  // Stays instant across navigation until a relevant vendor or completed order changes,
  // or until the calendar date rolls over at midnight.
  const {
    data: rawOverdueRows = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<OverdueVendorRawRow[]>({
    queryKey: ['overdue_vendors_report', todayKey],
    queryFn: () => fetchOverdueVendorsReport(suppliers, orders),
    staleTime: Infinity,
    gcTime: 1000 * 60 * 30, // 30 minutes
    refetchOnWindowFocus: false,
  });

  // Helper maps to resolve city, district, and manager IDs to Georgian names
  const cityMap = useMemo(() => {
    const map = new Map<string, string>();
    cities.forEach(c => {
      const name = (c as any).name_ka || c.name || '';
      if (c.id) map.set(c.id, name);
      if ((c as any).code) map.set((c as any).code, name);
    });
    return map;
  }, [cities]);

  const districtMap = useMemo(() => {
    const map = new Map<string, string>();
    districts.forEach(d => {
      const name = (d as any).name_ka || d.name || '';
      if (d.id) map.set(d.id, name);
      if ((d as any).code) map.set((d as any).code, name);
    });
    return map;
  }, [districts]);

  const userMap = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach(u => {
      if (u.id) map.set(u.id, u.name);
    });
    return map;
  }, [users]);

  const overdueRecords: OverdueVendorRow[] = useMemo(() => {
    return rawOverdueRows.map(row => ({
      id: row.id,
      id_code: row.id_code || 'N/A',
      company_name: row.company_name || '',
      trade_name: row.trade_name || '',
      city: row.city ? (cityMap.get(row.city) || row.city) : '—',
      region: row.district ? (districtMap.get(row.district) || row.district) : '',
      managerName: row.manager_id ? (userMap.get(row.manager_id) || t('Unassigned')) : t('Unassigned'),
      status: row.status || 'Active',
      finalDeliveryDate: row.final_delivery_date || t('No deliveries'),
      daysAgo: Number(row.days_ago) || 0,
      overdueDays: Number(row.overdue_days) || 0,
      threshold: Number(row.threshold) || 0,
    }));
  }, [rawOverdueRows, cityMap, districtMap, userMap]);

  // Apply search filter (rows are already sorted by overdueDays descending)
  const sortedDeliveryRows = useMemo(() => {
    const trimmed = searchTerm.trim().toLowerCase();
    const filtered = trimmed
      ? overdueRecords.filter(row => {
          const translatedStatus = t(row.status).toLowerCase();
          return (
            row.id_code.toLowerCase().includes(trimmed) ||
            row.company_name.toLowerCase().includes(trimmed) ||
            row.trade_name.toLowerCase().includes(trimmed) ||
            row.city.toLowerCase().includes(trimmed) ||
            row.region.toLowerCase().includes(trimmed) ||
            row.managerName.toLowerCase().includes(trimmed) ||
            row.status.toLowerCase().includes(trimmed) ||
            translatedStatus.includes(trimmed)
          );
        })
      : overdueRecords;

    return [...filtered].sort((a, b) => b.overdueDays - a.overdueDays);
  }, [overdueRecords, searchTerm]);

  // Calculate metrics for summary row
  const totalSuppliers = sortedDeliveryRows.length;
  const avgOverdueDays =
    totalSuppliers > 0
      ? Math.round(sortedDeliveryRows.reduce((sum, r) => sum + r.overdueDays, 0) / totalSuppliers)
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<>{t("Reports")} <ChevronRight size={20} className="text-gray-400 mx-1" /> {t("Last Deliveries")}</>}
        onBack={onBack}
        backButtonId="reports-last-deliveries-back"
        actions={
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-gray-200 text-gray-700 font-bold rounded-xl text-xs transition cursor-pointer shadow-xs disabled:opacity-60"
            title={t("Refresh")}
          >
            <RefreshCw size={14} className={isFetching ? 'animate-spin text-emerald-700' : 'text-gray-500'} />
            <span>{t("Refresh")}</span>
          </button>
        }
      />

      {/* FILTER BAR DESIGN */}
      <div className="text-left">
        <CentralSearchBar
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          idPrefix="last-deliveries-search"
          searchPlaceholder={t("Search last deliveries by company, code, manager, city, region, or status...")}
        />
      </div>

      {/* TABLE DATA SPREADSHEET CANVAS */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden flex flex-col relative text-left">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 space-y-3">
            <Loader2 className="animate-spin text-emerald-600" size={32} />
            <p className="text-xs text-gray-450 italic font-medium">{t("Calculating live overdue statuses...")}</p>
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center py-20 space-y-3 px-4 text-center">
            <AlertCircle className="text-rose-500" size={32} />
            <p className="text-xs text-gray-600 font-medium">
              {t("Failed to load report data. Please try again.")}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl text-xs transition cursor-pointer"
            >
              {t("Retry")}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="select-none bg-slate-50 border-b border-gray-200">
                  <th className="py-3 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider">
                    {t("Identification Code")}
                  </th>
                  <th className="py-3 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider">
                    {t("Company Name")}
                  </th>
                  <th className="py-4 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider">
                    {t("City / Region")}
                  </th>
                  <th className="py-3 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider">
                    {t("Manager")}
                  </th>
                  <th className="py-3 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider">
                    {t("Status")}
                  </th>
                  <th className="py-3 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider">
                    {t("Final Delivery Date")}
                  </th>
                  <th className="py-3 px-4 text-[10px] text-gray-400 uppercase font-mono font-bold tracking-wider text-right">
                    {t("Days Overdue")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {sortedDeliveryRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors text-xs font-sans text-gray-700">
                    <td className="py-3.5 px-4 font-mono font-semibold text-gray-500">
                      {row.id_code}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-gray-900">
                      {row.trade_name}
                      <span className="text-[10px] text-gray-400 font-normal block mt-0.5">
                        {row.company_name}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-gray-600">
                      {row.city}
                      <span className="text-[10px] text-gray-400 block mt-0.5">{row.region}</span>
                    </td>
                    <td className="py-3.5 px-4 text-gray-600">
                      {row.managerName}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold font-sans ${getStatusBadgeClass(row.status)}`}
                      >
                        {t(row.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-medium text-gray-650">
                      {row.finalDeliveryDate}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-gray-800">
                      {row.overdueDays} {t('days')}
                    </td>
                  </tr>
                ))}

                {sortedDeliveryRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center py-20 text-xs text-gray-400 italic">
                      {t("No matching supplier records found for last deliveries.")}
                    </td>
                  </tr>
                )}

                {/* SUMMARY ROW */}
                {sortedDeliveryRows.length > 0 && (
                  <tr className="bg-emerald-50/40 text-emerald-900 font-bold border-t-2 border-emerald-500 select-none">
                    <td className="py-4 px-4 font-bold uppercase tracking-wide text-[10px]">
                      {t("TOTAL SUMMARY")}
                    </td>
                    <td className="py-4 px-4">
                      {totalSuppliers} {t("monitored suppliers")}
                    </td>
                    <td colSpan={4} className="py-4 px-4"></td>
                    <td className="py-4 px-4 text-right font-mono text-sm text-emerald-950">
                      {t("Avg:")} {avgOverdueDays} {t("days")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
