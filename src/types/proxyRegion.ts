export type RegionSnapshot = {
  application?: ProxyRegionApplication;
  route_id: string;
  ip: string;
  timezone: string;
  country: string;
  suggested_language: string;
  observation_source: string;
  cache_state: string;
  cache_age_seconds: number;
  refresh_state: string;
  reason?: string;
  retry_after_seconds?: number;
  detected_at: string;
  observed_at: string;
  last_failure?: string;
  next_retry?: string;
  timezone_source?: string;
  language_source?: string;
};

export type ProxyRegionField = {
  value: string;
  source: string;
  state: string;
  follow_proxy: boolean;
  proxy_value?: string;
  proxy_source?: string;
};
export type ProxyRegionApplication = {
  kind: 'configuration_preview';
  evaluated_at: string;
  auth_disabled: boolean;
  binding_id?: string;
  route_source?: string;
  scope?: string;
  timezone: ProxyRegionField;
  language: ProxyRegionField;
  cache_state?: string;
  refresh_state?: string;
  reason?: string;
};
export type ProxyRegionCredential = {
  auth_id: string;
  auth_index: string;
  name: string;
  provider: string;
  disabled: boolean;
  pool?: string;
  entry?: string;
  bound: boolean;
};
export type RegionPagination = {
  page: number;
  page_size: number;
  total_pages: number;
  total: number;
};
