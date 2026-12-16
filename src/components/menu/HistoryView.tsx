import React, { useState, useEffect, useMemo } from 'react';
import { ChangeHistory, User } from '../../types';
import PageHeader from '../PageHeader';
import { StandardTable, ColumnConfig } from '../StandardTable';
import CentralSearchBar from '../CentralSearchBar';
import PeriodFilter from '../PeriodFilter';
import { formatDateTime } from '../../utils/lang';
import { useDebouncedSearch } from '../../hooks/useDebounce';
import { usePaginatedHistory } from '../../hooks/usePaginatedModuleQuery';
import {
  AUDIT_ENTITY_OPTIONS,
  AUDIT_ACTION_OPTIONS,
  getEntityLabel,
  getActionLabel,
  getActionStyle,
} from '../../utils/historyLabels';

interface Props {
  history?: ChangeHistory[];
  users?: User[];
  currentUser?: User | null;
  loadMore?: () => Promise<void>;
  isLoadingMore?: boolean;
}

export default function HistoryView({ users = [], currentUser = null }: Props) {
  // Default period: current day
  const [startDate, setStartDate] = useState(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  });
  const [endDate, setEndDate] = useState(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  });

  const [selectedActorId, setSelectedActorId] = useState('');
  const [selectedEntityType, setSelectedEntityType] = useState('');
  const [selectedAction, setSelectedAction] = useState('');
  const [page, setPage] = useState(1);

  const {
    searchTerm,
    setSearchTerm,
    debouncedSearchTerm,
    triggerImmediateSearch,
    clearSearch,
  } = useDebouncedSearch('', 350, () => setPage(1));

  // Reset page to 1 whenever date/dropdown filters change
  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, selectedActorId, selectedEntityType, selectedAction]);

  const historyFilters = useMemo(
    () => ({
      startDate,
      endDate,
      searchTerm: debouncedSearchTerm,
      actorId: selectedActorId,
      entityType: selectedEntityType,
      action: selectedAction,
    }),
    [startDate, endDate, debouncedSearchTerm, selectedActorId, selectedEntityType, selectedAction]
  );

  const { data: paginatedData, isLoading, isFetching } = usePaginatedHistory(
    page,
    historyFilters,
    currentUser
  );
  const isHistorySearching = isFetching && Boolean(debouncedSearchTerm.trim());
  const isHistoryTableFetching = isFetching && !isLoading;

  // Live user filter options by UUID (so renamed users always match via actor_id FK)
  const actorFilterOptions = useMemo(() => {
    const sortedUsers = [...users]
      .filter(u => u && u.id && u.name)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ka'));

    return [
      ...sortedUsers.map(u => ({ value: u.id, label: u.name })),
      { value: '__system__', label: 'სისტემა' },
    ];
  }, [users]);

  const columns: ColumnConfig<ChangeHistory>[] = [
    {
      header: 'თარიღი და დრო',
      key: 'date_time',
      render: (log) => formatDateTime(log.date_time),
    },
    {
      header: 'მომხმარებელი',
      key: 'actor_id',
      render: (log) => {
        const actorName = log.resolved_actor_name || 'სისტემა';
        if (actorName === 'სისტემა') {
          return (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-bold tracking-wide whitespace-nowrap bg-slate-100 text-slate-700 border-slate-200">
              {actorName}
            </span>
          );
        }
        return actorName;
      },
    },
    {
      header: 'მოდული',
      key: 'entity_type',
      render: (log) => getEntityLabel(log.entity_type),
    },
    {
      header: 'მოქმედება',
      key: 'action',
      className: 'whitespace-nowrap',
      render: (log) => (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-bold tracking-wide whitespace-nowrap ${getActionStyle(
            log.action,
            log.operation
          )}`}
        >
          {getActionLabel(log.action, log.operation)}
        </span>
      ),
    },
    {
      header: 'ობიექტი',
      key: 'entity_id',
      className: 'max-w-[220px]',
      render: (log) => {
        const label = log.resolved_entity_label || '-';
        return (
          <div className="max-w-[220px] truncate" title={label !== '-' ? label : ''}>
            {label}
          </div>
        );
      },
    },
    {
      header: 'ცვლილებები',
      key: 'changes',
      className: 'whitespace-normal',
      render: (log) => {
        const diffs = log.resolved_changes || [];
        const summary = log.resolved_summary;

        if (!summary && diffs.length === 0) {
          return '-';
        }

        return (
          <div className="space-y-1 max-w-[440px] whitespace-normal break-words text-xs font-sans text-gray-700 leading-normal">
            {summary && (
              <div>{summary}</div>
            )}
            {diffs.length > 0 && (
              <div className="space-y-0.5">
                {diffs.map((diff, idx) => (
                  <div key={`${diff.field}-${idx}`}>
                    <span className="font-semibold text-gray-800">{diff.label}: </span>
                    {diff.oldDisplay && diff.newDisplay ? (
                      <>
                        <span className="text-gray-400 line-through">{diff.oldDisplay}</span>
                        <span className="text-gray-400 mx-1.5">→</span>
                        <span className="text-gray-800">{diff.newDisplay}</span>
                      </>
                    ) : diff.newDisplay ? (
                      <span className="text-gray-800">{diff.newDisplay}</span>
                    ) : diff.oldDisplay ? (
                      <span className="text-gray-400 line-through">{diff.oldDisplay}</span>
                    ) : (
                      '-'
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      },
    },
  ];

  const logs = paginatedData?.logs ?? [];
  const totalCount = paginatedData?.totalCount ?? 0;

  return (
    <div className="space-y-6 text-left">
      <PageHeader title="ცვლილებების ისტორია" />

      <div className="flex flex-col md:flex-row items-center gap-4 w-full">
        <PeriodFilter
          startDate={startDate}
          setStartDate={setStartDate}
          endDate={endDate}
          setEndDate={setEndDate}
        />

        <div className="flex-1 w-full">
          <CentralSearchBar
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            onSearchSubmit={triggerImmediateSearch}
            onClear={clearSearch}
            isSearching={isHistorySearching}
            idPrefix="history-search"
            searchPlaceholder="მოძებნეთ მომხმარებელი, მომწოდებელი, შეკვეთა, ტრანსპორტი..."
            filters={[
              {
                label: 'მომხმარებელი',
                value: selectedActorId,
                placeholder: 'ყველა მომხმარებელი',
                onChange: setSelectedActorId,
                options: actorFilterOptions,
              },
              {
                label: 'მოდული',
                value: selectedEntityType,
                placeholder: 'ყველა მოდული',
                onChange: setSelectedEntityType,
                options: AUDIT_ENTITY_OPTIONS,
              },
              {
                label: 'მოქმედება',
                value: selectedAction,
                placeholder: 'ყველა მოქმედება',
                onChange: setSelectedAction,
                options: AUDIT_ACTION_OPTIONS,
              },
            ]}
          />
        </div>
      </div>

      <div className="space-y-4">
        <StandardTable
          data={logs}
          columns={columns}
          serverTotalCount={totalCount}
          page={page}
          onPageChange={setPage}
          isLoading={isLoading}
          isSearching={isHistoryTableFetching}
          emptyMessage="არჩეული ფილტრებით ჩანაწერები არ მოიძებნა."
        />
      </div>
    </div>
  );
}
