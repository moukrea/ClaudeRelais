// The terms of a loan: the loan period, the late fee per day and the cap of
// its tool's category on the day it was borrowed. They travel with the loan,
// so a later change of config/rules.json only concerns new loans.

export function termsFor(config, category) {
  const { loanDays, lateFeeCents, feeCapCents } = config.categories[category];
  return { loanDays, lateFeeCents, feeCapCents };
}

// A loan that carries no terms (it comes from a version 1 file) gets the
// numbers the config has now for the category of its tool.
export function termsOf(state, config, loan) {
  if (loan.terms !== undefined) return loan.terms;
  const tool = state.tools.find((candidate) => candidate.id === loan.toolId);
  return termsFor(config, tool.category);
}
