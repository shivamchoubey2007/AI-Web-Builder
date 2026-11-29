import { describe, it, expect } from 'vitest';
import { cn } from '@/lib/utils';

describe('Client Phase 0 Smoke Tests', () => {
    it('merges Tailwind class names via cn()', () => {
        expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
    });
});
