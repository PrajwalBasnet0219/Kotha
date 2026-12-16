import bcrypt from 'bcryptjs';

/** bcrypt rounds stuff */
const BCRYPT_ROUNDS = 12;

/** dummy hash stuff */
const DUMMY_HASH = '$2a$12$G4P/efV3rGhDhIii.xPr4eHKJf8Dhx30nbM68/1AFvncUqlVUneqa';

export const hashPassword = (password: string): Promise<string> => bcrypt.hash(password, BCRYPT_ROUNDS);

export const verifyPassword = (password: string, passwordHash: string): Promise<boolean> =>
  bcrypt.compare(password, passwordHash);

/** verify dummy password stuff */
export const verifyDummyPassword = async (password: string): Promise<false> => {
  await bcrypt.compare(password, DUMMY_HASH);
  return false;
};
