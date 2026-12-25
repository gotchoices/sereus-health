import { describe, expect, it } from 'vitest';
import { extractInnerDDL, healthSAppConfig, healthStrandId, healthStrandKey, HEALTH_SAPP_ID } from './sapp';

// Every machine of a record must declare these alike; a change strands the records already made.
describe('the health sApp', () => {
  it('keeps its id and the strand record key', () => {
    expect(HEALTH_SAPP_ID).toBe('org.sereus.health');
    const key = healthStrandKey('2e7bf000-3954-462b-a033-0a01cbb7a78a');
    expect(key).toBe('health-strand-2e7bf000-3954-462b-a033-0a01cbb7a78a');
    expect(key).not.toContain('.');
  });

  it('strips the outer schema wrapper and comment lines', () => {
    const ddl = extractInnerDDL('-- header\ndeclare schema main {\n  table t (id text primary key);\n}\n');
    expect(ddl).toBe('table t (id text primary key);');
    expect(healthSAppConfig('declare schema main { table t (x); }').schema).toBe('table t (x);');
  });
});

describe('the strand id record', () => {
  const store = () => {
    const m = new Map<string, string>();
    return { m, get: async (k: string) => m.get(k), set: async (k: string, v: string) => { m.set(k, v); }, flush: async () => {} };
  };

  it('mints once and returns the same id after', async () => {
    const r = store();
    let n = 0;
    const mint = () => `s${++n}`;
    expect(await healthStrandId(r, 'p1', mint)).toBe('s1');
    expect(await healthStrandId(r, 'p1', mint)).toBe('s1');
  });

  it('follows the strand moved from the party left', async () => {
    const r = store();
    r.m.set(healthStrandKey('old'), 'moved-strand');
    expect(await healthStrandId(r, 'new', () => 'fresh', 'old')).toBe('moved-strand');
    expect(r.m.get(healthStrandKey('new'))).toBe('moved-strand');
  });
});
