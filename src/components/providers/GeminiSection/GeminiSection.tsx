import iconGemini from '@/assets/icons/gemini.svg';
import { ProviderSection, type NativeSectionProps } from '@/features/providers/ProviderSection';

export function GeminiSection({
  kind = 'gemini',
  ...props
}: NativeSectionProps & { kind?: 'gemini' | 'interactions' }) {
  return <ProviderSection {...props} family={kind} icon={iconGemini} />;
}
