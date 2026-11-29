(function () {
    const PIXEL_ID = "2189549398617444";
    const CONSENT_KEY = "kingnest_tracking_consent";
    const CURRENCY = "VND";

    let booted = false;
    let pageViewReleased = false;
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

    function buildContents(items) {
        return (Array.isArray(items) ? items : [])
            .map((item) => {
                const id = String(item.id || item.content_id || "").trim();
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

    function bootPixel() {
        if (booted || !isFbqReady()) {
            return false;
        }

        // Meta Consent Mode: revoke phải là lệnh đầu tiên trước init.
        window.fbq("consent", "revoke");
        window.fbq("init", PIXEL_ID);
        window.fbq("track", "PageView");
        booted = true;
        pageViewReleased = false;

        if (hasConsent()) {
            releaseHeldPageView();
        }
        return true;
    }

    function releaseHeldPageView() {
        if (!booted || pageViewReleased || !isFbqReady() || !hasConsent()) {
            return false;
        }
        window.fbq("consent", "grant");
        pageViewReleased = true;
        return true;
    }

    function flushPendingTracks() {
        if (!hasConsent() || !pendingTracks.length) {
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
        if (!hasConsent() || !booted || !isFbqReady()) {
            pendingTracks.push({ eventName, payload: payload || {}, options: opts });
            return false;
        }

        releaseHeldPageView();

        if (opts.onceKey && !markOnce(opts.onceKey)) {
            return false;
        }

        const trackOptions = {};
        if (opts.eventID) {
            trackOptions.eventID = String(opts.eventID);
        }

        if (Object.keys(trackOptions).length) {
            window.fbq("track", eventName, payload || {}, trackOptions);
        } else {
            window.fbq("track", eventName, payload || {});
        }
        return true;
    }

    function trackPageView() {
        if (!hasConsent()) {
            return false;
        }
        return releaseHeldPageView();
    }

    function trackViewContent(item) {
        if (!item || !item.id) {
            return false;
        }
        return track(
            "ViewContent",
            buildPayload([item], {
                content_name: item.title || item.name || undefined,
                value: toNumber(item.price)
            }),
            { onceKey: `view:${item.id}` }
        );
    }

    function trackAddToCart(item, quantity) {
        if (!item || !item.id) {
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
            }),
            { onceKey: "checkout:" + list.map((item) => `${item.id}x${item.quantity || 1}`).join("|") }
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

    function grantConsent() {
        writeConsent("granted");
        hideConsentBanner();
        whenFbqReady(() => {
            bootPixel();
            trackPageView();
            flushPendingTracks();
        });
        document.dispatchEvent(new CustomEvent("kingnest:tracking-consent", { detail: { granted: true } }));
    }

    function denyConsent() {
        writeConsent("denied");
        hideConsentBanner();
        pageViewReleased = false;
        whenFbqReady(() => {
            bootPixel();
            window.fbq("consent", "revoke");
        });
        document.dispatchEvent(new CustomEvent("kingnest:tracking-consent", { detail: { granted: false } }));
    }

    function setupConsentBanner() {
        whenFbqReady(() => {
            bootPixel();

            const consent = readConsent();
            if (consent === "granted") {
                hideConsentBanner();
                trackPageView();
                flushPendingTracks();
                return;
            }
            if (consent === "denied") {
                hideConsentBanner();
                window.fbq("consent", "revoke");
                return;
            }

            showConsentBanner();
            document.getElementById("kingnestConsentAccept")?.addEventListener("click", grantConsent);
            document.getElementById("kingnestConsentDecline")?.addEventListener("click", denyConsent);
        });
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
