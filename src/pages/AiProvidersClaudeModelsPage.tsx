import { useOutletContext } from 'react-router-dom';
import { ModelDiscoveryPage } from '@/features/providers/ModelDiscoveryPage';
import type { ClaudeEditOutletContext } from '@/features/providers/drafts/editorContext';

export function AiProvidersClaudeModelsPage() {
  const outlet = useOutletContext<ClaudeEditOutletContext>();
  const { form } = outlet;
  return (
    <ModelDiscoveryPage
      provider="claude"
      input={{ baseUrl: form.baseUrl, headers: form.headers, apiKey: form.apiKey }}
      disableControls={outlet.disableControls}
      invalidIndexParam={outlet.invalidIndexParam}
      invalidIndex={outlet.invalidIndex}
      loading={outlet.loading}
      saving={outlet.saving}
      mergeDiscoveredModels={outlet.mergeDiscoveredModels}
    />
  );
}
