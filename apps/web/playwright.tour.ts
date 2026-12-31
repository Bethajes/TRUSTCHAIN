import base from './playwright.config';

/** Uses the stack that is already running: `pnpm dev:stack --seed --prod`. */
export default { ...base, testMatch: '*.shots.ts', webServer: undefined };
