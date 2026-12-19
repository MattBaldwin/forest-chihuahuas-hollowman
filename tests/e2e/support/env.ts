/**
 * Where the end-to-end servers listen. Ports differ from the dev defaults (2567, 5173) so a
 * running dev setup is never mistaken for the test servers.
 */
export const SERVER_PORT = Number(process.env.E2E_SERVER_PORT ?? 2667);
export const CLIENT_PORT = Number(process.env.E2E_CLIENT_PORT ?? 5273);
export const SERVER_URL = `http://localhost:${SERVER_PORT}`;
export const CLIENT_URL = `http://localhost:${CLIENT_PORT}`;
