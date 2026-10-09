import bcrypt from 'bcryptjs';

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);
/** Compared against when the email is unknown, so response timing does not reveal valid accounts. */
export const DUMMY_HASH = bcrypt.hashSync('scopesync-unknown-user', 10);
