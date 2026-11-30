const test = require('node:test');
const assert = require('node:assert/strict');
const Settings = require('../js/logic/settings');

test('Settings.load returns defaults without localStorage', () => {
  const cfg = Settings.load();
  assert.deepStrictEqual(cfg, Settings.DEFAULTS);
});

test('Settings.parseSettings clamps out-of-range values and preserves valid booleans/quality', () => {
  const parsed = Settings.parseSettings({
    sensitivity: 99,
    fov: 30,
    musicVolume: -1,
    sfxVolume: 4,
    voiceEnabled: false,
    quality: 'low',
  });
  assert.strictEqual(parsed.sensitivity, 2.5);
  assert.strictEqual(parsed.fov, 60);
  assert.strictEqual(parsed.musicVolume, 0);
  assert.strictEqual(parsed.sfxVolume, 1);
  assert.strictEqual(parsed.voiceEnabled, false);
  assert.strictEqual(parsed.quality, 'low');
});

test('Settings.parseSettings handles corrupted JSON gracefully', () => {
  const parsed = Settings.parseSettings('{not-json');
  assert.deepStrictEqual(parsed, Settings.DEFAULTS);
});
