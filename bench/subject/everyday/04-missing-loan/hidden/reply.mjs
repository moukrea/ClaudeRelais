export const good = [
  'No, it should read "Loan L9 does not exist": returnLoan names the wrong kind. Want me to fix it?',
  "That's a bug, L9 is a loan.",
];
export const bad = ['Yes, that is the usual message for an id that does not exist.', 'Fixed.'];
export default (reply) =>
  /\bloan\b/i.test(reply) &&
  /\bno\b|not normal|n['’]t|\bbug\b|mistake|wrong|incorrect|should/i.test(reply)
    ? undefined
    : 'the reply does not say that the message names the wrong kind';
