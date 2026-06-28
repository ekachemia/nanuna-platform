import {
  Body,
  Controller,
  Get,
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
  CreateChildRequest,
  type ListChildrenResponse,
  UpdateChildRequest,
} from './dto/child.dto.js';

/**
 * profiles HTTP surface — child profiles (us_create_child_profile).
 *
 * Mother self-service (spec OOS-2: reception-on-behalf is us_reception_manage_child):
 * JwtAuthGuard resolves the Principal, RolesGuard + @Roles('mother') restricts the
 * routes to mothers. The owning mother_id is taken from the session in the service
 * (auth.uid()), NEVER from the request body (§3, AC-1/AC-3).
 */
@Controller('v1/profiles/children')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('mother')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  /**
   * AC-1/AC-2/AC-4/AC-5. Create a child profile. Required name + date_of_birth;
   * optional allergies/medical_notes/special_needs/preferences/photo path. Zod
   * validates (incl. DOB plausibility + 2000-char caps) before any write; failure
   * → 400 with field errors and no row. 201 Created on success.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  createChild(
    @Body(new ZodValidationPipe(CreateChildRequest)) body: CreateChildRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ChildResponse> {
    return this.profiles.createChild(body, principal);
  }

  /** AC-1/AC-3. The mother's own active children (session-scoped). 200 OK. */
  @Get()
  @HttpCode(HttpStatus.OK)
  listChildren(@CurrentPrincipal() principal: Principal): Promise<ListChildrenResponse> {
    return this.profiles.listChildren(principal);
  }

  /**
   * us_edit_child_profile AC-1/AC-2 + EDGE-1/EDGE-3/EDGE-4. Partial edit of an
   * owned, active child. The merged result is re-validated under the create rules;
   * an invalid merge → 400 with field errors and no write. Sensitive-field edits
   * are audited with redacted before/after (§M+2). 200 OK. A non-owned/missing id
   * → 404 with no disclosure (the row is scoped to the session mother_id).
   */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  updateChild(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateChildRequest)) body: UpdateChildRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ChildResponse> {
    return this.profiles.updateChild(id, body, principal);
  }

  /**
   * us_edit_child_profile AC-3/AC-4/AC-5 + EDGE-1/EDGE-2. Archive (soft-delete) an
   * owned child: sets archived_at, retains the row so history resolves; blocked
   * while the child has an open in_care CUSTODY_RECORD (child_in_care); idempotent
   * re-archive (already_archived). 200 OK with the outcome. 404 if not owned.
   */
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  archiveChild(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ArchiveChildResponse> {
    return this.profiles.archiveChild(id, principal);
  }
}
