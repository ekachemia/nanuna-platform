import { describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { LineItemsService } from '../../src/modules/billing/line-items.service.js';
import type { Database } from '../../src/db/client.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// GET /v1/billing/visits/:id/line-items — tenant scoping (§3).
//
// The read was scoped ONLY by the visit id in the URL, while the controller
// admits 'mother'. Any signed-in mother holding another visit's id could read
// that entire tab: every service, childcare and cafe charge with amounts.
//
// The code claimed RLS covered it ("mother_id = auth.uid()", migration 0014).
// It does not on this path: the API connects with the service-role DATABASE_URL
// and never sets a per-request JWT, so RLS is bypassed for every query this
// service makes. RLS guards a browser talking to Supabase DIRECTLY — a different
// door. Ownership therefore has to be checked here.
//
// Structural test with a stubbed database — no live Postgres. line-items-rls
// .test.ts separately proves the RLS backstop on the direct-to-Supabase path.
// ---------------------------------------------------------------------------

const MOTHER_A: Principal = {
  userId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  role: 'mother',
  motherId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
};
const MOTHER_B_VISIT_OWNER = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const RECEPTION: Principal = {
  userId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
  role: 'reception_admin',
  motherId: null,
};

/**
 * Minimal Drizzle stand-in. `visitOwner` is what the visit lookup returns (null
 * for "no such visit"); `items` is what the line-item read returns. Records
 * whether the line-item read was reached at all.
 */
function stubDb(visitOwner: string | null, items: unknown[] = []) {
  const state = { lineItemsRead: false };
  const db = {
    select(projection?: unknown) {
      const isVisitLookup = projection !== undefined;
      return {
        from() {
          return {
            where() {
              if (isVisitLookup) {
                return Promise.resolve(visitOwner ? [{ motherId: visitOwner }] : []);
              }
              return {
                orderBy() {
                  state.lineItemsRead = true;
                  return Promise.resolve(items);
                },
              };
            },
          };
        },
      };
    },
  } as unknown as Database;
  return { db, state };
}

describe('a mother reading a tab', () => {
  it('is refused another mother\'s visit — and never reads the rows', async () => {
    const { db, state } = stubDb(MOTHER_B_VISIT_OWNER, [{ id: 'leaked' }]);
    const svc = new LineItemsService(db);

    await expect(svc.listForVisit('visit-belonging-to-B', MOTHER_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    // The denial happens BEFORE the tab is read, so nothing leaks even in a log.
    expect(state.lineItemsRead).toBe(false);
  });

  it('is refused with not-found, so the response never confirms the visit exists', async () => {
    const { db } = stubDb(MOTHER_B_VISIT_OWNER);
    const svc = new LineItemsService(db);
    // 404 rather than 403 — a 403 would be an existence oracle for other tabs.
    await expect(svc.listForVisit('someone-elses-visit', MOTHER_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('gets the same not-found for a visit that does not exist at all', async () => {
    const { db } = stubDb(null);
    const svc = new LineItemsService(db);
    await expect(svc.listForVisit('no-such-visit', MOTHER_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('CAN read her own visit', async () => {
    const { db, state } = stubDb(MOTHER_A.motherId, []);
    const svc = new LineItemsService(db);
    await expect(svc.listForVisit('her-own-visit', MOTHER_A)).resolves.toEqual([]);
    expect(state.lineItemsRead).toBe(true);
  });
});

describe('an operator reading a tab', () => {
  it('reads across mothers without an ownership check — that is their job', async () => {
    const { db, state } = stubDb(MOTHER_B_VISIT_OWNER, []);
    const svc = new LineItemsService(db);
    await expect(svc.listForVisit('any-visit', RECEPTION)).resolves.toEqual([]);
    expect(state.lineItemsRead).toBe(true);
  });
});
