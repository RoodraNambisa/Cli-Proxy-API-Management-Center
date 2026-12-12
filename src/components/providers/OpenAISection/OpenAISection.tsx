import iconOpenaiLight from '@/assets/icons/openai-light.svg';
import iconOpenaiDark from '@/assets/icons/openai-dark.svg';
import type { OpenAIProviderConfig } from '@/types';
import { ProviderSection, type SectionProps } from '@/features/providers/ProviderSection';

export function OpenAISection({
  resolvedTheme,
  ...props
}: SectionProps<OpenAIProviderConfig> & { resolvedTheme: string }) {
  return (
    <ProviderSection
      {...props}
      family="openai"
      icon={resolvedTheme === 'dark' ? iconOpenaiDark : iconOpenaiLight}
    />
  );
}
