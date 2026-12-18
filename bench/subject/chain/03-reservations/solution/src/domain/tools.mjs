import { categoryNames } from '../config.mjs';
import { invalidInput, notFound } from '../errors.mjs';
import { nextId } from '../store.mjs';
import { holdOn } from './holds.mjs';
import { optionalFlag, requireObject, requireOneOf, requireText } from './validate.mjs';

// The tools on the shelves. A tool is one physical object: it is on the shelf,
// out with exactly one member, or back and held for the first in its queue.

export function isOnLoan(state, toolId) {
  return state.loans.some((loan) => loan.toolId === toolId && loan.returnedOn === null);
}

// On the shelf: anybody can borrow it.
export function isAvailable(state, tool) {
  return !isOnLoan(state, tool.id) && holdOn(state, tool.id) === undefined;
}

export function toolView(state, tool) {
  const hold = holdOn(state, tool.id);
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    available: isAvailable(state, tool),
    heldFor: hold === undefined ? null : hold.memberId,
    holdUntil: hold === undefined ? null : hold.holdUntil,
  };
}

export function findTool(state, id) {
  const tool = state.tools.find((candidate) => candidate.id === id);
  if (tool === undefined) throw notFound('Tool', id);
  return tool;
}

export function addTool(state, config, input) {
  const body = requireObject(input);
  const name = requireText(body, 'name');
  const category = requireOneOf(body, 'category', categoryNames(config));
  const tool = { id: nextId(state, 'tool'), name, category };
  state.tools.push(tool);
  return toolView(state, tool);
}

export function getTool(state, id) {
  return toolView(state, findTool(state, id));
}

// filters: { category?: string, available?: boolean | "true" | "false" }
export function listTools(state, config, filters = {}) {
  const available = optionalFlag(filters.available, 'available');
  const category = filters.category ?? undefined;
  if (category !== undefined && !categoryNames(config).includes(category)) {
    throw invalidInput(`"category" must be one of: ${categoryNames(config).join(', ')}`);
  }
  return state.tools
    .filter((tool) => category === undefined || tool.category === category)
    .map((tool) => toolView(state, tool))
    .filter((view) => available === undefined || view.available === available);
}
