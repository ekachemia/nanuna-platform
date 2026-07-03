import { describe, expect, it } from 'vitest';
import type { ReceiptModel } from '../../src/modules/notifications/dto/receipt.dto.js';
import { renderSettlementReceipt } from '../../src/modules/notifications/receipt.renderer.js';

// ---------------------------------------------------------------------------
// us_receipt_email [layer=be] — pure renderer unit tests (no DB).
//
// Coverage:
//   AC-2: itemized, grouped/labelled by type; VAT-inclusive total; all amounts ₾.
//   AC-3: voided items are not in the model (excluded upstream) ⇒ not rendered;
//         empty type groups omitted.
//   F-1: every line amount + the total is formatGel(tetri) (₾ = tetri/100), NOT the
//        raw stored integer.
//   §M+1: VAT-inclusive, VAT not line-itemed → "prices include VAT" footnote.
// ---------------------------------------------------------------------------

function model(over: Partial<ReceiptModel> = {}): ReceiptModel {
  return {
    visitId: 'v1',
    motherId: 'm1',
    toEmail: 'mother@example.com',
    currency: 'GEL',
    lineItems: over.lineItems ?? [
      { type: 'service', description: 'Massage', amountTetri: 8000 },
      { type: 'childcare', description: 'Childcare 90 min', amountTetri: 4500 },
      { type: 'cafe', description: 'Latte', amountTetri: 950 },
      { type: 'retail', description: 'Toy', amountTetri: 2000 },
    ],
    totalTetri: over.totalTetri ?? 15450,
    ...over,
  };
}

describe('ac2_itemized receipt grouped by type, VAT-inclusive total in ₾ (AC-2)', () => {
  it('ac2_lists each type section with a bilingual label', () => {
    const r = renderSettlementReceipt(model());
    for (const label of ['Services', 'Childcare', 'Café', 'Retail']) {
      expect(r.html).toContain(label);
      expect(r.text).toContain(label);
    }
  });

  it('ac2_shows the VAT-inclusive total formatted in ₾ and a VAT footnote', () => {
    const r = renderSettlementReceipt(model({ totalTetri: 15450 }));
    expect(r.html).toContain('₾154.50'); // 15450 tetri → ₾154.50 (F-1)
    expect(r.text).toContain('₾154.50');
    expect(r.subject).toContain('₾154.50');
    expect(r.html).toContain('Prices include VAT'); // §M+1: VAT not line-itemed
    expect(r.text).toContain('Prices include VAT');
  });
});

describe('f1_every line + total formatted ₾ = tetri/100, never the raw integer (F-1)', () => {
  it('f1_line amounts render as formatGel, not the stored tetri integer', () => {
    const r = renderSettlementReceipt(
      model({
        lineItems: [{ type: 'service', description: 'Massage', amountTetri: 8000 }],
        totalTetri: 8000,
      }),
    );
    expect(r.html).toContain('₾80.00'); // 8000 tetri → ₾80.00
    expect(r.text).toContain('₾80.00');
    // The bug this guards: rendering the integer verbatim as ₾8000.00.
    expect(r.html).not.toContain('₾8000.00');
    expect(r.text).not.toContain('₾8000.00');
  });

  it('f1_a ₾123.45 line renders exactly two decimals', () => {
    const r = renderSettlementReceipt(
      model({
        lineItems: [{ type: 'cafe', description: 'Cake', amountTetri: 12345 }],
        totalTetri: 12345,
      }),
    );
    expect(r.text).toContain('₾123.45');
    expect(r.text).not.toContain('₾12345');
  });
});

describe('ac3_voided-excluded model omits empty groups; only present types render (AC-3)', () => {
  it('ac3_a visit with only service + cafe renders no childcare/retail sections', () => {
    const r = renderSettlementReceipt(
      model({
        lineItems: [
          { type: 'service', description: 'Massage', amountTetri: 8000 },
          { type: 'cafe', description: 'Latte', amountTetri: 950 },
        ],
        totalTetri: 8950,
      }),
    );
    expect(r.text).toContain('Services');
    expect(r.text).toContain('Café');
    expect(r.text).not.toContain('Childcare');
    expect(r.text).not.toContain('Retail');
    // Total reflects only the present (non-voided) items.
    expect(r.text).toContain('₾89.50');
  });

  it('ac3_a voided item (absent from the model) does not appear and does not affect the shown total', () => {
    // The service filters voided_at IS NULL upstream; the renderer never sees voided
    // rows. This asserts a voided description is simply absent from the output.
    const r = renderSettlementReceipt(
      model({
        lineItems: [{ type: 'service', description: 'Kept item', amountTetri: 5000 }],
        totalTetri: 5000,
      }),
    );
    expect(r.text).toContain('Kept item');
    expect(r.text).not.toContain('Voided item');
    expect(r.text).toContain('₾50.00');
  });
});
