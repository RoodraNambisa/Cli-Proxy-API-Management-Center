import iconVertex from '@/assets/icons/vertex.svg';
import { ProviderSection, type NativeSectionProps } from '@/features/providers/ProviderSection';

export function VertexSection(props: NativeSectionProps) {
  return <ProviderSection {...props} family="vertex" icon={iconVertex} />;
}
