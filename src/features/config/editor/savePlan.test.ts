import { describe, expect, it, vi } from 'vitest';
import { readVisualDocument } from '../document/read';
import {
  ConfigChanged,
  verifyLegacyPanelBase,
  verifySavedDocument,
  type LoadedRevision,
} from './documentChecks';
import { localComparison, planConfigSave } from './savePlan';

const saved = 'port: 80\n# base\n';
const revision: LoadedRevision = { key: 'session', encoding: 'utf-8' };
const draft = {
  activeTab: 'visual' as const,
  saved,
  base: saved,
  content: saved,
  hasSourceDraft: false,
};

function editPort() {
  const baselineValues = readVisualDocument(saved);
  return {
    baselineValues,
    storageDefaults: baselineValues.storageDefaults!,
    visualDirty: true,
    visualDirtyFields: ['port'],
    applyVisualChangesToYaml: vi.fn((yaml: string) => yaml.replace('port: 80', 'port: 81')),
  };
}

describe('reviewing a configuration change', () => {
  it('keeps independent legacy changes in a save, and uses the loaded baseline for conflict review', () => {
    const form = editPort();
    const latest = { yaml: saved + 'debug: true\n', tag: undefined };
    const plan = planConfigSave(latest, revision, draft, form);
    expect(plan.modified).toBe('port: 81\n# base\ndebug: true\n');
    expect(form.applyVisualChangesToYaml).toHaveBeenCalledWith(latest.yaml, { strict: true });
    expect(localComparison(draft, form)).toBe('port: 81\n# base\n');
    expect(() => planConfigSave({ ...latest, yaml: 'port: 82\n' }, revision, draft, form)).toThrow(
      ConfigChanged
    );
    expect(() =>
      planConfigSave(latest, revision, { ...draft, hasSourceDraft: true }, form)
    ).toThrow(ConfigChanged);
  });

  it('rejects encoding and version changes before invoking the writer', () => {
    const form = editPort();
    const tagged = { ...revision, tag: '"one"' };
    for (const latest of [
      { yaml: saved, tag: '"one"', encoding: 'utf-16be' as const },
      { yaml: saved, tag: undefined },
      { yaml: saved, tag: '"two"' },
      { yaml: saved + '# other\n', tag: '"one"' },
    ]) {
      expect(() => planConfigSave(latest, tagged, draft, form)).toThrow(ConfigChanged);
    }
    expect(form.applyVisualChangesToYaml).not.toHaveBeenCalled();
  });

  it('only considers changes in the first document when determining probes and restart hints', () => {
    const form = editPort();
    const source = { ...draft, activeTab: 'source' as const };
    const settings = 'commercial-mode: true\ncodex: {time-context: {enabled: true}}\n';
    const plan = (content: string) =>
      planConfigSave({ yaml: saved, tag: undefined }, revision, { ...source, content }, form);
    expect(plan(saved + '---\n' + settings)).toMatchObject({
      commercialModeChanged: false,
      checkTimeContext: false,
    });
    expect(plan(saved + settings)).toMatchObject({
      commercialModeChanged: true,
      checkTimeContext: true,
    });
    expect(form.applyVisualChangesToYaml).not.toHaveBeenCalled();
  });

  it('only allows a changed legacy head after a previous panel wrote, still checking the tail', () => {
    const verify = vi.fn();
    const latest = { yaml: 'port: 82\n', tag: undefined };
    expect(() => verifyLegacyPanelBase(latest, saved, 'utf-8', false, verify)).toThrow(
      ConfigChanged
    );
    expect(() => verifyLegacyPanelBase(latest, saved, 'utf-16le', true, verify)).toThrow(
      ConfigChanged
    );
    expect(verify).not.toHaveBeenCalled();
    verifyLegacyPanelBase(latest, saved, 'utf-8', true, verify);
    expect(verify).toHaveBeenCalledWith(saved, latest.yaml);
    expect(() =>
      verifySavedDocument(
        { expected: latest.yaml, previous: saved },
        { yaml: saved, tag: undefined },
        verify
      )
    ).toThrow(ConfigChanged);
  });
});
