import type { TFunction } from 'i18next';
import { CredentialBatchBar } from '../components/CredentialBatchBar';
import { getTypeLabel } from '../constants';
import type { CredentialDesk } from '../hooks/useCredentialDesk';
import type { useCredentialQuery } from './useCredentialQuery';
import type { DeskAccountRefresh, DeskBatch } from './useDeskBatch';
import type { DeskSession } from './useDeskSession';

type Query = ReturnType<typeof useCredentialQuery>;

export function deleteAction(
  desk: Pick<CredentialDesk, 'source' | 'filters' | 'hasFilters' | 'update'>,
  { data, results, queryPending }: Pick<Query, 'data' | 'results' | 'queryPending'>,
  t: TFunction
) {
  const { filter, recoveryFilter, problemOnly, enabledOnly, disabledOnly } = desk.filters;
  const { update } = desk;
  const filteredResult =
    desk.source !== 'all' ||
    desk.filters.priorityFilter !== 'all' ||
    desk.filters.planFilter !== 'all' ||
    Boolean(desk.filters.search.trim());

  const scoped =
    filteredResult || problemOnly || enabledOnly || disabledOnly || recoveryFilter !== 'all';
  const deleteLabel = scoped
    ? t('auth_files.delete_filtered_result_button')
    : filter === 'all'
      ? t('auth_files.delete_all_button')
      : `${t('common.delete')} ${getTypeLabel(t, filter)}`;
  return {
    deleteLabel,
    deleteBusy: queryPending || !!data.error || (desk.hasFilters && results.count === 0),
    onDeleteAll: () =>
      void data.handleDeleteAll({
        filter,
        recoveryState: recoveryFilter,
        problemOnly,
        enabledOnly,
        disabledOnly,
        filteredResult,
        onResetFilterToAll: () => update({ filter: 'all' }),
        onResetRecoveryState: () => update({ recoveryFilter: 'all' }),
        onResetProblemOnly: () => update({ problemOnly: false }),
        onResetEnabledOnly: () => update({ enabledOnly: false }),
        onResetDisabledOnly: () => update({ disabledOnly: false }),
      }),
  };
}

export function renderBatchBar(
  { isCurrentLayer, connectionGenerationKey, disableControls }: DeskSession,
  {
    data,
    queryPending,
    selection,
    serverPagination,
    reload,
  }: Pick<Query, 'data' | 'queryPending' | 'selection' | 'serverPagination' | 'reload'>,
  batch: Pick<DeskBatch, 'settingsSaving' | 'openSettings' | 'identity' | 'targets'>,
  { account, accountCount }: DeskAccountRefresh,
  sourceUnavailable: boolean,
  recovery: boolean
) {
  if (!isCurrentLayer || data.selectionCount <= 0) return null;
  const { selectingFiltered, selectablePageItems, selectableFilteredItems } = selection;
  const hasFiltered =
    !sourceUnavailable &&
    !queryPending &&
    !data.loading &&
    !data.error &&
    (serverPagination ? data.filesTotal > 0 : selectableFilteredItems.length > 0);
  return (
    <CredentialBatchBar
      key={connectionGenerationKey}
      data={data}
      disabled={disableControls || selectingFiltered || queryPending || Boolean(data.error)}
      selectable={selectablePageItems}
      hasFiltered={hasFiltered}
      selecting={selectingFiltered}
      onSelectFiltered={selection.selectFiltered}
      onDeselect={data.deselectAll}
      names={selection.selectedNames}
      downloadable={selection.selected.some((file) => !file.config_ref)}
      settingsSaving={batch.settingsSaving}
      openSettings={batch.openSettings}
      accountCount={accountCount}
      account={account}
      identity={batch.identity}
      targets={batch.targets}
      recovery={recovery}
      reload={reload}
    />
  );
}
