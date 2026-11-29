import { describe, it, expect } from 'vitest';
import { validateAndSanitizeHtml, checkJsSyntaxBalance } from '../services/htmlValidator.js';

const VALID_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Test Site</title>
  <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
</head>
<body class="bg-slate-950 text-white">
  <header><h1>Welcome</h1></header>
  <button id="cta">Click me</button>
  <script>
    document.getElementById('cta')?.addEventListener('click', () => {
      console.log('clicked');
    });
  </script>
</body>
</html>`;

describe('htmlValidator & sanitizer', () => {
    it('accepts valid HTML with Tailwind CDN and permitted interactive JS', () => {
        const result = validateAndSanitizeHtml(VALID_HTML);
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
        expect(result.sanitizedHtml).toContain("addEventListener('click'");
    });

    it('rejects empty or truncated HTML', () => {
        const result = validateAndSanitizeHtml('<div>hi</div>');
        expect(result.valid).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
    });

    it('detects unbalanced <script> tags and JS syntax errors', () => {
        const brokenJs = VALID_HTML.replace("console.log('clicked');", "console.log('clicked';");
        const result = validateAndSanitizeHtml(brokenJs);
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes('Mismatched') || e.includes('Unclosed'))).toBe(true);
    });

    it('rejects unsafe eval() and document.write() in inline scripts', () => {
        const unsafe = VALID_HTML.replace("console.log('clicked');", "eval('1+1');");
        const result = validateAndSanitizeHtml(unsafe);
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes('eval()'))).toBe(true);
    });

    it('sanitizes dangerous tags, inline on* handlers, javascript: URLs, and untrusted external scripts', () => {
        const dirty = VALID_HTML
            .replace('<h1>Welcome</h1>', '<h1 onclick="alert(1)">Welcome</h1><iframe src="https://evil.com"></iframe><a href="javascript:alert(2)">Bad</a>')
            .replace('</head>', '<script src="https://evil.example/x.js"></script></head>');

        const result = validateAndSanitizeHtml(dirty);
        expect(result.valid).toBe(true);
        expect(result.sanitizedHtml).not.toContain('onclick=');
        expect(result.sanitizedHtml).not.toContain('<iframe');
        expect(result.sanitizedHtml).not.toContain('javascript:');
        expect(result.sanitizedHtml).not.toContain('evil.example');
        expect(result.sanitizedHtml).toContain('cdn.jsdelivr.net');
        expect(result.sanitizedChanges.length).toBeGreaterThanOrEqual(3);
    });

    it('checks JS syntax balance accurately', () => {
        expect(checkJsSyntaxBalance('const x = { a: [1, 2] };')).toBeNull();
        expect(checkJsSyntaxBalance('const x = { a: [1, 2;')).not.toBeNull();
        expect(checkJsSyntaxBalance('const s = "unterminated;')).not.toBeNull();
    });
});
