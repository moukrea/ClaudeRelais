import { addDays } from '../dates.mjs';
import { conflict } from '../errors.mjs';

// How many tools a member can have at a time: an overall limit, a lower one
// during the member's first days, and a limit per category.

// The first day on which the member is no longer "new": joined on 2 March
// with 30 days, that is 1 April.
export function newMemberUntil(config, member) {
  return addDays(member.joinedOn, config.newMember.days);
}

export function isNewMember(config, member, today) {
  return today < newMemberUntil(config, member);
}

export function overallLimit(config, member, today) {
  if (!isNewMember(config, member, today)) return config.maxLoans;
  return Math.min(config.maxLoans, config.newMember.maxLoans);
}

// Refuses when one more tool of this category would take the member over a
// limit. The overall limit is checked first: when both are reached, the answer
// is loan_limit_reached.
export function checkLimits(state, config, today, member, tool) {
  const open = state.loans.filter((loan) => loan.memberId === member.id && loan.returnedOn === null);
  const limit = overallLimit(config, member, today);
  if (open.length >= limit) {
    const why = isNewMember(config, member, today)
      ? `${member.name} is a new member and can have ${limit} tools at a time until ${newMemberUntil(config, member)}`
      : `${member.name} already has ${limit} tools out`;
    throw conflict('loan_limit_reached', why);
  }
  const categoryOf = (toolId) => state.tools.find((candidate) => candidate.id === toolId)?.category;
  const sameCategory = open.filter((loan) => categoryOf(loan.toolId) === tool.category).length;
  const categoryLimit = config.categories[tool.category].maxLoans;
  if (sameCategory >= categoryLimit) {
    throw conflict(
      'category_limit_reached',
      `${member.name} already has ${categoryLimit} ${tool.category} tools out`,
    );
  }
}
