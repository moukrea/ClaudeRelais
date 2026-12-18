import { borrowTool, getLoan, listLoans, renewLoan, returnLoan } from '../domain/loans.mjs';
import { addMember, getMember, listMembers } from '../domain/members.mjs';
import { addPayment } from '../domain/payments.mjs';
import { listReservations, placeReservation } from '../domain/reservations.mjs';
import { memberStatement } from '../domain/statement.mjs';
import { addTool, getTool, listTools } from '../domain/tools.mjs';

// The API, route by route. A handler receives the context of one request:
//
//   state   the library as loaded from the data file for this request, with
//           its holds brought up to date
//   config  the numbers from config/rules.json
//   today   the date of the request ("YYYY-MM-DD")
//   params  the ":name" parts of the path
//   query   the query string (URLSearchParams)
//   body    the parsed JSON body, if any
//
// and returns { status, body }. A handler that changed the state says so by
// calling changed(ctx): the file is written back only then, and only when the
// handler did not throw.

function ok(body) {
  return { status: 200, body };
}

function created(body) {
  return { status: 201, body };
}

function changed(ctx) {
  ctx.changed = true;
}

function queryValue(ctx, name) {
  const value = ctx.query.get(name);
  return value === null ? undefined : value;
}

export function registerRoutes(router) {
  router.get('/health', (ctx) => ok({ status: 'ok', today: ctx.today }));

  router.post('/members', (ctx) => {
    const member = addMember(ctx.state, ctx.config, ctx.today, ctx.body);
    changed(ctx);
    return created(member);
  });
  router.get('/members', (ctx) => ok(listMembers(ctx.state, ctx.config, ctx.today)));
  router.get('/members/:id', (ctx) => ok(getMember(ctx.state, ctx.config, ctx.today, ctx.params.id)));
  router.get('/members/:id/statement', (ctx) =>
    ok(memberStatement(ctx.state, ctx.config, ctx.today, ctx.params.id)),
  );
  router.post('/members/:id/payments', (ctx) => {
    const payment = addPayment(ctx.state, ctx.today, ctx.params.id, ctx.body);
    changed(ctx);
    return created(payment);
  });

  router.post('/tools', (ctx) => {
    const tool = addTool(ctx.state, ctx.config, ctx.body);
    changed(ctx);
    return created(tool);
  });
  router.get('/tools', (ctx) => {
    const filters = { category: queryValue(ctx, 'category'), available: queryValue(ctx, 'available') };
    return ok(listTools(ctx.state, ctx.config, filters));
  });
  router.get('/tools/:id', (ctx) => ok(getTool(ctx.state, ctx.params.id)));
  router.post('/tools/:id/reservations', (ctx) => {
    const reservation = placeReservation(ctx.state, ctx.config, ctx.today, ctx.params.id, ctx.body);
    changed(ctx);
    return created(reservation);
  });
  router.get('/tools/:id/reservations', (ctx) => ok(listReservations(ctx.state, ctx.params.id)));

  router.post('/loans', (ctx) => {
    const loan = borrowTool(ctx.state, ctx.config, ctx.today, ctx.body);
    changed(ctx);
    return created(loan);
  });
  router.get('/loans', (ctx) => {
    const filters = {
      memberId: queryValue(ctx, 'memberId'),
      open: queryValue(ctx, 'open'),
      overdue: queryValue(ctx, 'overdue'),
    };
    return ok(listLoans(ctx.state, ctx.config, ctx.today, filters));
  });
  router.get('/loans/:id', (ctx) => ok(getLoan(ctx.state, ctx.config, ctx.today, ctx.params.id)));
  router.post('/loans/:id/return', (ctx) => {
    const loan = returnLoan(ctx.state, ctx.config, ctx.today, ctx.params.id);
    changed(ctx);
    return ok(loan);
  });
  router.post('/loans/:id/renew', (ctx) => {
    const loan = renewLoan(ctx.state, ctx.config, ctx.today, ctx.params.id);
    changed(ctx);
    return ok(loan);
  });
}
