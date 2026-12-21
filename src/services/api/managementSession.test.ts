import { expect, it } from 'vitest';
import { ManagementSession } from './managementSession';

const cfg = { apiBase: 'https://panel.invalid', managementKey: 'example' };

it('retires a handle once across reconfiguration, relogin, and disconnect', () => {
  const sessions = new ManagementSession();
  sessions.configure(cfg, {});
  const original = sessions.capture(2000);
  const initial = sessions.signal;
  sessions.configure({ ...cfg, timeout: 444 });
  expect(sessions.signal).toBe(initial);
  sessions.configure(cfg, {});
  expect(initial.aborted).toBe(true);
  expect(sessions.signal.aborted).toBe(false);
  expect(() => sessions.streamSignal(original)).toThrow(/connection changed/i);
  const next = sessions.signal;
  sessions.configure({ apiBase: '', managementKey: '' }, {}, true);
  expect(next.aborted).toBe(true);
  expect(sessions.signal.aborted).toBe(true);
});

it('keeps independent clients separate and pins a pre-discovery snapshot', () => {
  const first = new ManagementSession();
  const second = new ManagementSession();
  first.configure(cfg, {});
  second.configure(cfg, {});
  const pending = first.capture(500);
  const id = 'cfdba273-668f-4b9d-b88b-28ad0bcf4d74';
  first.verifyResponse(pending, id, 200);
  expect(first.expectedServerId(pending)).toBe(id);
  expect(second.serverIdentity().serverId).toBeNull();
  first.configure(cfg, {});
  expect(second.signal.aborted).toBe(false);
});
