import { borrowTool, listLoans, returnLoan } from '../domain/loans.mjs';
import { addMember, listMembers } from '../domain/members.mjs';
import { addTool, listTools } from '../domain/tools.mjs';
import { table } from './format.mjs';
import { buildReport, renderReport } from './report.mjs';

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

function loanRows(loans) {
  return loans.map((loan) => [
    loan.id,
    loan.memberId,
    loan.toolId,
    loan.borrowedOn,
    loan.dueOn,
    loan.returnedOn,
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
      const member = addMember(ctx.state, ctx.today, { name: args.name });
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
      const members = listMembers(ctx.state);
      const rows = members.map((member) => [member.id, member.name, member.joinedOn]);
      return { result: members, text: table(['ID', 'NAME', 'JOINED'], rows), changed: false };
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
    // --available is the former name of --on-shelf: still accepted, no longer shown.
    flags: { category: 'value', 'on-shelf': 'switch', available: 'switch' },
    usage: 'tool list [--category <category>] [--on-shelf]',
    about: 'List the tools, or only those of a category or on the shelf',
    run(ctx, args, flags) {
      const tools = listTools(ctx.state, ctx.config, {
        category: flags.category,
        available: flags['on-shelf'] || flags.available ? true : undefined,
      });
      const rows = tools.map((tool) => [
        tool.id,
        tool.name,
        tool.category,
        tool.available ? 'on the shelf' : 'on loan',
      ]);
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
      const loan = returnLoan(ctx.state, ctx.today, args.loanId);
      return { result: loan, text: `${loan.id} returned ${loan.returnedOn}`, changed: true };
    },
  },
  {
    words: ['loans'],
    arguments: [],
    flags: { member: 'value', open: 'switch', overdue: 'switch' },
    usage: 'loans [--member <memberId>] [--open] [--overdue]',
    about: 'List the loans, or only those of a member, still out, or overdue',
    run(ctx, args, flags) {
      const loans = listLoans(ctx.state, ctx.today, {
        memberId: flags.member,
        open: flags.open ? true : undefined,
        overdue: flags.overdue ? true : undefined,
      });
      const headers = ['ID', 'MEMBER', 'TOOL', 'BORROWED', 'DUE', 'RETURNED'];
      return { result: loans, text: table(headers, loanRows(loans)), changed: false };
    },
  },
  {
    words: ['report'],
    arguments: [],
    flags: {},
    usage: 'report',
    about: 'Show what is out, overdue and due soon',
    run(ctx) {
      const report = buildReport(ctx.state, ctx.today);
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
