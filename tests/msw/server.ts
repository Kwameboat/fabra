import { setupServer } from "msw/node";

/** Shared MSW server. Add default handlers per integration as they are built. */
export const server = setupServer();
