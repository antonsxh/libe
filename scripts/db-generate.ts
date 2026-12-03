/** `bun run db:generate --name <short_name>`: drizzle-kit, then pin the new migration. */
import { $ } from 'bun';

await $`drizzle-kit generate ${process.argv.slice(2)}`;
await $`bun ${import.meta.dir}/migration-checksums.ts`;
