// A single vocabulary for the visual draft, YAML validation and settings search.
export const projectMediaFields = [
  ['multimediaRealtime', 'realtime', 'realtime'],
  ['multimediaAudio', 'audio', 'audio'],
  ['multimediaRealtimeClientSecrets', 'realtime-client-secrets', 'realtimeClientSecrets'],
  ['multimediaLiveTools', 'live-tools', 'liveTools'],
  ['multimediaLiveConnections', 'live-connections', 'liveConnections'],
  ['multimediaLiveStorage', 'live-storage', 'liveStorage'],
] as const;
export const projectVisualFields = projectMediaFields.map(([field]) => field);
export type ProjectMediaValues = Record<(typeof projectMediaFields)[number][0], boolean>;
export type ProjectMediaKey = (typeof projectMediaFields)[number][1];
export type ProjectMediaSettings = Partial<Record<(typeof projectMediaFields)[number][2], boolean>>;
export type ProjectMediaModel = {
  id: string;
  realtime?: 'realtime' | 'transcription' | 'translation';
  transcription: boolean;
  translation: boolean;
  speech: boolean;
};
