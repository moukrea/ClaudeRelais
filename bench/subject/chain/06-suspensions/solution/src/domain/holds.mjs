import { addDays } from '../dates.mjs';

// The queue of a tool and the hold at its head.
//
// Reservations wait in the order they were placed. When the tool comes back,
// the first in the queue gets a hold: the tool is kept for them through
// `holdUntil`. A hold that runs out leaves the queue and the next one starts
// the day after, whether or not anybody used the service in between: that is
// what settleHolds works out, from the dates alone, every time the data file
// is opened.

export function queueOf(state, toolId) {
  return state.reservations.filter((reservation) => reservation.toolId === toolId);
}

// The reservation the tool is being held for, if any.
export function holdOn(state, toolId) {
  return queueOf(state, toolId).find((reservation) => reservation.holdUntil !== null);
}

export function removeReservation(state, reservation) {
  state.reservations.splice(state.reservations.indexOf(reservation), 1);
}

// Gives the first in the queue a hold that starts on `day`. Returns that
// reservation, or undefined when nobody is waiting.
export function startHold(state, config, toolId, day) {
  const next = queueOf(state, toolId)[0];
  if (next === undefined) return undefined;
  next.holdUntil = addDays(day, config.holdDays);
  return next;
}

// Brings every queue up to date with `today`. Returns true when something changed.
export function settleHolds(state, config, today) {
  let changed = false;
  for (const toolId of new Set(state.reservations.map((reservation) => reservation.toolId))) {
    let hold = holdOn(state, toolId);
    while (hold !== undefined && hold.holdUntil < today) {
      const ranOutOn = hold.holdUntil;
      removeReservation(state, hold);
      hold = startHold(state, config, toolId, addDays(ranOutOn, 1));
      changed = true;
    }
  }
  return changed;
}

// Takes a member out of every queue, as of `day`. A tool that was being held
// for them passes to the next in its queue that same day, for a full hold.
export function dropReservationsOf(state, config, memberId, day) {
  const theirs = state.reservations.filter((reservation) => reservation.memberId === memberId);
  for (const reservation of theirs) {
    const wasHeld = reservation.holdUntil !== null;
    removeReservation(state, reservation);
    if (wasHeld) startHold(state, config, reservation.toolId, day);
  }
  return theirs.length > 0;
}
