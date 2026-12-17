import { healthStrandKey, LEGACY_PARTY_ID_KEY, PHONE_NODE_NAMES } from '../../src/services/cadreNames';

// Installed phones' cadre data is filed under these names: a change orphans it.
describe('cadre storage names', () => {
  it('keeps the phone node names', () => {
    expect(PHONE_NODE_NAMES).toEqual({
      storagePrefix: 'health-',
      nodeLocalDb: 'health-node-local',
      nodeLocalKvPrefix: 'health:node-local:',
    });
  });

  it('keeps the health strand record key, dot-free as the kit requires of app records', () => {
    const key = healthStrandKey('2e7bf000-3954-462b-a033-0a01cbb7a78a');
    expect(key).toBe('health-strand-2e7bf000-3954-462b-a033-0a01cbb7a78a');
    expect(key).not.toContain('.');
  });

  it('keeps the pre-phone-node party id key', () => {
    expect(LEGACY_PARTY_ID_KEY).toBe('@sereus/partyId');
  });
});
