import type { Principal } from '../identity/auth/index.js';
import type { ListStatus } from './dto/service.dto.js';

/**
 * Least-privilege list scoping for the booking-form source (us_service_catalog
 * AC-4, us_book_appointment DEP-1).
 *
 * The service catalog / provider / room GET lists are readable by an authenticated
 * mother (the booking form reads them) as well as reception_admin/admin. A mother
 * must only ever see the ACTIVE, bookable set — she can never widen her read to
 * `inactive` / `all` via the `?status=` query. Operators keep full access
 * (active | inactive | all) for catalog management.
 */
export function effectiveListStatus(
  requested: ListStatus,
  principal: Principal,
): ListStatus {
  return principal.role === 'mother' ? 'active' : requested;
}
