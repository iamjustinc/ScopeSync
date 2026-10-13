/**
 * Password given to seeded fictional demo accounts. One definition, so the seed, the
 * in-place credential sync and the login-page hint always agree. Deliberately simple:
 * these accounts exist only in demo databases and hold fictional data.
 */
export const demoPassword = () => process.env.SEED_PASSWORD || 'password';
