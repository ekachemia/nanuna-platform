import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { StaffService } from './staff.service.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';
import {
  AdminGuard,
  AdminOnly,
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
} from './auth/index.js';
import {
  ChangeRoleRequest,
  type ChangeRoleResult,
  CreateStaffRequest,
  type CreateStaffResult,
  type ListStaffResponse,
  SetStaffPasswordRequest,
  type SetStaffPasswordResult,
} from './dto/staff.dto.js';

/**
 * identity staff-management HTTP surface (us_staff_accounts).
 *
 * Create / change-role / list are ADMIN-ONLY (AC-3): JwtAuthGuard resolves the
 * principal, AdminGuard (@AdminOnly) requires role=admin — the §3 authz spine from
 * us_role_access_control. A non-admin attempt is refused (403) and audited there;
 * this controller does not re-implement the check (spec OOS-3, tech.md D-4).
 *
 * set-password is the INVITEE's flow (AC-2): it is NOT admin-gated — it is driven
 * by the single-use invite token_hash, not a session.
 */
@Controller('v1/identity/staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  /**
   * Provision a staff account (AC-1). Admin supplies email + operator role; the
   * role is set server-side, the invite emailed, and the account audited. The
   * admin never types a password (D-2). 201 Created.
   */
  @Post()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @AdminOnly()
  @HttpCode(HttpStatus.CREATED)
  createStaff(
    @Body(new ZodValidationPipe(CreateStaffRequest)) body: CreateStaffRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<CreateStaffResult> {
    return this.staff.createStaff(body, principal.userId);
  }

  /**
   * Invitee set-password (AC-2 / EDGE-3). Driven by the emailed invite token_hash;
   * sets the staff member's first password (min 8) and makes the account usable.
   * NOT admin-gated — the admin never sees this. 200 OK.
   */
  @Post('set-password')
  @HttpCode(HttpStatus.OK)
  setPassword(
    @Body(new ZodValidationPipe(SetStaffPasswordRequest)) body: SetStaffPasswordRequest,
  ): Promise<SetStaffPasswordResult> {
    return this.staff.setPassword(body);
  }

  /**
   * Change a staff member's role (AC-4 / EDGE-4). Admin-only. Moves between
   * operator roles; the last-admin guard (serialized on the admin set) prevents
   * dropping to zero admins. Before/after audited. 200 OK.
   */
  @Patch(':id/role')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @AdminOnly()
  @HttpCode(HttpStatus.OK)
  changeRole(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ChangeRoleRequest)) body: ChangeRoleRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ChangeRoleResult> {
    return this.staff.changeRole(id, body, principal.userId);
  }

  /** Admin Staff list (AC-3 — admin-only). 200 OK. */
  @Get()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @AdminOnly()
  @HttpCode(HttpStatus.OK)
  listStaff(): Promise<ListStaffResponse> {
    return this.staff.listStaff();
  }
}
