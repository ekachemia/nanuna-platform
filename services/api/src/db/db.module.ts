import { Global, Module } from '@nestjs/common';
import { DB, createDbClient } from './client.js';

/**
 * Global Drizzle provider. Inject the database anywhere with:
 *   constructor(@Inject(DB) private readonly db: Database) {}
 */
@Global()
@Module({
  providers: [
    {
      provide: DB,
      useFactory: () => createDbClient(),
    },
  ],
  exports: [DB],
})
export class DbModule {}
