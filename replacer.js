(function() {
    'use strict';
    try { console.debug('[redgifs-replacer] init'); } catch (e) {}

    function getRedgifsIdFromUrl(url) {
        try {
            const parsed = new URL(url, document.baseURI);
            const parts = parsed.pathname.split('/').filter(Boolean);
            const ifrIndex = parts.indexOf('ifr');
            if (ifrIndex !== -1 && ifrIndex + 1 < parts.length) {
                const candidate = parts[ifrIndex + 1].split('?')[0].split('#')[0];
                if (/^[A-Za-z0-9]+$/.test(candidate)) {
                    return candidate;
                }
            }
        } catch (e) {
            // Fallback to regex on raw string
            const match = String(url).match(/(?:^|\/\/)(?:www\.)?redgifs\.com\/ifr\/([A-Za-z0-9]+)/i);
            if (match) return match[1];
        }
        return null;
    }

    const tokenCache = { token: null, fetchedAt: 0 };
    const idResolutionCache = new Map();

    async function getTemporaryToken() {
        if (tokenCache.token && Date.now() - tokenCache.fetchedAt < 25 * 60 * 1000) {
            return tokenCache.token;
        }
        try {
            const resp = await fetch('https://api.redgifs.com/v2/auth/temporary');
            const data = await resp.json();
            if (data && data.token) {
                tokenCache.token = data.token;
                tokenCache.fetchedAt = Date.now();
                return tokenCache.token;
            }
        } catch (_) {}
        return null;
    }

    async function resolveCanonicalId(inputId) {
        if (!inputId) return inputId;
        if (idResolutionCache.has(inputId)) return idResolutionCache.get(inputId);
        const token = await getTemporaryToken();
        if (!token) {
            idResolutionCache.set(inputId, inputId);
            return inputId;
        }
        try {
            const resp = await fetch(`https://api.redgifs.com/v2/gifs/${encodeURIComponent(inputId)}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await resp.json();
            let canonical = null;
            if (data && data.gif) {
                // Prefer extracting from URL fields to preserve exact casing used by CDN
                const urls = data.gif.urls || {};
                const urlPreferred = urls.hd || urls.sd || urls.gif;
                if (typeof urlPreferred === 'string') {
                    const base = urlPreferred.split('?')[0];
                    const file = base.substring(base.lastIndexOf('/') + 1);
                    const name = file.replace(/\.(mp4|gif)$/i, '');
                    if (name) canonical = name;
                }
                // Fallback to explicit id provided by API
                if (!canonical && typeof data.gif.id === 'string' && data.gif.id) {
                    canonical = data.gif.id;
                }
                if (!canonical && typeof data.gif.slug === 'string' && data.gif.slug) {
                    canonical = data.gif.slug;
                }
            }
            if (canonical) {
                idResolutionCache.set(inputId, canonical);
                return canonical;
            }
        } catch (_) {}
        idResolutionCache.set(inputId, inputId);
        return inputId;
    }

    function buildThumbMp4Url(canonicalId) {
        const safeId = encodeURIComponent(canonicalId);
        return `https://thumbs2.redgifs.com/${safeId}.mp4`;
    }

    function buildPosterUrl(canonicalId) {
        const safeId = encodeURIComponent(canonicalId);
        return `https://media.redgifs.com/${safeId}-poster.jpg`;
    }

    function buildThumbJpgUrl(canonicalId) {
        const safeId = encodeURIComponent(canonicalId);
        return `https://thumbs2.redgifs.com/${safeId}.jpg`;
    }

    function createVideoFromIframe(iframeEl, id) {
        const rect = iframeEl.getBoundingClientRect();
        const video = document.createElement('video');

        // Playback behavior: match user expectations
        video.autoplay = false; // user gesture
        video.loop = true;
        video.muted = false;
        video.playsInline = true;
        video.controls = true;
        // Resolve canonical capitalization and set the video source with fallbacks
        (async function() {
            const canonicalId = await resolveCanonicalId(id);
            const directUrl = `https://media.redgifs.com/${encodeURIComponent(canonicalId)}.mp4`;
            while (video.firstChild) video.removeChild(video.firstChild);
            const srcEl = document.createElement('source');
            srcEl.src = directUrl;
            srcEl.type = 'video/mp4';
            video.appendChild(srcEl);
            video.src = directUrl;
            try { console.debug('[redgifs-replacer] applying source', directUrl); } catch(e) {}
            const poster = buildPosterUrl(canonicalId);
            // Try media poster first, fallback to thumbs2 poster on error
            // try {
            //     const testImg = new Image();
            //     testImg.referrerPolicy = 'no-referrer';
            //     testImg.onload = function() { video.poster = poster; };
            //     testImg.onerror = function() { video.poster = buildThumbJpgUrl(canonicalId); };
            //     testImg.src = poster;
            // } catch(_) {
            //     video.poster = buildThumbJpgUrl(canonicalId);
            // }
            // Ensure user can interact with standard controls
            video.removeAttribute('muted');
            video.muted = false;
            video.autoplay = false;
            // No blob fallback: keep the real media URL so Reddit treats it as a video
            try { console.debug('[redgifs-replacer] using canonical id and urls', { canonicalId, candidates, poster: video.poster }); } catch(e) {}
        })();

        // Preserve class and inline styles for layout consistency
        if (iframeEl.className) video.className = iframeEl.className;
        const iframeStyle = iframeEl.getAttribute('style');
        if (iframeStyle) video.setAttribute('style', iframeStyle);

        // Preserve explicit width/height attributes when present
        const wAttr = iframeEl.getAttribute('width');
        const hAttr = iframeEl.getAttribute('height');
        if (wAttr) video.setAttribute('width', wAttr);
        if (hAttr) video.setAttribute('height', hAttr);

        // Ensure size fallback if no explicit sizing exists
        if (!wAttr && !(iframeStyle && /\bwidth\s*:/i.test(iframeStyle)) && rect.width) {
            video.style.width = rect.width + 'px';
        }
        if (!hAttr && !(iframeStyle && /\bheight\s*:/i.test(iframeStyle)) && rect.height) {
            video.style.height = rect.height + 'px';
        }

        // Fit behavior: keep aspect and add black bars
        if (!video.style.objectFit) {
            video.style.objectFit = 'contain';
        }
        video.style.background = '#000';
        video.style.display = 'block';
        video.setAttribute('preload', 'metadata');
        try { video.referrerPolicy = 'no-referrer'; } catch (_) {}


        // Mark to avoid double-processing
        video.dataset.redgifsReplaced = 'true';
        return video;
    }

    function maybeReplaceNode(node) {
        if (!node || node.nodeType !== 1) return;
        // Handle iframe embeds directly
        if ((node.tagName === 'IFRAME' || node instanceof HTMLIFrameElement)) {
            const iframeEl = /** @type {HTMLIFrameElement} */ (node);
            if (iframeEl.dataset.redgifsReplaced === 'true') return;
            const src = iframeEl.getAttribute('src') || iframeEl.getAttribute('data-src') || '';
            if (src && /redgifs\.com\/ifr\//i.test(src)) {
                const id = getRedgifsIdFromUrl(src);
                if (!id) return;
                const video = createVideoFromIframe(iframeEl, id);
                if (iframeEl.parentNode) {
                    try { console.debug('[redgifs-replacer] replacing iframe with video', id); } catch(e) {}
                    iframeEl.parentNode.replaceChild(video, iframeEl);
                }
                return;
            }
        }

        // Some Reddit custom elements carry the iframe markup in an 'html' attribute
        const htmlAttr = node.getAttribute && node.getAttribute('html');
        if (htmlAttr && /redgifs\.com\/ifr\//i.test(htmlAttr)) {
            const id = getRedgifsIdFromUrl(htmlAttr);
            if (id) {
                const placeholder = document.createElement('div');
                // Copy layout hints
                if (node.className) placeholder.className = node.className;
                const nodeStyle = node.getAttribute('style');
                if (nodeStyle) placeholder.setAttribute('style', nodeStyle);
                // Size fallback
                const rect = node.getBoundingClientRect();
                if (rect.width) placeholder.style.width = rect.width + 'px';
                if (rect.height) placeholder.style.height = rect.height + 'px';
                const video = createVideoFromIframe(placeholder, id);
                if (node.parentNode) {
                    try { console.debug('[redgifs-replacer] replacing custom embed with video', id); } catch(e) {}
                    node.parentNode.replaceChild(video, node);
                }
                return;
            }
        }
    }

    function scan(root) {
        const context = root && root.querySelectorAll ? root : document;
        const selector = 'iframe[src^="https://www.redgifs.com/ifr/"], iframe[src*="redgifs.com/ifr/"], iframe[data-src*="redgifs.com/ifr/"], [html*="redgifs.com/ifr/"]';
        const candidates = Array.prototype.slice.call(context.querySelectorAll(selector));
        for (let i = 0; i < candidates.length; i++) {
            maybeReplaceNode(candidates[i]);
        }
        // Recurse into open shadow roots
        const allElements = context.querySelectorAll ? context.querySelectorAll('*') : [];
        for (let i = 0; i < allElements.length; i++) {
            const el = allElements[i];
            if (el && el.shadowRoot) {
                scan(el.shadowRoot);
            }
        }
    }

    // Observe DOM mutations for dynamically loaded embeds (including shadow roots)
    const observedRoots = new WeakSet();
    const observer = new MutationObserver(function(mutations) {
        for (let i = 0; i < mutations.length; i++) {
            const m = mutations[i];
            if (m.type === 'childList') {
                for (let j = 0; j < m.addedNodes.length; j++) {
                    const n = m.addedNodes[j];
                    if (!n || n.nodeType !== 1) continue;
                    maybeReplaceNode(n);
                    // Scan the subtree including any shadow roots
                    scan(n);
                    // If the node exposes an open shadow root, observe it too
                    if (n.shadowRoot && !observedRoots.has(n.shadowRoot)) {
                        observedRoots.add(n.shadowRoot);
                        observer.observe(n.shadowRoot, observerConfig);
                    }
                }
            } else if (m.type === 'attributes') {
                const t = m.target;
                maybeReplaceNode(t);
            }
        }
    });

    const observerConfig = {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'data-src', 'html', 'provider', 'providername']
    };

    function observeRoot(root) {
        if (!root || observedRoots.has(root)) return;
        observedRoots.add(root);
        observer.observe(root, observerConfig);
        // Also track any current child open shadow roots
        const nodeList = root.querySelectorAll ? root.querySelectorAll('*') : [];
        for (let i = 0; i < nodeList.length; i++) {
            const el = nodeList[i];
            if (el && el.shadowRoot) {
                observeRoot(el.shadowRoot);
            }
        }
    }

    // Initial scan and observation setup
    function init() {
        try {
            chrome.storage.local.get({ enabled: true }, function(data) {
                if (data && data.enabled === false) {
                    try { console.debug('[redgifs-replacer] disabled via toggle'); } catch(e) {}
                    return; // do not activate
                }
                scan(document);
                observeRoot(document.documentElement || document.body);
            });
        } catch (_) {
            scan(document);
            observeRoot(document.documentElement || document.body);
        }
    }

    // Hook attachShadow so we can observe newly-created open shadows asap
    try {
        const originalAttachShadow = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function(init) {
            const shadow = originalAttachShadow.call(this, init);
            // Only open shadows are observable
            try {
                observeRoot(shadow);
                scan(shadow);
            } catch (_) {}
            return shadow;
        };
    } catch (_) {}

    // Periodic and event-driven scans as safety nets for virtualized/lazy content
    let periodicScansRemaining = 180; // ~3 minutes at 1s interval
    const intervalId = setInterval(function() {
        if (periodicScansRemaining-- <= 0) {
            clearInterval(intervalId);
            return;
        }
        scan(document);
    }, 1000);

    // Throttled scan on common activity events (scroll/resize/navigation)
    let lastScanTs = 0;
    const throttleMs = 1000;
    function scheduleScan() {
        const now = Date.now();
        if (now - lastScanTs < throttleMs) return;
        lastScanTs = now;
        scan(document);
    }
    try {
        window.addEventListener('scroll', scheduleScan, { passive: true });
        window.addEventListener('resize', scheduleScan);
        window.addEventListener('popstate', scheduleScan);
        window.addEventListener('focus', scheduleScan);
    } catch (_) {}

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();


