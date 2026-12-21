import { Suspense, lazy, useRef, useState, useCallback, useMemo, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ViewUpdate } from '@codemirror/view';
import type { ChangeSet } from '@codemirror/state';
import { sourceEditorText } from './document/sourceText';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { useThemeStore } from '@/stores';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconChevronDown, IconChevronUp, IconSearch } from '@/components/ui/icons';
import { findYamlMatch } from './sourceSearch';
import styles from '@/styles/views/ConfigPage.module.scss';
const LazyConfigSourceEditor = lazy(() => import('@/components/config/ConfigSourceEditor'));

type Props = {
  content: string;
  onChange: (value: string, changes?: ChangeSet) => void;
  query: string;
  setQuery: (value: string) => void;
  disabled: boolean;
  readOnly: boolean;
};

export function ConfigSourceWorkspace({
  content,
  onChange,
  query,
  setQuery,
  disabled,
  readOnly,
}: Props) {
  const { t } = useTranslation();
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const editorRef = useRef<ReactCodeMirrorRef | null>(null);
  const [searchResults, setResults] = useState<{ current: number; total: number }>();
  const editorText = useMemo(() => sourceEditorText(content), [content]);
  const handleChange = useCallback(
    (value: string, update?: ViewUpdate) => {
      setResults(undefined);
      onChange(value, update?.changes);
    },
    [onChange]
  );
  function changeQuery(value: string) {
    setQuery(value);
    setResults(undefined);
  }
  function executeSearch(direction: 'next' | 'prev') {
    const view = editorRef.current?.view;
    if (!view || !query || disabled) return;
    const selection = view.state.selection.main;
    const { match, current, total } = findYamlMatch(
      view.state.doc,
      query,
      selection.from,
      direction,
      !selection.empty
    );
    setResults({ current, total });
    if (!match) return;
    view.dispatch({ selection: { anchor: match.from, head: match.to }, scrollIntoView: true });
    view.focus();
  }
  function handleSearchKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    executeSearch(e.shiftKey ? 'prev' : 'next');
  }
  return (
    <div className={styles.sourceWorkspace}>
      <div className={styles.sourceToolbar}>
        <div className={styles.searchInputWrapper}>
          <Input
            value={query}
            aria-label={t('config_management.search_placeholder')}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('config_management.search_placeholder', {
              defaultValue: '搜索配置内容...',
            })}
            disabled={disabled}
            className={styles.searchInput}
            rightElement={
              <div className={styles.searchRight}>
                {query && searchResults && (
                  <span className={styles.searchCount} role="status">
                    {searchResults.total > 0
                      ? `${searchResults.current} / ${searchResults.total}`
                      : t('config_management.search_no_results', {
                          defaultValue: '无结果',
                        })}
                  </span>
                )}
                <button
                  type="button"
                  className={styles.searchButton}
                  onClick={() => executeSearch('next')}
                  disabled={!query || disabled}
                  aria-label={t('config_management.search_button')}
                  title={t('config_management.search_button', { defaultValue: '搜索' })}
                >
                  <IconSearch size={16} />
                </button>
              </div>
            }
          />
        </div>

        <div className={styles.searchActions}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => executeSearch('prev')}
            disabled={!query || !searchResults?.total || disabled}
            aria-label={t('config_management.search_prev')}
            title={t('config_management.search_prev', { defaultValue: '上一个' })}
          >
            <IconChevronUp size={16} />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => executeSearch('next')}
            disabled={!query || !searchResults?.total || disabled}
            aria-label={t('config_management.search_next')}
            title={t('config_management.search_next', { defaultValue: '下一个' })}
          >
            <IconChevronDown size={16} />
          </Button>
        </div>
      </div>

      <div className={styles.editorWrapper}>
        <Suspense fallback={null}>
          <LazyConfigSourceEditor
            editorRef={editorRef}
            value={editorText}
            onChange={handleChange}
            theme={resolvedTheme}
            editable={!disabled && !readOnly}
            placeholder={t('config_management.editor_placeholder')}
          />
        </Suspense>
      </div>
    </div>
  );
}
