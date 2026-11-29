import { injectPreviewCsp } from './previewSecurity';

/**
 * Builds the isolated iframe bridge script injected into the sandboxed preview.
 * Uses channelToken for session correlation and validates event.source === window.parent.
 */
export function buildIframeBridgeScript(channelToken: string, editable: boolean): string {
    const escapedToken = JSON.stringify(channelToken);
    const isEditable = editable ? 'true' : 'false';

    return `
<style id="ai-preview-style">
.ai-selected-element {
    outline: 2px solid #6366f1 !important;
}
</style>
<script id="ai-preview-script">
(function () {
    if (window === window.parent) return;

    var CHANNEL_TOKEN = ${escapedToken};
    var EDITABLE = ${isEditable};
    var selectedElement = null;

    function getDomPath(el) {
        if (!el || el === document.body || el === document.documentElement) return '';
        var path = [];
        var cur = el;
        while (cur && cur !== document.body && cur.parentElement) {
            var idx = Array.prototype.indexOf.call(cur.parentElement.children, cur);
            path.unshift(idx);
            cur = cur.parentElement;
        }
        return path.join('>');
    }

    function resolveDomPath(pathStr) {
        if (!pathStr) return null;
        var parts = pathStr.split('>');
        var cur = document.body;
        for (var i = 0; i < parts.length; i++) {
            var idx = parseInt(parts[i], 10);
            if (isNaN(idx) || !cur || !cur.children || !cur.children[idx]) return null;
            cur = cur.children[idx];
        }
        return cur;
    }

    function clearSelected() {
        if (selectedElement) {
            selectedElement.classList.remove('ai-selected-element');
            selectedElement.removeAttribute('data-ai-selected');
            selectedElement.style.outline = '';
            selectedElement = null;
        }
    }

    function selectElement(target) {
        if (!target || target.tagName === 'BODY' || target.tagName === 'HTML') return;
        selectedElement = target;
        selectedElement.classList.add('ai-selected-element');
        selectedElement.setAttribute('data-ai-selected', 'true');

        var computedStyle = window.getComputedStyle(selectedElement);
        window.parent.postMessage({
            type: 'ELEMENT_SELECTED',
            channelToken: CHANNEL_TOKEN,
            payload: {
                tagName: selectedElement.tagName,
                className: typeof selectedElement.className === 'string' ? selectedElement.className : '',
                text: selectedElement.innerText || '',
                domPath: getDomPath(selectedElement),
                styles: {
                    padding: computedStyle.padding,
                    margin: computedStyle.margin,
                    backgroundColor: computedStyle.backgroundColor,
                    color: computedStyle.color,
                    fontSize: computedStyle.fontSize
                }
            }
        }, '*');
    }

    if (EDITABLE) {
        document.addEventListener('click', function (e) {
            var target = e.target;
            if (!target) return;
            if (target.tagName === 'A' || target.closest('a')) {
                e.preventDefault();
            }
            clearSelected();
            if (target.tagName === 'BODY' || target.tagName === 'HTML') {
                window.parent.postMessage({ type: 'CLEAR_SELECTION', channelToken: CHANNEL_TOKEN }, '*');
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            selectElement(target);
        });
    }

    function serializeCleanHtml() {
        var clone = document.documentElement.cloneNode(true);
        clone.querySelectorAll('.ai-selected-element,[data-ai-selected]').forEach(function (el) {
            el.classList.remove('ai-selected-element');
            el.removeAttribute('data-ai-selected');
            el.style.outline = '';
        });
        var cspEl = clone.querySelector('#ai-preview-csp');
        if (cspEl) cspEl.remove();
        var styleEl = clone.querySelector('#ai-preview-style');
        if (styleEl) styleEl.remove();
        var scriptEl = clone.querySelector('#ai-preview-script');
        if (scriptEl) scriptEl.remove();
        return '<!DOCTYPE html>\\n' + clone.outerHTML;
    }

    window.addEventListener('message', function (event) {
        if (event.source !== window.parent) return;
        var data = event.data;
        if (!data || data.channelToken !== CHANNEL_TOKEN) return;

        if (data.type === 'UPDATE_ELEMENT' && selectedElement && data.payload) {
            var updates = data.payload;
            if (updates.className !== undefined) {
                selectedElement.className = updates.className;
            }
            if (updates.text !== undefined) {
                selectedElement.innerText = updates.text;
            }
            if (updates.styles) {
                Object.assign(selectedElement.style, updates.styles);
            }
        } else if (data.type === 'CLEAR_SELECTION_REQUEST') {
            clearSelected();
            document.querySelectorAll('.ai-selected-element,[data-ai-selected]').forEach(function (el) {
                el.classList.remove('ai-selected-element');
                el.removeAttribute('data-ai-selected');
                el.style.outline = '';
            });
        } else if (data.type === 'REQUEST_CODE' && typeof data.requestId === 'string') {
            window.parent.postMessage({
                type: 'CODE_SNAPSHOT',
                channelToken: CHANNEL_TOKEN,
                requestId: data.requestId,
                html: serializeCleanHtml()
            }, '*');
        } else if (data.type === 'SYNC_HTML' && typeof data.html === 'string') {
            var prevScrollX = window.scrollX || 0;
            var prevScrollY = window.scrollY || 0;
            var prevPath = getDomPath(selectedElement);

            var parser = new DOMParser();
            var parsed = parser.parseFromString(data.html, 'text/html');
            if (parsed && parsed.body) {
                if (parsed.title) document.title = parsed.title;
                document.body.innerHTML = parsed.body.innerHTML;
                window.scrollTo(prevScrollX, prevScrollY);
                if (EDITABLE && prevPath) {
                    var restored = resolveDomPath(prevPath);
                    if (restored) {
                        selectElement(restored);
                    } else {
                        selectedElement = null;
                        window.parent.postMessage({ type: 'CLEAR_SELECTION', channelToken: CHANNEL_TOKEN }, '*');
                    }
                }
            }
        }
    });

    window.parent.postMessage({ type: 'PREVIEW_READY', channelToken: CHANNEL_TOKEN }, '*');
})();
</script>`;
}

export function buildSandboxedPreviewHtml(
    rawHtml: string,
    channelToken: string,
    editable: boolean
): string {
    if (!rawHtml) return '';
    const withCsp = injectPreviewCsp(rawHtml);
    const bridge = buildIframeBridgeScript(channelToken, editable);
    if (withCsp.includes('</body>')) {
        return withCsp.replace('</body>', `${bridge}\n</body>`);
    }
    return `${withCsp}\n${bridge}`;
}
