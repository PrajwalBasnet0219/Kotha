/* Clear Kotha account data in MongoDB. Destructive; NOT wired into dev/build.
 *
 *   Run explicitly with confirmation:
 *     CLEAR_ACCOUNTS=yes npm run clear-accounts -w server
 *
 *   Removes: users, pending sign-up codes (signuprequests).
 *   Leaves other collections untouched. Does NOT print any secret (MONGO_URI,
 *   passwords, JWT). Does NOT hardcode any admin email/password.
 */
import { connectDb, disconnectDb } from '../db';
import { User } from '../models/User';
import { SignupRequest } from '../models/SignupRequest';

async function main(): Promise<void> {
  if (process.env.CLEAR_ACCOUNTS !== 'yes') {
    console.error('Refusing to clear. Set CLEAR_ACCOUNTS=yes to confirm.');
    process.exit(1);
  }
  await connectDb();
  const users = await User.deleteMany({});
  const pending = await SignupRequest.deleteMany({});
  console.log(`cleared users=${users.deletedCount ?? 0} pendingSignups=${pending.deletedCount ?? 0}`);
  await disconnectDb();
}

main().catch((err) => {
  console.error('clear-accounts failed:', (err as Error).message);
  process.exit(1);
});
