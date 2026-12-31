import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` needs no database, so an unset URL must not fail the build.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
