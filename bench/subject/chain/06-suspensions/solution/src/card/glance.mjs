import { formatCents } from '../money.mjs';
import { escapeHtml } from './markdown.mjs';

// The box on top of the card: the numbers of config/rules.json, laid out for
// members. Everything here is generated from the config at build time, so the
// card cannot drift from what the service applies.
//
//   <table id="limits">   one row per category, by name
//   <ul id="general">     the numbers that hold for every category

function cells(values, tag) {
  return values.map((value) => `<${tag}>${escapeHtml(value)}</${tag}>`).join('');
}

function limitsTable(config) {
  const rows = Object.keys(config.categories)
    .sort()
    .map((name) => {
      const numbers = config.categories[name];
      const values = [
        name,
        numbers.loanDays,
        numbers.maxLoans,
        formatCents(numbers.lateFeeCents),
        formatCents(numbers.feeCapCents),
      ];
      return `<tr data-category="${escapeHtml(name)}">${cells(values, 'td')}</tr>`;
    });
  return [
    '<table id="limits">',
    '<thead>',
    `<tr>${cells(['Category', 'Loan days', 'At a time', 'Late fee per day', 'Fee cap'], 'th')}</tr>`,
    '</thead>',
    '<tbody>',
    ...rows,
    '</tbody>',
    '</table>',
  ].join('\n');
}

function generalList(config) {
  const item = (label, value) =>
    `<li><span>${escapeHtml(label)}</span> <strong>${escapeHtml(value)}</strong></li>`;
  const strong = (value) => `<strong>${escapeHtml(value)}</strong>`;
  const newMember = [
    '<li><span>New members, tools at a time</span>',
    strong(config.newMember.maxLoans),
    '<span>for their first</span>',
    strong(config.newMember.days),
    '<span>days</span></li>',
  ].join(' ');
  return [
    '<ul id="general">',
    item('Tools at a time, all categories together', config.maxLoans),
    newMember,
    item('Days of grace before a late fee', config.graceDays),
    item('Late fees are rounded down to a multiple of', formatCents(config.feeRoundingCents)),
    item('Days a returned tool is held for the next in its queue', config.holdDays),
    item('Renewals per loan', config.maxRenewals),
    item('Owing this much or more suspends you', formatCents(config.suspension.owedCents)),
    [
      '<li><span>Bringing a tool back more than</span>',
      strong(config.suspension.lateDays),
      '<span>days late suspends you for</span>',
      strong(config.suspension.days),
      '<span>days</span></li>',
    ].join(' '),
    '</ul>',
  ].join('\n');
}

export function renderGlance(config) {
  return [
    '<section class="glance" id="glance">',
    '<h2>At a glance</h2>',
    limitsTable(config),
    generalList(config),
    '</section>',
  ].join('\n');
}
