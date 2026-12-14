import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    // Ermöglicht gleichmäßiges Playwright-Sharding (--shard=X/4) nach Einzeltests statt ganzen Dateien,
    // während workers: 1 pro Runner die Tests weiterhin streng sequenziell und stabil ausführt.
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: 1,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL: 'http://localhost:5173',
        trace: 'on-first-retry',
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                viewport: { width: 1440, height: 900 },
            },
        },
    ],
    webServer: {
        command: 'npm run dev',
        url: 'http://localhost:5173',
        reuseExistingServer: true,
    },
});
