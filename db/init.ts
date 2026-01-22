import { readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { initializeDatabase } from '../src/lib/database.js';
import { getLogger } from '../src/lib/logger.js';

const logger = getLogger('DBInit');
const __filename = fileURLToPath(import.meta.url);
const __dirname = join(__filename, '..');

async function runMigrations(): Promise<void> {
  const db = initializeDatabase();

  try {
    await db.connect();
    logger.info('Database connected, running migrations...');

    // Read and execute migration files
    const migrationsDir = join(__dirname, 'migrations');
    const migrationFiles = [
      '001_create_notifications_table.sql',
      // Add more migrations here as needed
    ];

    for (const file of migrationFiles) {
      const filePath = join(migrationsDir, file);
      const sql = readFileSync(filePath, 'utf-8');

      logger.info(`Running migration: ${file}`);
      await db.query(sql);
      logger.info(`Migration completed: ${file}`);
    }

    logger.info('All migrations completed successfully');
  } catch (error) {
    logger.error({ error }, 'Migration failed');
    throw error;
  } finally {
    await db.disconnect();
  }
}

// Run migrations if executed directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => {
      logger.info('Database initialization complete');
      process.exit(0);
    })
    .catch((error) => {
      logger.error({ error }, 'Database initialization failed');
      process.exit(1);
    });
}

export { runMigrations };
