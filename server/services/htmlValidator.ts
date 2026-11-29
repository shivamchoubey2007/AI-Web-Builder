export interface ValidationResult {
    valid: boolean;
    errors: string[];
    warnings: string[];
    sanitizedChanges: string[];
    sanitizedHtml: string;
}

const ALLOWED_SCRIPT_HOSTS = new Set([
    'cdn.jsdelivr.net',
    'cdn.tailwindcss.com',
    'unpkg.com',
    'cdnjs.cloudflare.com',
]);

const UNSAFE_JS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
    { pattern: /\beval\s*\(/i, reason: 'Unsafe eval() call in generated script' },
    { pattern: /\bnew\s+Function\s*\(/i, reason: 'Unsafe new Function() constructor in generated script' },
    { pattern: /\bdocument\.write(?:ln)?\s*\(/i, reason: 'Unsafe document.write() call in generated script' },
];

/**
 * Deterministic static JS syntax balance checker.
 * Never executes generated JavaScript on the backend.
 */
export function checkJsSyntaxBalance(code: string): string | null {
    const stack: string[] = [];
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;
    let escaped = false;

    for (let i = 0; i < code.length; i++) {
        const ch = code[i];
        const next = code[i + 1];

        if (inLineComment) {
            if (ch === '\n') inLineComment = false;
            continue;
        }
        if (inBlockComment) {
            if (ch === '*' && next === '/') {
                inBlockComment = false;
                i++;
            }
            continue;
        }
        if (inSingle) {
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === "'") {
                inSingle = false;
            } else if (ch === '\n') {
                return 'Unterminated single-quoted string literal in <script>';
            }
            continue;
        }
        if (inDouble) {
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === '"') {
                inDouble = false;
            } else if (ch === '\n') {
                return 'Unterminated double-quoted string literal in <script>';
            }
            continue;
        }
        if (inTemplate) {
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === '`') {
                inTemplate = false;
            }
            continue;
        }

        if (ch === '/' && next === '/') {
            inLineComment = true;
            i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            inBlockComment = true;
            i++;
            continue;
        }
        if (ch === "'") {
            inSingle = true;
            continue;
        }
        if (ch === '"') {
            inDouble = true;
            continue;
        }
        if (ch === '`') {
            inTemplate = true;
            continue;
        }

        if (ch === '{' || ch === '(' || ch === '[') {
            stack.push(ch);
        } else if (ch === '}' || ch === ')' || ch === ']') {
            const expected = ch === '}' ? '{' : ch === ')' ? '(' : '[';
            const top = stack.pop();
            if (top !== expected) {
                return `Mismatched '${ch}' in <script>`;
            }
        }
    }

    if (inSingle || inDouble || inTemplate) {
        return 'Unterminated string or template literal in <script>';
    }
    if (inBlockComment) {
        return 'Unterminated block comment in <script>';
    }
    if (stack.length > 0) {
        return `Unclosed '${stack[stack.length - 1]}' in <script>`;
    }
    return null;
}

/**
 * Sanitizes dangerous HTML elements, inline event-handler attributes,
 * unsafe URL schemes, and non-allowlisted external script URLs while
 * preserving permitted inline <script> interactivity.
 */
export function sanitizeGeneratedHtml(rawHtml: string): {
    sanitizedHtml: string;
    sanitizedChanges: string[];
} {
    let html = rawHtml;
    const sanitizedChanges: string[] = [];

    // 1. Strip dangerous embedded/meta-refresh elements
    const dangerousTagPatterns: Array<{ regex: RegExp; label: string }> = [
        { regex: /<(object|embed|applet|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, label: 'embedded-element' },
        { regex: /<(object|embed|applet|iframe|base)\b[^>]*\/?>/gi, label: 'dangerous-tag' },
        { regex: /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, label: 'meta-refresh' },
    ];
    for (const { regex, label } of dangerousTagPatterns) {
        const next = html.replace(regex, '');
        if (next !== html) {
            sanitizedChanges.push(`Removed ${label}`);
            html = next;
        }
    }

    // 2. Strip inline on* event handlers (XSS vector) while keeping <script> addEventListener
    const withoutInlineHandlers = html.replace(
        /(<[a-zA-Z][a-zA-Z0-9-]*\b[^>]*?)\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
        '$1'
    );
    if (withoutInlineHandlers !== html) {
        sanitizedChanges.push('Stripped inline on* event handler attributes');
        html = withoutInlineHandlers;
    }

    // 3. Neutralize unsafe URL schemes in href/src/action/formaction
    const withoutUnsafeUrls = html.replace(
        /\b(href|src|action|formaction)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html):[^"']*\2/gi,
        '$1=$2#$2'
    );
    if (withoutUnsafeUrls !== html) {
        sanitizedChanges.push('Neutralized unsafe URL scheme');
        html = withoutUnsafeUrls;
    }

    // 4. Strip external <script src="..."> outside allowlisted CDNs
    const withoutUntrustedScripts = html.replace(
        /<script\b([^>]*\bsrc\s*=\s*(["'])([^"']+)\2[^>]*)>[\s\S]*?<\/script>/gi,
        (fullMatch, _attrs, _quote, srcUrl: string) => {
            try {
                const parsed = new URL(srcUrl);
                if (parsed.protocol === 'https:' && ALLOWED_SCRIPT_HOSTS.has(parsed.hostname)) {
                    return fullMatch;
                }
            } catch {
                // Invalid or relative URL
            }
            sanitizedChanges.push(`Removed non-allowlisted external script: ${srcUrl}`);
            return '';
        }
    );
    html = withoutUntrustedScripts;

    return { sanitizedHtml: html, sanitizedChanges };
}

/**
 * Validates and sanitizes AI-generated HTML/CSS/JS output statically.
 */
export function validateAndSanitizeHtml(rawHtml: string): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!rawHtml || rawHtml.trim().length < 30) {
        return {
            valid: false,
            errors: ['Generated HTML output is empty or too short'],
            warnings,
            sanitizedChanges: [],
            sanitizedHtml: rawHtml ?? '',
        };
    }

    const { sanitizedHtml, sanitizedChanges } = sanitizeGeneratedHtml(rawHtml.trim());

    if (!/<!DOCTYPE\s+html>/i.test(sanitizedHtml)) {
        errors.push('Missing <!DOCTYPE html> declaration');
    }
    if (!/<html\b[^>]*>/i.test(sanitizedHtml) || !/<\/html>/i.test(sanitizedHtml)) {
        errors.push('Missing opening or closing <html> tag');
    }
    if (!/<head\b[^>]*>[\s\S]*<\/head>/i.test(sanitizedHtml)) {
        errors.push('Missing <head>...</head> section');
    }

    const bodyMatch = sanitizedHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    if (!bodyMatch) {
        errors.push('Missing <body>...</body> section');
    } else {
        const textOnly = bodyMatch[1]
            .replace(/<script\b[\s\S]*?<\/script>/gi, '')
            .replace(/<style\b[\s\S]*?<\/style>/gi, '')
            .replace(/<[^>]+>/g, '')
            .trim();
        if (textOnly.length === 0) {
            errors.push('Document <body> contains no visible content');
        }
    }

    // Balanced <script> and <style> tags
    const openScripts = (sanitizedHtml.match(/<script\b/gi) ?? []).length;
    const closeScripts = (sanitizedHtml.match(/<\/script>/gi) ?? []).length;
    if (openScripts !== closeScripts) {
        errors.push(`Unbalanced <script> tags (${openScripts} opening, ${closeScripts} closing)`);
    }

    const openStyles = (sanitizedHtml.match(/<style\b/gi) ?? []).length;
    const closeStyles = (sanitizedHtml.match(/<\/style>/gi) ?? []).length;
    if (openStyles !== closeStyles) {
        errors.push(`Unbalanced <style> tags (${openStyles} opening, ${closeStyles} closing)`);
    }

    // Check Tailwind presence
    if (!/@tailwindcss\/browser|cdn\.tailwindcss\.com|<style\b/i.test(sanitizedHtml)) {
        warnings.push('Tailwind CSS CDN script or <style> block was not detected');
    }

    // Static check on inline <script> blocks (no backend execution)
    const inlineScriptRegex = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
    let scriptMatch: RegExpExecArray | null;
    while ((scriptMatch = inlineScriptRegex.exec(sanitizedHtml)) !== null) {
        const scriptBody = scriptMatch[1].trim();
        if (!scriptBody) continue;

        for (const { pattern, reason } of UNSAFE_JS_PATTERNS) {
            if (pattern.test(scriptBody)) {
                errors.push(reason);
            }
        }

        const balanceError = checkJsSyntaxBalance(scriptBody);
        if (balanceError) {
            errors.push(balanceError);
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        sanitizedChanges,
        sanitizedHtml,
    };
}
