/** Password given to seeded fictional demo accounts. One definition, so the seed and the login-page hint always agree. */
export const demoPassword = () => process.env.SEED_PASSWORD || 'scopesync-demo';
