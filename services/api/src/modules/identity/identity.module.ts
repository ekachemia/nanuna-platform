import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';
import { SUPABASE_ADMIN, createSupabaseAdmin } from './supabase-admin.js';
import {
  AccessDeniedAuditService,
  AdminGuard,
  AuthzAuditFilter,
  JwtAuthGuard,
  JwtVerifier,
  RolesGuard,
  TenantScopeService,
} from './auth/index.js';

/**
 * identity — auth + accounts for mothers and staff; roles, email verification.
 * Foundational service (context/service_mapping.md §1).
 *
 * Owns the §3 authz spine (us_role_access_control): the JWT guards, role/admin
 * guards, the session-derived tenant-scope helper, and the denial audit filter.
 * These are EXPORTED so every other module enforces the same matrix (D-3/D-4).
 */
@Module({
  controllers: [IdentityController, StaffController],
  providers: [
    // us_mother_signup: signup/resend logic + the server-side Supabase admin client.
    IdentityService,
    // us_staff_accounts: admin staff provisioning + role change (last-admin guard).
    StaffService,
    { provide: SUPABASE_ADMIN, useFactory: createSupabaseAdmin },
    JwtVerifier,
    JwtAuthGuard,
    RolesGuard,
    AdminGuard,
    TenantScopeService,
    AccessDeniedAuditService,
    // Global authz-denial audit + uniform error shape (AC-6).
    { provide: APP_FILTER, useClass: AuthzAuditFilter },
  ],
  exports: [
    JwtVerifier,
    JwtAuthGuard,
    RolesGuard,
    AdminGuard,
    TenantScopeService,
    AccessDeniedAuditService,
  ],
})
export class IdentityModule {}
