import iconClaude from '@/assets/icons/claude.svg';
import { ProviderSection, type NativeSectionProps } from '@/features/providers/ProviderSection';

export function ClaudeSection(props: NativeSectionProps) {
  return <ProviderSection {...props} family="claude" icon={iconClaude} />;
}
