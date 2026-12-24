import type { ReactElement, ReactNode } from 'react';
import type { CodexRateLimitResetCredit } from '@/types/quota';
import type styles from '@/styles/views/QuotaPage.module.scss';

export interface QuotaProgressBarProps {
  percent: number | null;
  highThreshold: number;
  mediumThreshold: number;
}

export interface QuotaRenderHelpers {
  styles: typeof styles;
  QuotaProgressBar: (props: QuotaProgressBarProps) => ReactElement;
  renderResetCreditAction?: (credit: CodexRateLimitResetCredit) => ReactNode;
}
