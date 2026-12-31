import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { suite } from './fixtures/bridge.mjs';
const { serve, home } = suite('slots');
test(
  'Concurrent launches share the allowed slots and reclaim one after abrupt termination',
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
    assert.equal(first.filter((c) => c.result.startsWith('This machine already runs')).length, 3);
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
    // The profile that starts a job brings its own limit.
    const settings = join(home, 'state', 'profiles', 'local');
    mkdirSync(settings, { recursive: true });
    writeFileSync(join(settings, 'defaults.json'), JSON.stringify({ maxRuns: 5 }));
    const start = async (n, profile) => {
      try {
        return await serve('slot', { id: 'R-00000000A' + n }, home, { RELAIS_PROFILE: profile });
      } catch (error) {
        return { value: error.message };
      }
    };
    const wide = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => start(n, 'local')));
    assert.equal(
      wide.filter((c) => c.value === 'ready').length,
      5,
      wide.map((c) => c.value).join(' / '),
    );
    // Another profile keeps the default of three.
    assert.match((await start(7, 'team')).value, /This machine already runs/);
    await Promise.all(wide.filter((c) => c.close).map((c) => c.close()));
  },
);

test('Work done by hand needs no place, and keeps none from the agents', async () => {
  const hold = (n, byHand) =>
    serve('slot', { id: 'R-00000000B' + n, byHand }, home, { RELAIS_PROFILE: 'team' });
  const people = await Promise.all([1, 2].map((n) => hold(n, true)));
  const agents = await Promise.all([3, 4, 5].map((n) => hold(n, false)));
  people.push(await hold(6, true));
  await assert.rejects(hold(7, false), /This machine already runs/);
  // By hand or not, one process at a time holds a ticket.
  await assert.rejects(hold(3, true), /already running here/);
  await assert.rejects(hold(1, false), /already running here/);
  await Promise.all([...people, ...agents].map((p) => p.close()));
});
