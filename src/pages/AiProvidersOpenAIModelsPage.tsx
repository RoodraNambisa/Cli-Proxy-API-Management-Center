import { useOutletContext } from 'react-router-dom';
import { ModelDiscoveryPage } from '@/features/providers/ModelDiscoveryPage';
import type { OpenAIEditOutletContext } from '@/features/providers/drafts/editorContext';

export function AiProvidersOpenAIModelsPage() {
  const outlet = useOutletContext<OpenAIEditOutletContext>();
  const { form } = outlet;
  return (
    <ModelDiscoveryPage
      provider="openai"
      input={{
        baseUrl: form.baseUrl,
        headers: form.headers,
        apiKey: form.apiKeyEntries.find((entry) => entry.apiKey?.trim())?.apiKey,
      }}
      disableControls={outlet.disableControls}
      invalidIndexParam={outlet.invalidIndexParam}
      invalidIndex={outlet.invalidIndex}
      loadFailure={outlet.loadFailure}
      retryLoad={outlet.retryLoad}
      loading={outlet.loading}
      saving={outlet.saving}
      mergeDiscoveredModels={outlet.mergeDiscoveredModels}
    />
  );
}
