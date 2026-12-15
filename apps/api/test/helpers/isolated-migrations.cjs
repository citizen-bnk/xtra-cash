const { readMigrationFiles } = require('drizzle-orm/migrator');

// PGlite's parameterised query API rejects multi-statement migrations. These
// fresh, isolated test databases can execute each migration segment directly.
async function migrateIsolated(pg, migrationsFolder) {
  for (const migration of readMigrationFiles({ migrationsFolder })) {
    for (const statement of migration.sql) {
      if (statement.trim()) await pg.exec(statement);
    }
  }
}

module.exports = { migrateIsolated };
