(function () {
    const PIXEL_ID = "2189549398617444";
    const CONSENT_KEY = "kingnest_tracking_consent";
    const CURRENCY = "VND";
    // Meta có thể chặn các event này phía fbevents khi Pixel bị gắn ngành hạn chế.
    const RESTRICTED_FUNNEL_EVENTS = {
        AddToCart: true,
        InitiateCheckout: true,
        Purchase: true
    };

    let booted = false;
    let pageViewSent = false;
    const sentKeys = new Set();
    const pendingTracks = [];

    function readConsent() {
        try {
            return localStorage.getItem(CONSENT_KEY) || "";
        } catch (error) {
            return "";
        }
    }

    function writeConsent(value) {
        try {
            localStorage.setItem(CONSENT_KEY, value);
        } catch (error) {
            /* ignore */
        }
    }

    function hasConsent() {
        return readConsent() === "granted";
    }

    function isFbqReady() {
        return typeof window.fbq === "function" && window.fbq.loaded === true && typeof window.fbq.callMethod === "function";
    }

    function whenFbqReady(callback) {
        if (isFbqReady()) {
            callback();
            return;
        }
        const started = Date.now();
        const timer = window.setInterval(() => {
            if (isFbqReady()) {
                window.clearInterval(timer);
                callback();
                return;
            }
            if (Date.now() - started > 10000) {
                window.clearInterval(timer);
            }
        }, 50);
    }

    function markOnce(key) {
        if (!key || sentKeys.has(key)) {
            return false;
        }
        sentKeys.add(key);
        return true;
    }

    function toNumber(value) {
        const number = Number(value);
        return Number.isFinite(number) ? number : 0;
    }

    function toPixelContentId(item) {
        const preferred = String(item.contentId || item.content_id || "").trim();
        if (preferred) {
            return preferred;
        }
        const raw = String(item.id || "").trim();
        // Hộp quà loại 1/2 dùng chung Content ID trên Meta Catalog.
        return raw.replace(/-loai[12]$/i, "");
    }

    function buildContents(items) {
        return (Array.isArray(items) ? items : [])
            .map((item) => {
                const id = toPixelContentId(item);
                if (!id) {
                    return null;
                }
                const quantity = Math.max(1, toNumber(item.quantity) || 1);
                const entry = { id, quantity };
                const price = toNumber(item.price ?? item.item_price);
                if (price > 0) {
                    entry.item_price = price;
                }
                return entry;
            })
            .filter(Boolean);
    }

    function buildPayload(items, extra) {
        const contents = buildContents(items);
        const contentIds = contents.map((item) => item.id);
        const valueFromItems = contents.reduce(
            (sum, item) => sum + toNumber(item.item_price) * toNumber(item.quantity),
            0
        );
        const payload = {
            content_type: "product",
            currency: CURRENCY,
            ...(extra || {})
        };

        if (contentIds.length) {
            payload.content_ids = contentIds;
            payload.contents = contents;
        }

        if (payload.value == null && valueFromItems > 0) {
            payload.value = valueFromItems;
        } else if (payload.value != null) {
            payload.value = toNumber(payload.value);
        }

        return payload;
    }

    function sendDirectBeacon(eventName, payload, eventID) {
        try {
            const params = new URLSearchParams();
            params.set("id", PIXEL_ID);
            params.set("ev", eventName);
            params.set("dl", window.location.href);
            params.set("rl", document.referrer || "");
            params.set("if", "false");
            params.set("ts", String(Date.now()));
            params.set("sw", String(window.screen && window.screen.width || ""));
            params.set("sh", String(window.screen && window.screen.height || ""));
            if (eventID) {
                params.set("eid", String(eventID));
            }
            Object.entries(payload || {}).forEach(([key, value]) => {
                if (value == null || value === "") {
                    return;
                }
                const encoded = typeof value === "object" ? JSON.stringify(value) : String(value);
                params.set(`cd[${key}]`, encoded);
            });
            const url = `https://www.facebook.com/tr/?${params.toString()}`;
            const img = new Image();
            img.src = url;
            if (navigator.sendBeacon) {
                navigator.sendBeacon(url);
            }
        } catch (error) {
            /* ignore */
        }
    }

    function bootPixel() {
        if (booted || !hasConsent() || !isFbqReady()) {
            return false;
        }
        // Khởi tạo chuẩn như pixel.txt — không dùng Consent Mode API.
        window.fbq("init", PIXEL_ID);
        window.fbq("track", "PageView");
        booted = true;
        pageViewSent = true;
        return true;
    }

    function flushPendingTracks() {
        if (!hasConsent() || !booted || !pendingTracks.length) {
            return;
        }
        const queued = pendingTracks.splice(0, pendingTracks.length);
        queued.forEach((entry) => {
            track(entry.eventName, entry.payload, entry.options);
        });
    }

    function track(eventName, payload, options) {
        if (!eventName) {
            return false;
        }

        const opts = options || {};
        if (!hasConsent()) {
            pendingTracks.push({ eventName, payload: payload || {}, options: opts });
            return false;
        }

        if (!booted) {
            pendingTracks.push({ eventName, payload: payload || {}, options: opts });
            whenFbqReady(() => {
                bootPixel();
                flushPendingTracks();
            });
            return false;
        }

        if (!isFbqReady()) {
            pendingTracks.push({ eventName, payload: payload || {}, options: opts });
            return false;
        }

        if (opts.onceKey && !markOnce(opts.onceKey)) {
            return false;
        }

        const data = payload || {};
        const trackOptions = {};
        if (opts.eventID) {
            trackOptions.eventID = String(opts.eventID);
        }

        if (Object.keys(trackOptions).length) {
            window.fbq("track", eventName, data, trackOptions);
        } else {
            window.fbq("track", eventName, data);
        }

        // Fallback: Meta có thể nuốt AddToCart/InitiateCheckout/Purchase trong fbevents
        // khi Pixel bị restrictedEventNames — gửi thêm beacon trực tiếp.
        if (RESTRICTED_FUNNEL_EVENTS[eventName]) {
            sendDirectBeacon(eventName, data, opts.eventID);
        }

        return true;
    }

    function trackPageView() {
        if (!hasConsent()) {
            return false;
        }
        if (pageViewSent) {
            return false;
        }
        if (!booted) {
            return bootPixel();
        }
        window.fbq("track", "PageView");
        pageViewSent = true;
        return true;
    }

    function trackViewContent(item) {
        if (!item || (!item.id && !item.contentId && !item.content_id)) {
            return false;
        }
        const contentId = toPixelContentId(item);
        return track(
            "ViewContent",
            buildPayload([item], {
                content_name: item.title || item.name || undefined,
                value: toNumber(item.price)
            }),
            { onceKey: `view:${contentId || item.id}` }
        );
    }

    function trackAddToCart(item, quantity) {
        if (!item || (!item.id && !item.contentId && !item.content_id)) {
            return false;
        }
        const qty = Math.max(1, toNumber(quantity) || 1);
        const line = { ...item, quantity: qty };
        return track(
            "AddToCart",
            buildPayload([line], {
                content_name: item.title || item.name || undefined,
                value: toNumber(item.price) * qty
            })
        );
    }

    function trackInitiateCheckout(items, value) {
        const list = Array.isArray(items) ? items : [];
        if (!list.length) {
            return false;
        }
        return track(
            "InitiateCheckout",
            buildPayload(list, {
                value: value != null ? value : undefined,
                num_items: list.reduce((sum, item) => sum + Math.max(1, toNumber(item.quantity) || 1), 0)
            })
        );
    }

    function trackPurchase(items, value, orderCode) {
        const list = Array.isArray(items) ? items : [];
        if (!list.length) {
            return false;
        }
        const onceKey = orderCode ? `purchase:${orderCode}` : `purchase:${Date.now()}`;
        return track(
            "Purchase",
            buildPayload(list, { value: value != null ? value : undefined }),
            { onceKey, eventID: orderCode || undefined }
        );
    }

    function trackSearch(searchString) {
        const query = String(searchString || "").trim();
        if (!query) {
            return false;
        }
        return track(
            "Search",
            { search_string: query, content_type: "product", currency: CURRENCY },
            { onceKey: `search:${query.toLowerCase()}` }
        );
    }

    function hideConsentBanner() {
        const banner = document.getElementById("kingnestConsentBanner");
        if (banner) {
            banner.hidden = true;
        }
        document.documentElement.classList.remove("kingnest-consent-pending");
    }

    function showConsentBanner() {
        const banner = document.getElementById("kingnestConsentBanner");
        if (banner) {
            banner.hidden = false;
        }
        document.documentElement.classList.add("kingnest-consent-pending");
    }

    function activateTracking() {
        whenFbqReady(() => {
            bootPixel();
            flushPendingTracks();
        });
    }

    function grantConsent() {
        writeConsent("granted");
        hideConsentBanner();
        activateTracking();
        document.dispatchEvent(new CustomEvent("kingnest:tracking-consent", { detail: { granted: true } }));
    }

    function denyConsent() {
        writeConsent("denied");
        hideConsentBanner();
        document.dispatchEvent(new CustomEvent("kingnest:tracking-consent", { detail: { granted: false } }));
    }

    function setupConsentBanner() {
        const consent = readConsent();
        if (consent === "granted") {
            hideConsentBanner();
            activateTracking();
            return;
        }
        if (consent === "denied") {
            hideConsentBanner();
            return;
        }

        showConsentBanner();
        document.getElementById("kingnestConsentAccept")?.addEventListener("click", grantConsent);
        document.getElementById("kingnestConsentDecline")?.addEventListener("click", denyConsent);
    }

    window.KingnestPixel = {
        PIXEL_ID,
        hasConsent,
        grantConsent,
        denyConsent,
        trackPageView,
        trackViewContent,
        trackAddToCart,
        trackInitiateCheckout,
        trackPurchase,
        trackSearch,
        buildPayload
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", setupConsentBanner);
    } else {
        setupConsentBanner();
    }
})();
