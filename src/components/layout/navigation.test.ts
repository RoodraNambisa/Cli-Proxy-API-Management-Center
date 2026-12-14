import { describe, expect, it } from 'vitest';
import { navigationItems, shouldShowLogsNavigation } from './navigation';

describe('shouldShowLogsNavigation', () => {
  it('shows the entry for either file logs or live logs', () => {
    expect(shouldShowLogsNavigation({ loggingToFile: true })).toBe(true);
    expect(shouldShowLogsNavigation({ remoteManagement: { liveLogs: { enabled: true } } })).toBe(
      true
    );
  });

  it('keeps logs accessible with no sources, only request files or a pending config', () => {
    for (const config of [undefined, null, { loggingToFile: false }, { requestLog: true }]) {
      expect(shouldShowLogsNavigation(config)).toBe(true);
      expect(
        navigationItems(config, (key) => key).find((item) => item.path === '/logs')
      ).toMatchObject({ group: 'observe', shortcuts: [{ path: '/logs?tab=files' }] });
    }
  });

  it('hides logs and shortcuts for the restricted role even with all sources enabled', () => {
    const config = {
      runtimeRole: 'sentinel-solver' as const,
      loggingToFile: true,
      requestLog: true,
    };
    expect(shouldShowLogsNavigation(config)).toBe(false);
    expect(navigationItems(config, (key) => key).map((item) => item.path)).toEqual([
      '/sentinel-solver',
    ]);
  });
});
