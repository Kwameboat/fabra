import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./msw/server";

// Every external HTTP call in tests must be mocked with MSW. Unhandled requests fail the test.
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
