import { formatLong } from '../dates.mjs';
import { isOverdue, loanView } from '../domain/loans.mjs';
import { count } from './format.mjs';

// The desk's morning report: how much is out, what is overdue, and what is
// due back in the next few days.

const DUE_SOON_DAYS = 3;

function shiftDate(date, days) {
  const instant = new Date(`${date}T00:00:00Z`);
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

export function buildReport(state, today) {
  const open = state.loans.filter((loan) => loan.returnedOn === null);
  const horizon = shiftDate(today, DUE_SOON_DAYS);
  return {
    today,
    members: state.members.length,
    tools: state.tools.length,
    onLoan: open.length,
    overdue: open.filter((loan) => isOverdue(loan, today)).length,
    dueSoon: open
      .filter((loan) => loan.dueOn >= today && loan.dueOn <= horizon)
      .map((loan) => loanView(state, loan)),
  };
}

export function renderReport(state, report) {
  const nameOf = (list, id) => list.find((entry) => entry.id === id)?.name ?? id;
  const lines = [
    `Toolshed report for ${formatLong(report.today)}`,
    `Members: ${report.members}`,
    `Tools: ${report.tools} (${report.onLoan} on loan)`,
    `Overdue: ${count(report.overdue, 'loan', 'loans')}`,
    `Due within ${DUE_SOON_DAYS} days: ${report.dueSoon.length === 0 ? 'nothing' : ''}`.trimEnd(),
  ];
  for (const loan of report.dueSoon) {
    const tool = nameOf(state.tools, loan.toolId);
    const member = nameOf(state.members, loan.memberId);
    lines.push(`  ${loan.id}  ${tool}, with ${member}, due ${loan.dueOn}`);
  }
  return lines.join('\n');
}
