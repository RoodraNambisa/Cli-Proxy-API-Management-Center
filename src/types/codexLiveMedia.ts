export interface CodexLiveICEServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export const webRTCModes = ['direct', 'auto', 'relay'] as const;
export type WebRTCMode = (typeof webRTCModes)[number];

export interface CodexLiveMediaConfig {
  mode?: WebRTCMode;
  enabled: boolean;
  maxSessions: number;
  maxVideoKbps: number;
  disablePrivateRemoteIps: boolean;
  publicIp: string;
  udpPortMin: number;
  udpPortMax: number;
  iceServers: CodexLiveICEServer[];
}

export interface CodexLiveICEVisualEntry {
  id: string;
  sourceIndex?: number;
  urls: string;
  username: string;
  credential: string;
}

export interface CodexLiveMediaVisualConfig {
  mode?: WebRTCMode;
  enabled: boolean;
  maxSessions: string;
  maxVideoKbps: string;
  disablePrivateRemoteIps: boolean;
  publicIp: string;
  udpPortMin: string;
  udpPortMax: string;
  iceServers: CodexLiveICEVisualEntry[];
}

export const DEFAULT_CODEX_LIVE_MEDIA: CodexLiveMediaVisualConfig = {
  enabled: false, maxSessions: '0', maxVideoKbps: '0', disablePrivateRemoteIps: false, publicIp: '',
  udpPortMin: '0', udpPortMax: '0', iceServers: [],
};

export type CodexLiveMediaValidationCode =
  | 'codex_media_capacity' | 'codex_media_video_kbps' | 'codex_media_ports' | 'codex_media_ip'
  | 'codex_media_ice_url' | 'codex_media_ice_credentials';
