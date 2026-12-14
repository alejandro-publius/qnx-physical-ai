import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, editCaller } from '../twins/bench/i2c/policy.mjs';

test('a failed close needs the documented status and nonzero process exit', () => {
  const check = (cleanup, exit, close = 'failed') => verdict({ cleanup, exit, close });
  assert.equal(check(0, 0), 'library');
  assert.equal(check(0, 1), 'library');
  assert.equal(check(-4, 0), 'caller');
  assert.equal(check(-4, 1), 'reported');
  assert.equal(check(0, 0, 'clean'), 'clean');
  assert.equal(check(0, 1, 'clean'), 'regression');
  assert.equal(check(-4, 0, 'clean'), 'regression');
  assert.throws(() => check(-4, null));
});

test('only a reviewed bare call before success changes, once', () => {
  const simple = '    smbus_cleanup(BUS);\n    return 0;';
  const checked = '    if (smbus_cleanup(BUS)) return 1;\n    return 0;';
  assert.equal(editCaller(simple), checked);
  assert.equal(editCaller(checked), checked);
  for (const expr of ['return smbus_cleanup(b);', '    smbus_cleanup(b);\n    return status;',
    '    smbus_cleanup(b);\n    log_status();\n    return 0;']) assert.equal(editCaller(expr), expr);
});
