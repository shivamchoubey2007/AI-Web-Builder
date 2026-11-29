import { defineConfig } from 'vitest/config';
import dotenv from 'dotenv';
import path from 'path';

// Always force isolated test env so production .env is never used during tests
dotenv.config({ path: path.resolve(import.meta.dirname, '.env.test'), override: true });
process.env.NODE_ENV = 'test';

export default defineConfig({
    test: {
        environment: 'node',
        setupFiles: ['./tests/setup.ts'],
        include: ['tests/**/*.test.ts'],
        fileParallelism: false,
        testTimeout: 15000,
    },
});
