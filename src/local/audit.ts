import { ui } from './i18n.js';
import { createHash } from 'node:crypto';

// Keep only the kind of tool and a one-way digest of long textual results in memory.
// This is an analysis of transcript contents, not a reconstruction of billed tokens.
function group(name: unknown) {
  if (typeof name !== 'string') return ui('Unknown');
  if (name.startsWith('mcp__')) return 'MCP';
  if (['Agent', 'Task'].includes(name)) return 'Agent';
  if (['Bash', 'Read', 'Glob', 'Grep', 'Edit', 'Write', 'WebSearch', 'WebFetch'].includes(name))
    return name;
  return ui('Other');
}
const counters = () => ({
  calls: 0,
  failed: 0,
  characters: 0,
  largest: 0,
  over8000: 0,
  repeated: 0,
  repeatedCharacters: 0,
  nonText: 0,
});
type Counters = ReturnType<typeof counters>;
type Block = {
  type?: string;
  name?: string;
  tool_use_id?: string;
  id?: string;
  is_error?: boolean;
  content?: unknown;
  text?: unknown;
};
function blocks(x: unknown): Block[] {
  return Array.isArray(x) ? x.filter((b) => b && typeof b === 'object') : [];
}
export class OutputAudit {
  private results = new Set<string>();
  private byTool = new Map<string, Counters>();
  private kinds = new Map<string, string>();
  private signatures = new Set<string>();
  private totals = counters();
  private contexts = 0;
  private active = false;
  begin() {
    this.kinds.clear();
    this.signatures.clear();
    this.active = false;
  }
  observe(row: { type?: string; message?: { content?: unknown } }) {
    for (const item of blocks(row.message?.content)) {
      if (row.type === 'assistant' && item.type === 'tool_use' && typeof item.id === 'string')
        this.kinds.set(item.id, group(item.name));
      if (row.type !== 'user' || item.type !== 'tool_result' || typeof item.tool_use_id !== 'string')
        continue;
      const id = item.tool_use_id;
      if (this.results.has(id)) continue;
      this.results.add(id);
      if (!this.active) this.contexts++;
      this.active = true;
      const name = this.kinds.get(id) ?? ui('Unknown');
      const parts = blocks(item.content);
      const text =
        typeof item.content === 'string'
          ? item.content
          : parts
              .filter((p) => p.type === 'text' && typeof p.text === 'string')
              .map((p) => p.text)
              .join('\n');
      const signature =
        text.length >= 1024 ? name + ':' + createHash('sha256').update(text).digest('hex') : '';
      const repeat = signature && this.signatures.has(signature);
      if (signature) this.signatures.add(signature);
      const stats = this.byTool.get(name) ?? counters();
      this.byTool.set(name, stats);
      for (const cell of [this.totals, stats]) {
        cell.calls++;
        cell.failed += item.is_error ? 1 : 0;
        cell.characters += text.length;
        cell.largest = Math.max(cell.largest, text.length);
        if (text.length > 8000) cell.over8000++;
        if (repeat) {
          cell.repeated++;
          cell.repeatedCharacters += text.length;
        }
        if (parts.some((p) => p.type !== 'text')) cell.nonText++;
      }
    }
  }
  report() {
    const tools = [...this.byTool]
      .map(([tool, stats]) => ({ tool, ...stats }))
      .sort((a, b) => b.characters - a.characters || a.tool.localeCompare(b.tool));
    const tips: string[] = [];
    const { over8000, repeated } = this.totals;
    if (repeated)
      tips.push(
        ui('Long outputs repeated in the same context. Reuse excerpts until their sources change.'),
      );
    if (over8000) {
      const tipsByTool: Record<string, string> = {
        Bash: ui(
          'Filter logs at the source. Run ticket checks through project commands and open detailed logs only on failure.',
        ),
        Read: ui(
          'Read only the relevant ranges with offset and limit. For tickets, use --scope src/file.js:80-120.',
        ),
        Grep: ui('Restrict searches to relevant paths and extensions, then read the matching excerpts.'),
        Glob: ui('Try one directory and extension before listing the entire tree.'),
        Agent: ui('Ask scouts for findings, paths, line numbers and short excerpts to verify.'),
        MCP: ui('Reduce response fields and page sizes in MCP tool requests.'),
      };
      for (const large of tools.filter((t) => t.over8000 && tipsByTool[t.tool]).slice(0, 2))
        tips.push(tipsByTool[large.tool]!);
    }
    return { contexts: this.contexts, total: this.totals, tools, tips };
  }
}
