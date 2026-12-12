import iconCodex from '@/assets/icons/codex.svg';
import { ProviderSection, type NativeSectionProps } from '@/features/providers/ProviderSection';

export function CodexSection({
  provider = 'codex',
  ...props
}: NativeSectionProps & { provider?: 'codex' | 'xai' }) {
  return (
    <ProviderSection
      {...props}
      family={provider}
      icon={provider === 'codex' ? iconCodex : undefined}
    />
  );
}
