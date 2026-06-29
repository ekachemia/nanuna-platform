import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ProfilesService } from './profiles.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import {
  type ArchiveChildResponse,
  type ChildResponse,
  CreateChildOnBehalfRequest,
  UpdateChildRequest,
} from './dto/child.dto.js';

/**
 * profiles HTTP surface — reception (operator) desk variant
 * (us_reception_manage_child).
 *
 * A reception_admin/admin manages a child ON A SPECIFIC MOTHER'S BEHALF (§3
 * operator privilege, D-3). JwtAuthGuard resolves the Principal; RolesGuard +
 * @Roles('reception_admin','admin') is the AUTHORIZATION BOUNDARY for the
 * cross-mother path — a `mother` (managing another mother's child) or a `nanuna`
 * is rejected with 403 and NO read/write (AC-4, EDGE-5). Field rules, validation,
 * redaction, and soft-delete are identical to self-service (AC-3); only authz and
 * AUDIT_LOG attribution differ: the audit actor is the authenticated OPERATOR
 * (auth.uid()), never the mother and never a client-supplied id (D-1, EDGE-4,
 * §M+2). The audit actor is taken from the session — there is NO actorId field in
 * any request body.
 */
@Controller('v1/profiles/reception/children')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('reception_admin', 'admin')
export class ReceptionController {
  constructor(private readonly profiles: ProfilesService) {}

  /**
   * AC-1 + EDGE-1/EDGE-2. Create a child on the CONFIRMED target mother's behalf.
   * The body carries an explicit `motherId` (the confirmed target) — validated
   * server-side to be a real role='mother' account (EDGE-2 → 409 mother_not_found)
   * — and the created mother_id is that target, never the operator's (AC-1). 201
   * Created. The child.created audit actor is the operator (D-1, §M+2).
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  createChild(
    @Body(new ZodValidationPipe(CreateChildOnBehalfRequest)) body: CreateChildOnBehalfRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<ChildResponse> {
    return this.profiles.createChildOnBehalf(body, operator);
  }

  /**
   * AC-2 + EDGE-3/EDGE-4. Partial edit of a child on a mother's behalf. The
   * child's owning mother_id is read server-side; the operator does not re-supply
   * ownership. The merged result is re-validated under the create rules; an
   * invalid merge → 400 with no write. Sensitive-field edits are audited with
   * redacted before/after, actor = the operator (§M+2). 200 OK; a missing child
   * → 404 with no disclosure.
   */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  updateChild(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateChildRequest)) body: UpdateChildRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<ChildResponse> {
    return this.profiles.updateChildAsOperator(id, body, operator);
  }

  /**
   * AC-5. Archive (soft-delete) a child on a mother's behalf: sets archived_at,
   * retains the row; blocked while the child has an open in_care CUSTODY_RECORD
   * (child_in_care); idempotent re-archive (already_archived). The child.archived
   * audit actor is the operator (§M+2). 200 OK with the outcome; 404 if missing.
   */
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  archiveChild(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() operator: Principal,
  ): Promise<ArchiveChildResponse> {
    return this.profiles.archiveChildAsOperator(id, operator);
  }
}
