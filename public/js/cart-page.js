(function () {
    function initCartPage() {
        const cartApi = window.KingnestCart;
        if (!cartApi) {
            return;
        }

        const stepPanels = {
            1: document.getElementById("cartStep1"),
            2: document.getElementById("cartStep2")
        };

        const stepNodes = Array.from(document.querySelectorAll("[data-step-target]"));
        const cartItemsBox = document.getElementById("cartItemsBox");
        const cartStepTotals = document.getElementById("cartStepTotals");
        const cartStepSubtotal = document.getElementById("cartStepSubtotal");
        const cartStepDeposit = document.getElementById("cartStepDeposit");
        const cartStepRemaining = document.getElementById("cartStepRemaining");
        const cartEmptyBox = document.getElementById("cartEmptyBox");
        const checkoutSummaryBody = document.getElementById("checkoutSummaryBody");
        const checkoutTotals = document.getElementById("checkoutTotals");
        const orderCodeInline = document.getElementById("orderCodeInline");
        const paymentDepositAmount = document.getElementById("paymentDepositAmount");
        const checkoutForm = document.getElementById("checkoutForm");
        const paymentSection = document.getElementById("paymentSection");
        const checkoutLayout = document.getElementById("cartStep2");
        const paymentProofInput = document.getElementById("paymentProofInput");
        const paymentProofPreview = document.getElementById("paymentProofPreview");
        const paymentProofImage = document.getElementById("paymentProofImage");
        const paymentProofRemove = document.getElementById("paymentProofRemove");
        const paymentSuccess = document.getElementById("paymentSuccess");
        const confirmPaidBtn = document.getElementById("confirmPaidBtn");
        const backToFormBtn = document.getElementById("backToFormBtn");
        const DEPOSIT_RATE = 0.3;
        let checkoutMeta = {
            coupon: "",
            discount: 0,
            subtotal: 0,
            total: 0
        };
        let currentOrderCode = "";
        let isSubmitting = false;
        let paymentProofDataUrl = "";
        let paymentProofName = "";

        function getUrlParams() {
            return new URLSearchParams(window.location.search);
        }

        function readInitialCheckoutData() {
            const node = document.getElementById("initialCheckoutData");
            if (!node) {
                return null;
            }
            try {
                return JSON.parse(node.textContent || "null");
            } catch (error) {
                return null;
            }
        }

        function applyCheckoutData(data) {
            if (!data || !data.success || !Array.isArray(data.products) || data.products.length === 0) {
                return false;
            }

            cartApi.replaceCart(data.products);
            checkoutMeta = {
                coupon: data.coupon || "",
                discount: Number(data.discount) || 0,
                subtotal: Number(data.subtotal) || cartApi.getCartTotal(),
                total: Number(data.total) || cartApi.getCartTotal()
            };
            return true;
        }

        function hydrateCheckoutFromServer() {
            return applyCheckoutData(readInitialCheckoutData());
        }

        async function loadCheckoutFromUrl() {
            const params = getUrlParams();
            const productsParam = params.get("products");
            if (!productsParam) {
                return false;
            }

            const coupon = params.get("coupon") || "";
            const query = new URLSearchParams({ products: productsParam });
            if (coupon) {
                query.set("coupon", coupon);
            }

            try {
                const response = await fetch(`/api/checkout?${query.toString()}`, {
                    headers: { Accept: "application/json" }
                });
                const data = await response.json();
                if (!response.ok || !data.success || !Array.isArray(data.products) || data.products.length === 0) {
                    return false;
                }

                return applyCheckoutData(data);
            } catch (error) {
                return false;
            }
        }

        function getStepFromUrl() {
            const params = getUrlParams();
            const step = Number(params.get("step"));
            if ([1, 2, 3].includes(step)) {
                return step;
            }
            if (params.get("products")) {
                return 2;
            }
            return 1;
        }

        function updateStepIndicator(step) {
            stepNodes.forEach((node) => {
                const target = Number(node.dataset.stepTarget);
                node.classList.toggle("active", target === step);
                node.classList.toggle("done", target < step);
            });
        }

        function showPaymentSection(visible) {
            if (!paymentSection || !checkoutLayout) {
                return;
            }

            paymentSection.hidden = !visible;
            checkoutLayout.classList.toggle("is-payment-only", visible);
        }

        function showPanel(step) {
            const panelStep = step >= 2 ? 2 : 1;

            Object.entries(stepPanels).forEach(([key, panel]) => {
                if (panel) {
                    panel.hidden = Number(key) !== panelStep;
                }
            });

            updateStepIndicator(step);
        }

        function trackCheckoutIfNeeded(items) {
            if (!window.KingnestPixel || !items.length) {
                return;
            }
            // Đợi Pixel boot xong (consent/init) rồi mới gửi InitiateCheckout.
            const send = () => {
                if (!window.KingnestPixel.hasConsent()) {
                    return false;
                }
                window.KingnestPixel.trackInitiateCheckout(items, cartApi.getCartTotal());
                try {
                    sessionStorage.removeItem("kingnest_pixel_checkout_pending");
                } catch (error) {
                    /* ignore */
                }
                return true;
            };
            if (send()) {
                return;
            }
            let tries = 0;
            const timer = window.setInterval(() => {
                tries += 1;
                if (send() || tries >= 40) {
                    window.clearInterval(timer);
                }
            }, 100);
        }

        function setStep(step, options) {
            const opts = options || {};
            const safeStep = [1, 2, 3].includes(step) ? step : 1;
            const items = cartApi.getCart();

            if (safeStep > 1 && items.length === 0) {
                showPaymentSection(false);
                showPanel(1);
                return;
            }

            if (safeStep === 1) {
                showPaymentSection(false);
            } else if (safeStep === 2 && !opts.keepPayment) {
                showPaymentSection(false);
                trackCheckoutIfNeeded(items);
            } else if (safeStep === 3) {
                showPaymentSection(true);
                updatePaymentDepositDisplay();
                if (paymentSuccess) {
                    paymentSuccess.hidden = true;
                }
                if (confirmPaidBtn) {
                    confirmPaidBtn.hidden = false;
                }
                if (backToFormBtn) {
                    backToFormBtn.hidden = false;
                }
                paymentProofInput?.removeAttribute("disabled");
                paymentProofRemove?.removeAttribute("disabled");
                if (orderCodeInline && !currentOrderCode) {
                    currentOrderCode = generateOrderCode();
                    orderCodeInline.textContent = currentOrderCode;
                }
            }

            showPanel(safeStep);

            const url = new URL(window.location.href);
            url.searchParams.set("step", String(safeStep));
            window.history.replaceState({}, "", url);

            if (safeStep === 3 && paymentSection && !paymentSection.hidden) {
                paymentSection.scrollIntoView({ behavior: "smooth", block: "start" });
            }
        }

        function escapeHtml(text) {
            return String(text)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;");
        }

        function getOrderSubtotal() {
            return checkoutMeta.subtotal || cartApi.getCartTotal();
        }

        function getDepositAmount(subtotal) {
            const amount = Number(subtotal) || 0;
            return Math.round(amount * DEPOSIT_RATE);
        }

        function getRemainingAmount(subtotal) {
            const amount = Number(subtotal) || 0;
            return Math.max(0, amount - getDepositAmount(amount));
        }

        function updatePaymentDepositDisplay() {
            if (!paymentDepositAmount) {
                return;
            }
            paymentDepositAmount.textContent = cartApi.formatPrice(getDepositAmount(getOrderSubtotal()));
        }

        function renderCartItems() {
            const items = cartApi.getCart();

            if (items.length === 0) {
                cartItemsBox.innerHTML = "";
                cartEmptyBox.hidden = false;
                return;
            }

            cartEmptyBox.hidden = true;
            cartItemsBox.innerHTML = items.map((item) => `
                <article class="cart-item">
                    <div class="cart-item-image">
                        <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" onerror="this.style.display='none';">
                    </div>
                    <div class="cart-item-info">
                        <h3 class="cart-item-title">${escapeHtml(item.title)}</h3>
                        <p class="cart-item-desc">${escapeHtml(item.desc)}</p>
                        <div class="cart-item-price">${cartApi.formatPrice(item.price)}</div>
                    </div>
                    <div class="qty-control" aria-label="Số lượng">
                        <button type="button" data-qty-action="minus" data-id="${item.id}" aria-label="Giảm">−</button>
                        <span>${item.quantity}</span>
                        <button type="button" data-qty-action="plus" data-id="${item.id}" aria-label="Tăng">+</button>
                    </div>
                    <button class="cart-remove" type="button" data-remove-id="${item.id}" aria-label="Xóa">🗑</button>
                </article>
            `).join("");
        }

        function renderCartTotals() {
            const items = cartApi.getCart();
            if (!cartStepTotals) {
                return;
            }

            if (items.length === 0) {
                cartStepTotals.hidden = true;
                return;
            }

            const subtotal = cartApi.getCartTotal();
            checkoutMeta.subtotal = subtotal;
            checkoutMeta.total = subtotal;
            const deposit = getDepositAmount(subtotal);
            const remaining = getRemainingAmount(subtotal);

            cartStepTotals.hidden = false;
            if (cartStepSubtotal) {
                cartStepSubtotal.textContent = cartApi.formatPrice(subtotal);
            }
            if (cartStepDeposit) {
                cartStepDeposit.textContent = cartApi.formatPrice(deposit);
            }
            if (cartStepRemaining) {
                cartStepRemaining.textContent = cartApi.formatPrice(remaining);
            }
            updatePaymentDepositDisplay();
        }

        function renderSummary() {
            const items = cartApi.getCart();
            const subtotal = getOrderSubtotal();
            const deposit = getDepositAmount(subtotal);
            const remaining = getRemainingAmount(subtotal);

            checkoutSummaryBody.innerHTML = items.map((item) => `
                <tr>
                    <td>
                        <strong>${escapeHtml(item.title)}</strong><br>
                        <span>Giá: ${cartApi.formatPrice(item.price)}</span>
                    </td>
                    <td>${item.quantity}</td>
                    <td>${cartApi.formatPrice(item.price * item.quantity)}</td>
                </tr>
            `).join("");

            checkoutTotals.innerHTML = `
                <div><span>Thành tiền</span><strong>${cartApi.formatPrice(subtotal)}</strong></div>
                <div><span>Phí vận chuyển</span><strong class="shipping-range">30.000 - 100.000 (tính theo khoảng cách)</strong></div>
                <div class="deposit-total"><span>Số tiền đặt cọc (30%)</span><strong>${cartApi.formatPrice(deposit)}</strong></div>
                <div class="remaining-total"><span>Số tiền thanh toán khi nhận hàng (chưa tính ship)</span><strong>${cartApi.formatPrice(remaining)}</strong></div>
                <p class="deposit-note">Lưu ý: Quý khách vui lòng đặt cọc 30% tổng giá trị đơn hàng để xác nhận đặt hàng. 70% giá trị còn lại sẽ được thanh toán khi nhận hàng. Đơn hàng được chuẩn bị và xử lý ngay sau khi xác nhận khoản đặt cọc.</p>
            `;
            updatePaymentDepositDisplay();
        }

        function renderAll() {
            renderCartItems();
            renderCartTotals();
            renderSummary();
        }

        function validateCustomerForm() {
            return checkoutForm.reportValidity();
        }

        function validatePayment() {
            if (!validateCustomerForm()) {
                return false;
            }
            if (!paymentProofDataUrl) {
                alert("Vui lòng thêm hình ảnh đã đặt cọc trước khi xác nhận.");
                paymentProofInput?.focus();
                return false;
            }
            return true;
        }

        function getCouponValue() {
            const coupon = checkoutMeta.coupon;
            if (!coupon || coupon === "No coupon applied") {
                return "";
            }
            return coupon;
        }

        function clearPaymentProof() {
            paymentProofDataUrl = "";
            paymentProofName = "";
            if (paymentProofInput) {
                paymentProofInput.value = "";
            }
            if (paymentProofImage) {
                paymentProofImage.removeAttribute("src");
            }
            paymentProofPreview?.setAttribute("hidden", "");
        }

        function readFileAsDataUrl(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ""));
                reader.onerror = () => reject(new Error("Không đọc được ảnh đặt cọc"));
                reader.readAsDataURL(file);
            });
        }

        function compressImageFile(file, maxWidth, quality) {
            return new Promise(async (resolve, reject) => {
                try {
                    const dataUrl = await readFileAsDataUrl(file);
                    const image = new Image();
                    image.onload = () => {
                        const width = image.width || maxWidth;
                        const height = image.height || maxWidth;
                        const scale = Math.min(1, maxWidth / Math.max(width, 1));
                        const canvas = document.createElement("canvas");
                        canvas.width = Math.max(1, Math.round(width * scale));
                        canvas.height = Math.max(1, Math.round(height * scale));
                        const ctx = canvas.getContext("2d");
                        if (!ctx) {
                            resolve(dataUrl);
                            return;
                        }
                        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                        resolve(canvas.toDataURL("image/jpeg", quality));
                    };
                    image.onerror = () => reject(new Error("Ảnh đặt cọc không hợp lệ"));
                    image.src = dataUrl;
                } catch (error) {
                    reject(error);
                }
            });
        }

        async function handlePaymentProofChange(event) {
            const file = event.target.files && event.target.files[0];
            if (!file) {
                clearPaymentProof();
                return;
            }
            if (!file.type.startsWith("image/")) {
                alert("Vui lòng chọn tệp hình ảnh.");
                clearPaymentProof();
                return;
            }
            try {
                const compressed = await compressImageFile(file, 1400, 0.82);
                paymentProofDataUrl = compressed;
                paymentProofName = (file.name || "dat-coc.jpg").replace(/\.[^.]+$/, ".jpg");
                if (paymentProofImage) {
                    paymentProofImage.src = compressed;
                }
                paymentProofPreview?.removeAttribute("hidden");
            } catch (error) {
                clearPaymentProof();
                alert(error.message || "Không thể tải ảnh đặt cọc");
            }
        }

        function showOrderSuccess() {
            const actionsRow = document.querySelector(".pay-actions-row");
            if (paymentSuccess) {
                paymentSuccess.hidden = false;
            }
            if (actionsRow) {
                actionsRow.hidden = true;
            }
            if (confirmPaidBtn) {
                confirmPaidBtn.hidden = true;
            }
            if (backToFormBtn) {
                backToFormBtn.hidden = true;
            }
            paymentProofInput?.setAttribute("disabled", "disabled");
            paymentProofRemove?.setAttribute("disabled", "disabled");
            paymentSuccess?.scrollIntoView({ behavior: "smooth", block: "center" });
        }

        function buildOrderPayload(paymentMethod) {
            return {
                orderCode: currentOrderCode,
                customerName: document.getElementById("customerName").value.trim(),
                customerEmail: document.getElementById("customerEmail").value.trim(),
                customerPhone: document.getElementById("customerPhone").value.trim(),
                customerAddress: document.getElementById("customerAddress").value.trim(),
                customerNote: document.getElementById("customerNote").value.trim(),
                coupon: getCouponValue(),
                paymentMethod,
                paymentProofBase64: paymentProofDataUrl || null,
                paymentProofName: paymentProofName || null,
                items: cartApi.getCart().map((item) => ({
                    id: item.id,
                    contentId: item.contentId || String(item.id || "").replace(/-loai[12]$/i, ""),
                    productId: item.productId || String(item.id).split("-")[0],
                    variantId: item.variantId || "",
                    variantLabel: item.variantLabel || "",
                    quantity: item.quantity
                }))
            };
        }

        async function submitOrder(paymentMethod) {
            if (!validatePayment() || isSubmitting) {
                return null;
            }

            if (!currentOrderCode) {
                currentOrderCode = generateOrderCode();
                if (orderCodeInline) {
                    orderCodeInline.textContent = currentOrderCode;
                }
            }

            isSubmitting = true;

            try {
                const response = await fetch("/api/orders", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Accept: "application/json"
                    },
                    body: JSON.stringify(buildOrderPayload(paymentMethod))
                });
                const data = await response.json();
                if (!response.ok || !data.success) {
                    let message = data.message;
                    if (!message && Array.isArray(data.detail)) {
                        message = data.detail.map((entry) => entry.msg).join(", ");
                    }
                    throw new Error(message || "Không thể ghi nhận đơn hàng");
                }
                return data;
            } catch (error) {
                alert(error.message || "Có lỗi xảy ra khi gửi đơn hàng");
                return null;
            } finally {
                isSubmitting = false;
            }
        }

        function generateOrderCode() {
            const now = new Date();
            const y = String(now.getFullYear()).slice(-2);
            const m = String(now.getMonth() + 1).padStart(2, "0");
            const d = String(now.getDate()).padStart(2, "0");
            const suffix = String(Math.floor(Math.random() * 9000) + 1000);
            return `ORC-${y}${m}${d}-${suffix}`;
        }

        document.getElementById("goToCheckoutBtn")?.addEventListener("click", () => {
            if (cartApi.getCart().length === 0) {
                return;
            }
            setStep(2);
        });

        document.getElementById("backToCartBtn")?.addEventListener("click", () => setStep(1));

        backToFormBtn?.addEventListener("click", () => {
            showPaymentSection(false);
            setStep(2);
            checkoutForm.scrollIntoView({ behavior: "smooth", block: "start" });
        });

        document.getElementById("confirmCheckoutBtn")?.addEventListener("click", () => {
            if (!validateCustomerForm()) {
                return;
            }
            setStep(3);
        });

        paymentProofInput?.addEventListener("change", handlePaymentProofChange);
        paymentProofRemove?.addEventListener("click", clearPaymentProof);

        confirmPaidBtn?.addEventListener("click", async () => {
            const purchaseItems = cartApi.getCart().map((item) => ({ ...item }));
            const purchaseValue = cartApi.getCartTotal();
            const purchaseOrderCode = currentOrderCode;
            const orderResult = await submitOrder("BANK_TRANSFER");
            if (!orderResult) {
                return;
            }
            if (window.KingnestPixel) {
                window.KingnestPixel.trackPurchase(
                    purchaseItems,
                    orderResult.total != null ? orderResult.total : purchaseValue,
                    orderResult.orderCode || purchaseOrderCode
                );
            }
            cartApi.clearCart();
            showOrderSuccess();
        });

        cartItemsBox?.addEventListener("click", (event) => {
            const minus = event.target.closest("[data-qty-action='minus']");
            const plus = event.target.closest("[data-qty-action='plus']");
            const removeBtn = event.target.closest("[data-remove-id]");

            if (minus) {
                const item = cartApi.getCart().find((entry) => entry.id === minus.dataset.id);
                if (item) {
                    cartApi.updateQuantity(item.id, item.quantity - 1);
                    renderAll();
                }
            }

            if (plus) {
                const item = cartApi.getCart().find((entry) => entry.id === plus.dataset.id);
                if (item) {
                    cartApi.updateQuantity(item.id, item.quantity + 1);
                    renderAll();
                }
            }

            if (removeBtn) {
                cartApi.removeFromCart(removeBtn.dataset.removeId);
                renderAll();
                if (cartApi.getCart().length === 0) {
                    setStep(1);
                }
            }
        });

        renderAll();

        const hydratedFromServer = hydrateCheckoutFromServer();
        if (hydratedFromServer) {
            renderAll();
            const initialStep = getStepFromUrl();
            if (initialStep === 3 && validateCustomerForm()) {
                setStep(3);
            } else {
                setStep(initialStep >= 2 ? 2 : 1);
            }
            return;
        }

        loadCheckoutFromUrl().finally(() => {
            renderAll();

            const initialStep = getStepFromUrl();
            if (initialStep === 3 && validateCustomerForm()) {
                setStep(3);
            } else {
                setStep(initialStep >= 2 ? 2 : 1);
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initCartPage);
    } else {
        initCartPage();
    }
})();
