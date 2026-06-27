import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

interface FakeRequest {
  headers: Record<string, string | undefined>;
  principal?: unknown;
}

/**
 * Build a minimal NestJS ExecutionContext for guard unit tests. `metadata` maps
 * a metadata key (e.g. the @Roles key) to its value, mimicking a decorated handler.
 */
export function makeContext(
  req: FakeRequest,
  handler: (...args: unknown[]) => unknown = () => undefined,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: <T>() => req as unknown as T,
      getResponse: <T>() => ({}) as T,
      getNext: <T>() => (() => undefined) as unknown as T,
    }),
    getHandler: () => handler,
    getClass: () => class {},
    getType: () => 'http',
    getArgs: () => [],
    getArgByIndex: () => undefined,
    switchToRpc: () => ({}) as never,
    switchToWs: () => ({}) as never,
  } as unknown as ExecutionContext;
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export const reflector = new Reflector();
