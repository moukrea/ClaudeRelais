import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { suite } from './fixtures/bridge.mjs';
const { serve, home } = suite('slots');
test(
  'Concurrent launches share three slots and reclaim a slot after abrupt termination',
  { timeout: 14000 },
  async () => {
    const worker = async (n) => {
      try {
        const run = await serve('slot', { id: 'R-000000000' + n }, home, {
          RELAIS_PROFILE: n % 2 ? 'local' : 'team',
        });
        return { ...run, result: run.value };
      } catch (error) {
        return { result: error.message };
      }
    };
    const first = await Promise.all([0, 1, 2, 3, 4, 5].map(worker));
    const active = first.filter((c) => c.result === 'ready');
    assert.equal(active.length, 3, first.map((c) => c.result).join(' / '));
    assert.equal(first.filter((c) => c.result.startsWith('Three')).length, 3);
    const dead = active.pop();
    dead.child.kill('SIGKILL');
    await dead.done;
    const another = await worker(6);
    assert.equal(another.result, 'ready');
    active.push(another);
    const stale = await worker(first.indexOf(dead));
    assert.match(stale.result, /recover/);
    await Promise.all(active.map((p) => p.close()));
    const again = await worker(6);
    assert.equal(again.result, 'ready');
    await again.close();
  },
);
