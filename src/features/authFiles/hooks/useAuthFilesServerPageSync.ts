import { type Dispatch, type SetStateAction, useEffect } from 'react';

export function useAuthFilesServerPageSync(
  requestedPage: number | undefined,
  responsePage: unknown,
  responseVersion: number,
  setPage: Dispatch<SetStateAction<number>>
) {
  useEffect(() => {
    if (requestedPage === undefined || responseVersion <= 0) return;
    const resolvedPage = Number(responsePage);
    if (!Number.isSafeInteger(resolvedPage) || resolvedPage < 1 || resolvedPage === requestedPage)
      return;
    // A response may clamp the requested page. A newer click or search reset
    // can already be queued when this passive effect runs.
    setPage((currentPage) => (currentPage === requestedPage ? resolvedPage : currentPage));
  }, [requestedPage, responsePage, responseVersion, setPage]);
}
