// Run npm run test:client-filters after installing Playwright Chromium.
import { after, before } from 'node:test';
import { chromium } from 'playwright';
import { registerClientFilterTests } from './client-filter-cases.mjs';

let browser;
before(async () => { browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}); });
after(async () => { await browser?.close(); });

registerClientFilterTests(() => browser);
