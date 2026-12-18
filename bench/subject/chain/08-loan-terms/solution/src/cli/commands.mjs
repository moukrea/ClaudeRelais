import { borrowTool, listLoans, renewLoan, returnLoan } from '../domain/loans.mjs';
import { addMember, listMembers } from '../domain/members.mjs';
import { addPayment } from '../domain/payments.mjs';
import { memberStatement } from '../domain/statement.mjs';
import { addTool, listTools } from '../domain/tools.mjs';
import { migrateFile } from '../migrate.mjs';
import { formatCents } from '../money.mjs';
import { table } from './format.mjs';
import { buildReport, renderReport } from './report.mjs';
import { renderStatement } from './statement.mjs';

// The commands of the command line. Each entry says how it is called and what
// it does:
//
//   words        the words that select the command ("tool list")
//   arguments    the names of its positional arguments, in order
//   flags        its own flags: name -> 'value' | 'switch'
//   usage, about the two halves of its line in the help
//   run(ctx, args, flags)
//                does the work on ctx.state and returns
//                { result, text, changed }: the JSON for --json, the text for
//                people, and whether the data file must be written back.
//   onFile({ dataFile, config })
//                instead of run, for a command that works on the data file
//                itself rather than on what it holds; returns { result, text }.

function loanRows(loans) {
  return loans.map((loan) => [
    loan.id,
    loan.memberId,
    loan.toolId,
    loan.borrowedOn,
    loan.dueOn,
    loan.returnedOn,
    formatCents(loan.feeCents),
  ]);
}

export const COMMANDS = [
  {
    words: ['member', 'add'],
    arguments: ['name'],
    flags: {},
    usage: 'member add <name>',
    about: 'Add a member',
    run(ctx, args) {
      const member = addMember(ctx.state, ctx.config, ctx.today, { name: args.name });
      return { result: member, text: `${member.id} ${member.name}`, changed: true };
    },
  },
  {
    words: ['member', 'list'],
    arguments: [],
    flags: {},
    usage: 'member list',
    about: 'List the members',
    run(ctx) {
      const members = listMembers(ctx.state, ctx.config, ctx.today);
      const standing = (member) => {
        if (!member.suspended) return 'fine';
        return member.suspendedUntil === null
          ? 'suspended'
          : `suspended through ${member.suspendedUntil}`;
      };
      const rows = members.map((member) => [
        member.id,
        member.name,
        member.joinedOn,
        formatCents(member.owedCents),
        standing(member),
      ]);
      const headers = ['ID', 'NAME', 'JOINED', 'OWES', 'STANDING'];
      return { result: members, text: table(headers, rows), changed: false };
    },
  },
  {
    words: ['tool', 'add'],
    arguments: ['name'],
    flags: { category: 'value' },
    usage: 'tool add <name> --category <category>',
    about: 'Add a tool',
    run(ctx, args, flags) {
      const tool = addTool(ctx.state, ctx.config, { name: args.name, category: flags.category });
      return { result: tool, text: `${tool.id} ${tool.name} (${tool.category})`, changed: true };
    },
  },
  {
    words: ['tool', 'list'],
    arguments: [],
    flags: { category: 'value', available: 'switch' },
    usage: 'tool list [--category <category>] [--available]',
    about: 'List the tools, or only those of a category or on the shelf',
    run(ctx, args, flags) {
      const tools = listTools(ctx.state, ctx.config, {
        category: flags.category,
        available: flags.available ? true : undefined,
      });
      const status = (tool) => {
        if (tool.available) return 'on the shelf';
        return tool.heldFor === null ? 'on loan' : `held for ${tool.heldFor} until ${tool.holdUntil}`;
      };
      const rows = tools.map((tool) => [tool.id, tool.name, tool.category, status(tool)]);
      return { result: tools, text: table(['ID', 'NAME', 'CATEGORY', 'STATUS'], rows), changed: false };
    },
  },
  {
    words: ['borrow'],
    arguments: ['memberId', 'toolId'],
    flags: {},
    usage: 'borrow <memberId> <toolId>',
    about: 'Lend a tool to a member',
    run(ctx, args) {
      const loan = borrowTool(ctx.state, ctx.config, ctx.today, args);
      return { result: loan, text: `${loan.id} due ${loan.dueOn}`, changed: true };
    },
  },
  {
    words: ['return'],
    arguments: ['loanId'],
    flags: {},
    usage: 'return <loanId>',
    about: 'Take a tool back',
    run(ctx, args) {
      const loan = returnLoan(ctx.state, ctx.config, ctx.today, args.loanId);
      const fee = loan.feeCents > 0 ? `, late fee ${formatCents(loan.feeCents)}` : '';
      return { result: loan, text: `${loan.id} returned ${loan.returnedOn}${fee}`, changed: true };
    },
  },
  {
    words: ['renew'],
    arguments: ['loanId'],
    flags: {},
    usage: 'renew <loanId>',
    about: 'Start a new loan period for a tool that is out',
    run(ctx, args) {
      const loan = renewLoan(ctx.state, ctx.config, ctx.today, args.loanId);
      return { result: loan, text: `${loan.id} renewed, due ${loan.dueOn}`, changed: true };
    },
  },
  {
    words: ['pay'],
    arguments: ['memberId', 'amountCents'],
    flags: {},
    usage: 'pay <memberId> <amountCents>',
    about: 'Record a payment of late fees, in cents',
    run(ctx, args) {
      // The amount arrives as text; anything but digits is left for the rules to refuse.
      const amountCents = /^\d+$/.test(args.amountCents) ? Number(args.amountCents) : args.amountCents;
      const payment = addPayment(ctx.state, ctx.today, args.memberId, { amountCents });
      const text = `${payment.id} ${payment.memberId} paid ${formatCents(payment.amountCents)}`;
      return { result: payment, text, changed: true };
    },
  },
  {
    words: ['statement'],
    arguments: ['memberId'],
    flags: {},
    usage: 'statement <memberId>',
    about: 'Show where a member stands: tools out, queues, fees, payments',
    run(ctx, args) {
      const statement = memberStatement(ctx.state, ctx.config, ctx.today, args.memberId);
      return { result: statement, text: renderStatement(statement), changed: false };
    },
  },
  {
    words: ['loans'],
    arguments: [],
    flags: { member: 'value', open: 'switch', overdue: 'switch' },
    usage: 'loans [--member <memberId>] [--open] [--overdue]',
    about: 'List the loans, or only those of a member, still out, or overdue',
    run(ctx, args, flags) {
      const loans = listLoans(ctx.state, ctx.config, ctx.today, {
        memberId: flags.member,
        open: flags.open ? true : undefined,
        overdue: flags.overdue ? true : undefined,
      });
      const headers = ['ID', 'MEMBER', 'TOOL', 'BORROWED', 'DUE', 'RETURNED', 'FEE'];
      return { result: loans, text: table(headers, loanRows(loans)), changed: false };
    },
  },
  {
    words: ['migrate'],
    arguments: [],
    flags: {},
    usage: 'migrate',
    about: 'Rewrite an older data file at the current version, keeping a backup',
    onFile({ dataFile, config }) {
      const outcome = migrateFile(dataFile, config);
      const text = outcome.migrated
        ? `migrated ${dataFile} to version ${outcome.to}`
        : `already at version ${outcome.to}`;
      return { result: outcome, text };
    },
  },
  {
    words: ['report'],
    arguments: [],
    flags: {},
    usage: 'report',
    about: 'Show what is out, overdue and due soon',
    run(ctx) {
      const report = buildReport(ctx.state, ctx.config, ctx.today);
      return { result: report, text: renderReport(ctx.state, report), changed: false };
    },
  },
];

// The command whose words open the argument list; the longest match wins.
export function findCommand(argv) {
  const candidates = COMMANDS.filter((command) =>
    command.words.every((word, index) => argv[index] === word),
  );
  candidates.sort((a, b) => b.words.length - a.words.length);
  return candidates[0];
}

export function helpText() {
  const width = Math.max(...COMMANDS.map((command) => command.usage.length));
  return [
    'usage: node src/cli.mjs <command> [arguments] --data <file> [--json]',
    '',
    'commands:',
    ...COMMANDS.map((command) => `  ${command.usage.padEnd(width)}  ${command.about}`),
    `  ${'help'.padEnd(width)}  Show this help`,
    '',
    '--data <file>  the data file to work on (required)',
    '--json         print the same JSON as the API instead of text',
  ].join('\n');
}
