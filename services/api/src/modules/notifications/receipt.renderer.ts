import {
  formatGel,
  LINE_ITEM_TYPE_ORDER,
  type LineItemType,
  type ReceiptModel,
} from './dto/receipt.dto.js';

/**
 * Pure settlement-receipt renderer (us_receipt_email, AC-2/AC-3, F-1).
 *
 * Turns the authoritative settled ReceiptModel into a bilingual (Georgian primary +
 * English) email: type-grouped sections (empty groups omitted, AC-3), every amount
 * and the emphasized total FORMATTED via formatGel (`₾ = tetri / 100`, two decimals —
 * NEVER the raw stored integer, BLOCKING FIX F-1). VAT is inclusive and NOT
 * line-itemed — a "prices include VAT" footnote instead (§M+1). No secrets: the
 * body carries only the mother's own charge data.
 *
 * The renderer is intentionally dependency-free (no react-email in the workspace) and
 * fully unit-testable; it neither reads the DB nor recomputes money.
 */

export interface RenderedReceipt {
  subject: string;
  html: string;
  text: string;
}

/** Bilingual label for each line-item type section (Georgian primary + English). */
const TYPE_LABELS: Record<LineItemType, string> = {
  service: 'სერვისები / Services',
  childcare: 'ბავშვის მოვლა / Childcare',
  cafe: 'კაფე / Café',
  retail: 'მაღაზია / Retail',
};

const VAT_FOOTNOTE = 'ფასები დღგ-ის ჩათვლით. / Prices include VAT.';

/** Group the (already non-voided) items by type, preserving deterministic order. */
function groupByType(model: ReceiptModel): Array<{ type: LineItemType; items: ReceiptModel['lineItems'] }> {
  return LINE_ITEM_TYPE_ORDER.map((type) => ({
    type,
    items: model.lineItems.filter((li) => li.type === type),
  })).filter((group) => group.items.length > 0); // omit empty groups (AC-3)
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderSettlementReceipt(model: ReceiptModel): RenderedReceipt {
  const groups = groupByType(model);
  const total = formatGel(model.totalTetri); // F-1: authoritative value, formatted ₾

  const subject = `თქვენი ქვითარი / Your Nanuna receipt — ${total}`;

  // ----- plain text (multipart companion) -----
  const textLines: string[] = ['ქვითარი / Receipt', ''];
  for (const group of groups) {
    textLines.push(TYPE_LABELS[group.type]);
    for (const item of group.items) {
      // F-1: every line amount formatted, never the raw tetri integer.
      textLines.push(`  ${item.description}  ${formatGel(item.amountTetri)}`);
    }
    textLines.push('');
  }
  textLines.push(`სულ / Total: ${total}`); // emphasized total, formatted ₾
  textLines.push('');
  textLines.push(VAT_FOOTNOTE);
  const text = textLines.join('\n');

  // ----- html -----
  const sections = groups
    .map((group) => {
      const rows = group.items
        .map(
          (item) =>
            `<tr><td>${escapeHtml(item.description)}</td>` +
            `<td style="text-align:right">${formatGel(item.amountTetri)}</td></tr>`,
        )
        .join('');
      return (
        `<h3>${escapeHtml(TYPE_LABELS[group.type])}</h3>` +
        `<table role="presentation" width="100%">${rows}</table>`
      );
    })
    .join('');

  const html =
    `<div>` +
    `<h2>ქვითარი / Receipt</h2>` +
    sections +
    `<p style="font-weight:bold">სულ / Total: ${total}</p>` +
    `<p style="font-size:12px;color:#666">${escapeHtml(VAT_FOOTNOTE)}</p>` +
    `</div>`;

  return { subject, html, text };
}
