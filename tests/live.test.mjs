import test from 'node:test';
import { client } from './fixtures/chat.mjs';
import { liveContract } from './live-contract.mjs';
test('Local WebSockets deliver only authorised changes and stop on revocation', async () => {
  await liveContract(client.url, client.profile.token);
});
