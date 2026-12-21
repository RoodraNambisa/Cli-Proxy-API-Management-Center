import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export function useEditorBack() {
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { fromAiProviders?: boolean } | null };
  return useCallback(() => {
    if (state?.fromAiProviders) navigate(-1);
    else navigate('/ai-providers', { replace: true });
  }, [state, navigate]);
}
