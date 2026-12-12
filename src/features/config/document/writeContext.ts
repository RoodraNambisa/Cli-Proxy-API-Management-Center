import type { VisualConfigValues } from '@/types/visualConfig';
import { type YamlDocument } from '@/features/config/document/yaml';

export type WriteContext = {
  currentYaml: string;
  doc: YamlDocument;
  values: VisualConfigValues;
  baselineValues: VisualConfigValues;
  dirtyFields: ReadonlySet<string>;
  apiKeyOrigins?: readonly number[];
};
