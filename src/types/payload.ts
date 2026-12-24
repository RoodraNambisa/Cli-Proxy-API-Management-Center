export type PayloadModelEntry = {
  fromProtocol?: string;
  id: string;
  name: string;
  protocol?: string;
};

export type ReplaceRole = 'system' | 'developer' | 'user' | 'paths';
export type ReplacementStep = { id: string; regex: boolean; source: string; replacement: string };
export type ReplacementRule = {
  id: string;
  models: (PayloadModelEntry & { extra?: Record<string, unknown> })[];
  role: ReplaceRole;
  all: boolean;
  positions: string;
  paths: string;
  steps: ReplacementStep[];
  extra?: Record<string, unknown>;
  targetExtra?: Record<string, unknown>;
};
