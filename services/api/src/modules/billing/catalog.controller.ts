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
  Query,
  UseGuards,
} from '@nestjs/common';
import { CatalogService } from './catalog.service.js';
import { ZodValidationPipe } from '../identity/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  JwtAuthGuard,
  type Principal,
  Roles,
  RolesGuard,
} from '../identity/auth/index.js';
import {
  type CatalogItemDto,
  CreateCatalogItemRequest,
  type ListCatalogItemsResponse,
  ListCatalogItemsQuery,
  UpdateCatalogItemRequest,
} from './dto/catalog-item.dto.js';

/**
 * billing — café/retail catalog HTTP surface (us_cafe_retail_catalog).
 *
 * ALL routes are reception_admin/admin only: JwtAuthGuard resolves the Principal,
 * RolesGuard + @Roles('reception_admin','admin') is the AUTHORIZATION BOUNDARY
 * (§3, AC-4) — a mother / nanuna is rejected with 403 and NO write (threat
 * model: price tampering). RLS on public.catalog_items (migration 0012) is the
 * data-layer backstop. The audit actor is the authenticated operator
 * (principal.userId, from the session), never a client-supplied id (§M+2).
 *
 * There is NO DELETE route: removal is DEACTIVATION via PATCH { active: false }
 * (D-2, EDGE-1); the same PATCH with { active: true } reactivates (EDGE-2). Price
 * edits are non-retroactive (D-3). price_gel is tetri (§M+1).
 */
@Controller('v1/billing/catalog-items')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('reception_admin', 'admin')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  /** AC-1 + EDGE-4. Create a catalog item (active = true). 201 Created. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(CreateCatalogItemRequest)) body: CreateCatalogItemRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<CatalogItemDto> {
    return this.catalog.create(body, operator);
  }

  /** AC-4 list. ?active=true (picker source) | false | omitted (all). 200 OK. */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(
    @Query(new ZodValidationPipe(ListCatalogItemsQuery)) query: ListCatalogItemsQuery,
  ): Promise<ListCatalogItemsResponse> {
    return this.catalog.list(query.active);
  }

  /**
   * AC-2 (edit) + AC-3 (deactivate via { active: false }) + EDGE-2 (reactivate
   * via { active: true }). Partial PATCH; no re-pricing of posted line items
   * (D-3). 200 OK.
   */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateCatalogItemRequest)) body: UpdateCatalogItemRequest,
    @CurrentPrincipal() operator: Principal,
  ): Promise<CatalogItemDto> {
    return this.catalog.update(id, body, operator);
  }
}
