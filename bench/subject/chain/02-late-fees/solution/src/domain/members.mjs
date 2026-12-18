import { notFound } from '../errors.mjs';
import { nextId } from '../store.mjs';
import { owedCents } from './fees.mjs';
import { requireObject, requireText } from './validate.mjs';

// Members of the library. What the API and the command line show of a member
// is built here, in one place.

export function memberView(state, member) {
  return {
    id: member.id,
    name: member.name,
    joinedOn: member.joinedOn,
    owedCents: owedCents(state, member.id),
  };
}

export function findMember(state, id) {
  const member = state.members.find((candidate) => candidate.id === id);
  if (member === undefined) throw notFound('Member', id);
  return member;
}

export function addMember(state, today, input) {
  const body = requireObject(input);
  const member = {
    id: nextId(state, 'member'),
    name: requireText(body, 'name'),
    joinedOn: today,
  };
  state.members.push(member);
  return memberView(state, member);
}

export function getMember(state, id) {
  return memberView(state, findMember(state, id));
}

export function listMembers(state) {
  return state.members.map((member) => memberView(state, member));
}
