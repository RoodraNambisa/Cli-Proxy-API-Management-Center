import { AxiosHeaders, type AxiosResponse } from 'axios';

export function configResponse(data: unknown, etag?: string): AxiosResponse<unknown> {
  return {
    data,
    headers: etag ? { etag } : {},
    status: 200,
    statusText: 'OK',
    config: { headers: new AxiosHeaders() },
  };
}
