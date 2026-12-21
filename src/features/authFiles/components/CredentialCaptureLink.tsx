import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { credentialCapturePath, useLogLinksEnabled } from '@/features/usageDetails/logLinks';
import styles from '@/styles/views/AuthFilesPage.module.scss';

export function CredentialCaptureLink({ authIndex }: { authIndex: string | null }) {
  const { t } = useTranslation();
  const path = useLogLinksEnabled() && credentialCapturePath(authIndex);
  return path ? (
    <Link className={styles.credentialTargetLink} to={path}>
      {t('request_log_links.capture')}
    </Link>
  ) : null;
}
