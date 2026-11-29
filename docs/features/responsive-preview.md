# Feature 3: Responsive Preview & Isolated Sandbox

## Overview

AI-Web-Builder 2.0 upgrades the live website preview (`ProjectPreview.tsx`, `PreviewToolbar.tsx`, `previewSecurity.ts`, `iframeBridge.ts`) with responsive viewport controls, zoom/fit-to-screen scaling, live in-place HTML updates, and strict iframe sandboxing.

## Viewport & Scaling Controls

- **Presets:** Desktop (`100%`), Tablet (`768px`), Mobile (`412px` and `375px`).
- **Custom Width:** Validated numeric input (`280px`–`1920px`).
- **Zoom & Fit-to-Screen:** Zoom levels (`50%`, `75%`, `100%`, `125%`) and dynamic `Fit` mode powered by `ResizeObserver`.
- **True Breakpoints:** The `<iframe>` element's width is set directly to the target device width while `transform: scale(...)` scales the outer frame wrapper, ensuring CSS `@media` queries and Tailwind `sm:`/`md:`/`lg:` classes respond accurately.

## Live Updates & State Preservation

- `srcDoc` is initialized once per project ID.
- Subsequent `project.current_code` updates are pushed via `SYNC_HTML` (`postMessage`), patching the preview DOM via `DOMParser` while preserving `window.scrollX`/`window.scrollY` and the active selected element's DOM path (`domPath`).

## Security Architecture

- **Sandbox:** `<iframe sandbox="allow-scripts">` **without** `allow-same-origin`. The preview runs in a unique opaque origin (`"null"`), preventing generated JS from accessing parent cookies, `localStorage`, or `window.parent.document` while preserving permitted interactive JS.
- **Content Security Policy (`<meta id="ai-preview-csp">`):**
  - `default-src 'none'`
  - `script-src 'unsafe-inline' https://cdn.jsdelivr.net https://cdn.tailwindcss.com https://unpkg.com https://cdnjs.cloudflare.com`
  - `style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net`
  - `font-src https://fonts.gstatic.com data:`
  - `img-src 'self' data: blob: https://placehold.co https://images.unsplash.com https://saasly.prebuiltui.com`
  - `connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`
  - *Remaining external network permissions:* Only explicitly allowlisted script/style/font/image CDNs are permitted; `connect-src 'none'` and `form-action 'none'` block fetch/XHR/form exfiltration.
- **Message Validation:** Parent validates `event.source === iframeRef.current?.contentWindow`, `event.origin === 'null'`, per-mount `channelToken` (session correlation), and strict message schemas (`MAX_PREVIEW_HTML_BYTES = 2MB`).
- **Clean Serialization:** `getCode()` requests a clean clone via `REQUEST_CODE` and defensively strips `#ai-preview-csp`, `#ai-preview-style`, `#ai-preview-script`, and selection outlines on the parent side, falling back to `project.current_code` on timeout.
