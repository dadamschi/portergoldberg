import { defineConfig } from '@playwright/test'

// Unit tests for pure logic in lib/ (no browser, no dev server, no dataset): npm run test:unit
export default defineConfig({
  testDir: './tests/unit',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
})
