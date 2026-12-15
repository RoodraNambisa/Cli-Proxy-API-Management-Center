import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { IconSearch, IconX, IconCheck } from '@/components/ui/icons';
import { Pager } from '@/features/routing/Pager';
import {
  credentialText,
  displayNames,
  lookupUrl,
  useCredentialDirectory,
  type Displays,
  type Directory,
} from './names';
import styles from './CredentialPicker.module.scss';

type Props = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
  connection?: ApiClientConnectionSnapshot;
  multiple?: boolean;
  placeholder?: string;
};
const size = 20;
const split = (v: string) =>
  Array.from(
    new Set(
      v
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );

export function CredentialPicker(props: Props) {
  const { t } = useTranslation();
  const { value, onChange, label, disabled, connection, placeholder, multiple } = props;
  const [opened, setOpened] = useState<ApiClientConnectionSnapshot>();
  const live = connection ?? (opened ? apiClient.captureConnection() : undefined);
  const open =
    opened &&
    live &&
    opened.apiBase === live.apiBase &&
    opened.generation === live.generation &&
    opened.serverId === live.serverId &&
    opened.managementKey === live.managementKey;
  // Drop an unfinished selection on a connection change, including A → B → A.
  if (opened && (!open || disabled)) setOpened(undefined);
  const selected = useMemo(() => split(value), [value]);
  const saved = useCredentialDirectory(selected, connection);
  const labels = useMemo(() => displayNames(saved), [saved]);
  const id = useId();
  return (
    <div className={styles.picker}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.field}>
        <button
          type="button"
          id={id}
          aria-label={label}
          aria-haspopup="dialog"
          disabled={disabled}
          className={styles.pick}
          onClick={() => setOpened(connection ?? apiClient.captureConnection())}
          title={selected.join(', ')}
        >
          <IconSearch size={15} />
          <span>
            {selected.length
              ? selected.map((s) => credentialText(s, labels)).join(' · ')
              : placeholder || t('routing_credentials.empty')}
          </span>
        </button>
        {!!value && (
          <button
            type="button"
            className={styles.clear}
            aria-label={t('credential_picker.clear', { label })}
            disabled={disabled}
            onClick={() => onChange('')}
          >
            <IconX size={15} />
          </button>
        )}
      </div>
      {open && opened && !disabled && (
        <DirectoryDialog
          saved={saved}
          label={label}
          selected={selected}
          multiple={multiple}
          server={opened}
          onSave={(values) => {
            onChange(values.join(', '));
            setOpened(undefined);
          }}
          close={() => setOpened(undefined)}
        />
      )}
    </div>
  );
}

type DialogProps = Pick<Props, 'label' | 'multiple'> & {
  server: ApiClientConnectionSnapshot;
  saved: Displays;
  selected: string[];
  onSave: (values: string[]) => void;
  close: () => void;
};

function DirectoryDialog({ label, server, selected, saved, multiple, onSave, close }: DialogProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  const [chosen, setChosen] = useState(selected);
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [result, setResult] = useState<{ query: typeof query; data?: Directory }>();
  const [known, setKnown] = useState<Displays>({});
  const current = query === result?.query ? result : undefined;
  const data = current?.data;
  // Resolve collisions across the current page and all selected credentials.
  // Retain metadata only for selections, never for every visited result.
  const options = useMemo(
    () => displayNames({ ...saved, ...known, ...data?.names }),
    [saved, known, data]
  );
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(
      () => {
        void apiClient
          .postAtConnection<Directory>(
            server,
            lookupUrl,
            { ...query, page_size: size },
            { signal: ctrl.signal }
          )
          .then((data) => {
            if (!ctrl.signal.aborted)
              setResult({
                query,
                data: data?.names && Array.isArray(data.indexes) ? data : undefined,
              });
          })
          .catch(() => {
            if (!ctrl.signal.aborted) setResult({ query });
          });
      },
      query.search ? 220 : 0
    );
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [server, query]);
  const pick = (id: string) => {
    if (!multiple) {
      onSave([id]);
      return;
    }
    if (chosen.includes(id)) {
      setChosen(chosen.filter((s) => s !== id));
      setKnown((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } else {
      const item = data?.names[id];
      if (item) setKnown((prev) => ({ ...prev, [id]: item }));
      setChosen([...chosen, id]);
    }
  };
  const typed = draft.trim();
  const manual =
    !!typed &&
    /^[\w.:-]{1,128}$/.test(typed) &&
    !/^(?:sk[-_]|rk[-_]|bearer|eyJ|AIza)/i.test(typed) &&
    (!data || /^[a-f0-9]{16}$/i.test(typed)) &&
    !data?.indexes?.includes(typed);
  return (
    <Modal
      open
      title={label}
      onClose={close}
      width={580}
      footer={
        multiple ? (
          <>
            <Button variant="ghost" onClick={close} type="button">
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={() => onSave(chosen)}>
              {t('common.confirm')}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className={styles.dialog}>
        <input
          type="search"
          autoComplete="off"
          spellCheck={false}
          className="input"
          maxLength={128}
          value={draft}
          aria-label={t('credential_picker.search')}
          placeholder={t('credential_picker.search')}
          onChange={(e) => {
            const search = e.target.value;
            setDraft(search);
            setQuery({ page: 1, search: search.trim() });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.nativeEvent.isComposing) return;
              if (data?.total === 1 && data.indexes?.length === 1) pick(data.indexes[0]);
              else if (manual && current) pick(typed);
            }
          }}
        />
        {multiple && chosen.length > 0 && (
          <div className={styles.chips}>
            {chosen.map((id) => (
              <button type="button" title={id} key={id} onClick={() => pick(id)}>
                {credentialText(id, options)}
                <IconX size={13} />
              </button>
            ))}
          </div>
        )}
        <div className={styles.choices} aria-busy={!current}>
          {!current && (
            <p className="hint" role="status">
              {t('common.loading')}
            </p>
          )}
          {current && !data && (
            <p className="hint" role="status">
              {t('routing_credentials.load_error')}
            </p>
          )}
          {data && !data.indexes?.length && <p className="hint">{t('route_board.no_results')}</p>}
          {data?.indexes?.map((id) => {
            const item = data.names[id];
            if (!item) return null;
            const name = credentialText(id, options);
            return (
              <button
                type="button"
                key={id}
                aria-pressed={chosen.includes(id)}
                title={id}
                onClick={() => pick(id)}
              >
                <span>
                  {name}
                  <small>
                    {[
                      item.provider,
                      item.email,
                      item.file && item.file !== name ? item.file : '',
                      t('route_board.priority') + ' ' + item.priority,
                      item.position ? '#' + item.position : '',
                      item.disabled ? t('common.disabled') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {chosen.includes(id) && <IconCheck size={16} />}
              </button>
            );
          })}
          {manual && current && (
            <button type="button" onClick={() => pick(typed)}>
              {t('credential_picker.exact', { id: typed })}
            </button>
          )}
        </div>
        <Pager
          page={query.page}
          size={size}
          total={data?.total ?? 0}
          onPage={(page) => setQuery({ ...query, page })}
        />
      </div>
    </Modal>
  );
}
