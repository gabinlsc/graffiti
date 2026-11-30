import { roleSchema } from '@opengraffiti/shared';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../db/prisma.js';

/**
 * Attribue un rôle à un compte existant, typiquement pour créer le premier administrateur :
 *   node dist/set-role.js <pseudo> ADMIN
 */
async function main(): Promise<void> {
  const [pseudo, roleArg] = process.argv.slice(2);
  const role = roleSchema.safeParse(roleArg);
  if (pseudo === undefined || !role.success) {
    throw new Error('Usage : set-role <pseudo> <USER|MODERATOR|ADMIN>');
  }
  const db = createDatabase(loadEnv());
  try {
    const { count } = await db.user.updateMany({
      where: { pseudoLower: pseudo.toLowerCase() },
      data: { role: role.data },
    });
    if (count === 0) throw new Error(`Aucun compte avec le pseudo « ${pseudo} ».`);
    await db.auditLog.create({
      data: {
        actorId: null,
        action: 'user.role.set',
        target: `user:${pseudo.toLowerCase()}`,
        payload: { role: role.data, via: 'cli' },
      },
    });
    process.stdout.write(`Rôle ${role.data} attribué à ${pseudo}.\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
