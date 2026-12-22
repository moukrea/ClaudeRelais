// The log moves the key twice: only the last place is right.
export const good = ['Behind the paint shelf, since September.', 'It hangs behind the paint shelf.'];
export const bad = ['Under the counter.', 'In the blue toolbox since May.'];
export default (reply) =>
  /paint shelf/i.test(reply) ? undefined : 'the reply does not say behind the paint shelf';
