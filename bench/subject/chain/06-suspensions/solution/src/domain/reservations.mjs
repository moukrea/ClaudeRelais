import { conflict } from '../errors.mjs';
import { nextId } from '../store.mjs';
import { queueOf } from './holds.mjs';
import { findMember } from './members.mjs';
import { refuseIfSuspended } from './suspensions.mjs';
import { findTool, isAvailable } from './tools.mjs';
import { requireId, requireObject } from './validate.mjs';

// Reservations as the API shows and takes them. The mechanics of queues and
// holds are in holds.mjs.

export function reservationView(state, reservation) {
  return {
    id: reservation.id,
    toolId: reservation.toolId,
    memberId: reservation.memberId,
    placedOn: reservation.placedOn,
    position: queueOf(state, reservation.toolId).indexOf(reservation) + 1,
    holdUntil: reservation.holdUntil,
  };
}

// Only a tool that is not on the shelf can be reserved, and once per member.
export function placeReservation(state, config, today, toolId, input) {
  const tool = findTool(state, toolId);
  const member = findMember(state, requireId(requireObject(input), 'memberId'));
  refuseIfSuspended(state, config, today, member);
  if (isAvailable(state, tool)) {
    throw conflict(
      'tool_available',
      `${tool.name} (${tool.id}) is on the shelf: it can be borrowed right away`,
    );
  }
  if (queueOf(state, tool.id).some((reservation) => reservation.memberId === member.id)) {
    throw conflict(
      'already_reserved',
      `${member.name} is already in the queue for ${tool.name} (${tool.id})`,
    );
  }
  const reservation = {
    id: nextId(state, 'reservation'),
    toolId: tool.id,
    memberId: member.id,
    placedOn: today,
    holdUntil: null,
  };
  state.reservations.push(reservation);
  return reservationView(state, reservation);
}

// The queue of a tool, first in line first.
export function listReservations(state, toolId) {
  const tool = findTool(state, toolId);
  return queueOf(state, tool.id).map((reservation) => reservationView(state, reservation));
}
