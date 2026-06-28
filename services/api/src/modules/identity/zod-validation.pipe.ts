import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodSchema } from 'zod';

/**
 * Validates + transforms a request body against a Zod schema.
 * On failure throws 400 (field errors only — never echoes secrets like the
 * password value back). Used for the signup/resend contracts.
 */
export class ZodValidationPipe<T> implements PipeTransform {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      // Surface field paths + messages only; the offending values are not echoed.
      const fields = result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      throw new BadRequestException({ status: 'invalid_request', fields });
    }
    return result.data;
  }
}
