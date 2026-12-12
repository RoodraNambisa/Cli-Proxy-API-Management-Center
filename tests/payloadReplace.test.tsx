import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { parse } from 'yaml';
import { afterEach, expect, test, vi } from 'vitest';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import {
  CONFIG_SEARCH_DEFINITIONS,
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
} from '@/components/config/configCatalog';
import { useConfigStore } from '@/stores/useConfigStore';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { normalizeConfigResponse } from '@/services/api/transformers';
import {
  readReplacementRules,
  serializeReplacementRules,
  invalidReplacement,
} from '@/utils/payloadReplace';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import zhCN from '@/i18n/locales/zh-CN.json';
import zhTW from '@/i18n/locales/zh-TW.json';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
const previous = useConfigStore.getState();
afterEach(() => {
  act(() => useConfigStore.setState(previous, true));
  localStorage.clear();
});

const fixture = String.raw`# header
payload:
  future: kept
  override:
    - models: [{ name: "x", protocol: claude, from-protocol: openai }]
      params: { model: y }
  replace:
    - models: [{ name: "*", protocol: codex, from-protocol: responses, extension: 5 }]
      target: { role: user, positions: [1, 3] }
      extra: retained
      replacements:
        - pattern: 'person-(\d+)'
          replacement: 'account-$1'
        - "old": ""
        - pattern: "literal"
  filter:
    - models: [{name: "x", from-protocol: responses}]
      params: [remove]
`;
test('replacement rule roundtrip keeps ordered steps, captures, unknown settings and adjacent selectors', () => {
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(fixture);
  });
  const [rule] = result.current.visualValues.payloadReplaceRules;
  expect(rule.models[0].fromProtocol).toBe('responses');
  expect(rule.steps.map((s) => s.regex)).toEqual([true, false, false]);
  expect(serializeReplacementRules([rule])).toEqual(parse(fixture).payload.replace);
  act(() =>
    result.current.setVisualValues({
      payloadReplaceRules: [
        { ...rule, role: 'paths', paths: 'tools.#(type=="function")#.description\nmetadata.label' },
      ],
    })
  );
  const page = CONFIG_PAGE_DEFINITIONS.find((p) => p.id === 'advanced-payload')!;
  expect(configPageHasDirtyFields(page, result.current.visualDirtyFields)).toBe(true);
  const yaml = result.current.applyVisualChangesToYaml(fixture);
  const saved = parse(yaml);
  expect(saved.payload.replace[0].target).toEqual({
    paths: ['tools.#(type=="function")#.description', 'metadata.label'],
  });
  expect(saved.payload.replace[0].extra).toBe('retained');
  expect(saved.payload.replace[0].models[0].extension).toBe(5);
  expect(saved.payload.replace[0].replacements).toEqual(
    parse(fixture).payload.replace[0].replacements
  );
  expect(yaml).toContain('# header');
  act(() => {
    result.current.loadVisualValuesFromYaml(yaml);
  });
  act(() => result.current.setVisualValues({ debug: true, payloadReplaceRules: [] }));
  const removed = parse(result.current.applyVisualChangesToYaml(yaml)).payload;
  expect(removed.replace).toBeUndefined();
  expect(removed.override[0].models[0]['from-protocol']).toBe('openai');
  expect(removed.filter[0].models[0]['from-protocol']).toBe('responses');
  expect(removed.future).toBe('kept');
});

test('role and path validation do not interpret Go regular expressions as JavaScript', () => {
  const [rule] = readReplacementRules([
    {
      models: [{ name: '*' }],
      target: { role: 'system', all: true },
      replacements: [{ pattern: '(?i)word', replacement: '' }],
    },
  ]);
  expect(invalidReplacement(rule)).toBe(false);
  for (const positions of ['', '0', '1.2', '1,-2', 'abc'])
    expect(invalidReplacement({ ...rule, all: false, positions })).toBe(true);
  expect(invalidReplacement({ ...rule, role: 'paths', paths: '\n ' })).toBe(true);
  expect(() =>
    readReplacementRules([{ models: [], target: { paths: ['a'], all: true }, replacements: [] }])
  ).toThrow();
  expect(() =>
    readReplacementRules([
      { models: [], target: { role: 'user', all: true }, replacements: [{ x: 1 }] },
    ])
  ).toThrow();
  for (const language of [en, ru, zhCN, zhTW]) {
    expect(language.payload_replace.step_hint).toContain('$1');
    expect(language.payload_replace.source_protocol.length).toBeGreaterThan(0);
  }
});

function Editor() {
  const {
    visualValues,
    baselineValues,
    setVisualValues,
    visualHasPayloadValidationErrors,
    applyVisualChangesToYaml,
  } = useVisualConfig();
  return (
    <MemoryRouter initialEntries={['/config?section=config-payload-replace']}>
      <VisualConfigEditor
        values={visualValues}
        baselineValues={baselineValues}
        onChange={setVisualValues}
        hasPayloadValidationErrors={visualHasPayloadValidationErrors}
      />
      <output data-testid="yaml">
        {visualHasPayloadValidationErrors ? 'invalid' : applyVisualChangesToYaml('port: 8317\n')}
      </output>
    </MemoryRouter>
  );
}

test('old servers hide the editor, new servers can build and reorder a scoped rule', () => {
  useConfigStore.setState({ config: normalizeConfigResponse({}) });
  render(<Editor />);
  expect(screen.queryByText('payload_replace.add_rule')).toBeNull();
  act(() =>
    useConfigStore.setState({
      config: normalizeConfigResponse({ 'payload-replace-supported': true }),
    })
  );
  const editor = within(document.getElementById('config-payload-replace')!);
  fireEvent.click(editor.getByText('payload_replace.add_rule'));
  const yaml = () => screen.getByTestId('yaml').textContent!;
  expect(yaml()).toBe('invalid');
  fireEvent.change(editor.getByLabelText('payload_replace.find'), { target: { value: 'first' } });
  fireEvent.click(editor.getByLabelText('payload_replace.source_protocol'));
  fireEvent.click(screen.getByRole('option', { name: /provider_claude/ }));
  fireEvent.click(editor.getByLabelText('payload_replace.target'));
  fireEvent.click(screen.getByRole('option', { name: 'payload_replace.paths' }));
  fireEvent.change(editor.getByLabelText('payload_replace.paths'), {
    target: { value: 'metadata.name' },
  });
  fireEvent.click(editor.getByText('payload_replace.add_step'));
  fireEvent.click(editor.getAllByLabelText('payload_replace.mode')[1]);
  fireEvent.click(screen.getByRole('option', { name: 'payload_replace.regex' }));
  fireEvent.change(editor.getAllByLabelText('payload_replace.find')[1], {
    target: { value: '([^ ]+)' },
  });
  fireEvent.change(editor.getAllByLabelText('payload_replace.replace')[1], {
    target: { value: '$1!' },
  });
  fireEvent.click(editor.getAllByLabelText('common.move_up')[1]);
  expect(parse(yaml()).payload.replace).toEqual([
    {
      models: [{ name: '*', 'from-protocol': 'claude' }],
      target: { paths: ['metadata.name'] },
      replacements: [{ pattern: '([^ ]+)', replacement: '$1!' }, { first: '' }],
    },
  ]);
  expect(
    CONFIG_SEARCH_DEFINITIONS.find((d) => d.id === 'config-payload-replace')?.yamlKeys
  ).toContain('payload.replace');
});

test('Gemini Interactions keeps user and system role selectors on the upstream request', () => {
  useConfigStore.setState({
    config: normalizeConfigResponse({ 'payload-replace-supported': true }),
  });
  render(<Editor />);
  const editor = within(document.getElementById('config-payload-replace')!);
  fireEvent.click(editor.getByText('payload_replace.add_rule'));
  fireEvent.change(editor.getByLabelText('payload_replace.find'), { target: { value: 'before' } });
  fireEvent.click(editor.getByLabelText('payload_replace.target_protocol'));
  fireEvent.click(screen.getByRole('option', { name: /Gemini Interactions/ }));
  const saved = () => parse(screen.getByTestId('yaml').textContent!).payload.replace;
  expect(saved()[0].models).toEqual([{ name: '*', protocol: 'interactions' }]);
  expect(saved()[0].target).toEqual({ role: 'user', positions: [1] });
  expect(editor.getByText('payload_replace.interactions_hint')).toBeTruthy();
  fireEvent.click(editor.getByLabelText('payload_replace.target'));
  expect(screen.queryByRole('option', { name: 'payload_replace.developer' })).toBeNull();
  fireEvent.click(screen.getByRole('option', { name: 'payload_replace.system' }));
  expect(saved()[0].target).toEqual({ role: 'system', positions: [1] });
  expect(serializeReplacementRules(readReplacementRules(saved()))).toEqual(saved());
  fireEvent.click(editor.getByLabelText('payload_replace.target_protocol'));
  fireEvent.click(screen.getByRole('option', { name: /provider_codex/ }));
  expect(editor.queryByText('payload_replace.interactions_hint')).toBeNull();
  fireEvent.click(editor.getByLabelText('payload_replace.target'));
  expect(screen.getByRole('option', { name: 'payload_replace.developer' })).toBeTruthy();
  for (const language of [en, ru, zhCN, zhTW]) {
    expect(language.payload_replace.interactions_hint).toContain('user_input');
    expect(language.payload_replace.interactions_hint).toContain('system_instruction');
  }
});
