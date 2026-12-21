import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { AuthFileDependencyAction } from '@/services/api';
import type { AuthFileDependencyDeleteState } from '@/features/authFiles/hooks/useAuthFilesData';
import styles from '@/styles/views/AuthFilesPage.module.scss';

export type AuthFilesDependencyDeleteModalProps = {
  state: AuthFileDependencyDeleteState;
  onClose: () => void;
  onConfirm: (action: AuthFileDependencyAction) => void | Promise<void>;
};

export function AuthFilesDependencyDeleteModal(props: AuthFilesDependencyDeleteModalProps) {
  const { t } = useTranslation();
  const { state, onClose, onConfirm } = props;
  const [choice, setChoice] = useState<{ names: string[]; action: AuthFileDependencyAction }>();
  const pending = choice?.names === state.names ? choice.action : undefined;
  const confirmation = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pending) confirmation.current?.focus();
  }, [pending]);
  const mixed = state.names.length > state.sourceCount;
  const api = state.apiCount ?? 0;
  const retained = state.retainedCount ?? state.sourceCount;
  const impact = (action: AuthFileDependencyAction) => {
    const keep = action === 'retain' ? retained : 0;
    return t('credential_desk.delete_impact', {
      keep,
      files: state.names.length - api - keep,
      api,
      extra: action === 'cascade' ? (state.unselectedDependents ?? state.dependentCount) : 0,
    });
  };
  const choose = (action: AuthFileDependencyAction) => {
    if (mixed) setChoice({ names: state.names, action });
    else void onConfirm(action);
  };
  const visibleDependents = state.dependentNames.slice(0, 8);
  const hiddenDependentCount = Math.max(0, state.dependentNames.length - visibleDependents.length);

  return (
    <Modal
      open={state.open}
      onClose={onClose}
      closeDisabled={state.submitting}
      width={620}
      title={t('auth_files.delete_dependency_title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={state.submitting}>
            {t('common.cancel')}
          </Button>
          {pending ? (
            <Button
              variant="danger"
              loading={state.submitting}
              onClick={() => void onConfirm(pending)}
            >
              {t('credential_desk.confirm_delete')}
            </Button>
          ) : (
            <>
              {retained > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => choose('retain')}
                  loading={state.submitting}
                >
                  {t('auth_files.delete_dependency_retain')}
                </Button>
              )}
              <Button variant="danger" onClick={() => choose('cascade')} loading={state.submitting}>
                {t('auth_files.delete_dependency_cascade')}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className={styles.dependencyDeleteContent}>
        <p>
          {t('auth_files.delete_dependency_summary', {
            sources: state.sourceCount,
            selected: state.names.length,
            dependents: state.dependentCount,
          })}
        </p>

        {visibleDependents.length > 0 ? (
          <div className={styles.dependencyDeleteNames}>
            <span>{t('auth_files.delete_dependency_web_files')}</span>
            <ul>
              {visibleDependents.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
            {hiddenDependentCount > 0 ? (
              <small>
                {t('auth_files.delete_dependency_more', { count: hiddenDependentCount })}
              </small>
            ) : null}
          </div>
        ) : null}

        {retained < state.sourceCount && (
          <p>{t('credential_desk.all_copies_selected', { count: state.sourceCount - retained })}</p>
        )}
        {pending ? (
          <div
            className={styles.dependencyDeleteNames}
            role="alert"
            ref={confirmation}
            tabIndex={-1}
          >
            <strong>{impact(pending)}</strong>
            {t('credential_desk.irreversible')}
          </div>
        ) : (
          <div className={styles.dependencyDeleteChoices}>
            {retained > 0 && (
              <div>
                <strong>{t('auth_files.delete_dependency_retain')}</strong>
                <span>
                  {mixed ? impact('retain') : t('auth_files.delete_dependency_retain_hint')}
                </span>
              </div>
            )}
            <div className={styles.dependencyDeleteDangerChoice}>
              <strong>{t('auth_files.delete_dependency_cascade')}</strong>
              <span>
                {mixed ? impact('cascade') : t('auth_files.delete_dependency_cascade_hint')}
              </span>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
