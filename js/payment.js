/* ==========================================================
   Payment adapter
   ----------------------------------------------------------
   The booking page only calls Payment.charge(...) and
   Payment.refund(...). Switch providers in js/config.js.

   "demo"  Simulates a successful payment. Nothing is charged.
           Use this while designing / testing.

   "toss"  Toss Payments hosted payment window (cards, KakaoPay,
           NaverPay, Toss Pay — Korean & foreign cards).
           Card data never touches this site. A payment is only
           final once YOUR SERVER calls Toss's confirm API with the
           secret key — see README "Going live with payments".
           NOT TESTED against a live Toss account: treat as a
           starting point and verify against Toss's current docs.
   ========================================================== */
(function () {
  const { C } = window.PJ;
  const PENDING_KEY = "poranjae.pendingPayment";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const demo = {
    async charge({ amount, method }) {
      await wait(1600);
      return {
        status: "paid", provider: "demo", method, amount,
        transactionId: "DEMO-" + Date.now().toString(36).toUpperCase(),
        paidAt: new Date().toISOString()
      };
    },
    async refund({ amount }) {
      await wait(900);
      return { ok: true, amount, refundedAt: new Date().toISOString() };
    }
  };

  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) return res();
      const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Could not load payment window."));
      document.head.append(s);
    });
  }

  const toss = {
    /* Redirects away to Toss. On return, booking.js calls completeRedirect(). */
    async charge({ amount, method, orderId, orderName, customer, draft }) {
      const cfg = C.payment.toss;
      if (!cfg.clientKey) throw new Error("Toss client key is not set in js/config.js.");
      await loadScript("https://js.tosspayments.com/v2/standard");
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ orderId, amount, method, draft }));
      const tp = window.TossPayments(cfg.clientKey);
      const payment = tp.payment({ customerKey: window.TossPayments.ANONYMOUS });
      const methodMap = { card: "CARD", kakaopay: "CARD", naverpay: "CARD", tosspay: "CARD" };
      const easyPay = { kakaopay: "KAKAOPAY", naverpay: "NAVERPAY", tosspay: "TOSSPAY" }[method];
      const base = location.origin + location.pathname.replace(/[^/]*$/, "");
      await payment.requestPayment({
        method: methodMap[method] || "CARD",
        amount: { currency: "KRW", value: amount },
        orderId, orderName,
        successUrl: base + cfg.successPath,
        failUrl: base + cfg.failPath,
        customerEmail: customer.email,
        customerName: customer.name,
        customerMobilePhone: customer.phone ? customer.phone.replace(/\D/g, "") : undefined,
        card: easyPay ? { flowMode: "DIRECT", easyPay } : undefined
      });
      return new Promise(() => {}); // page navigates away
    },

    /* Called on booking.html?pay=success&paymentKey=..&orderId=..&amount=.. */
    async completeRedirect(params) {
      const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
      if (!pending || pending.orderId !== params.get("orderId")) throw new Error("Payment session not found.");
      if (Number(params.get("amount")) !== pending.amount) throw new Error("Payment amount mismatch.");
      const r = await fetch(C.payment.toss.confirmEndpoint || "/api/payments/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentKey: params.get("paymentKey"), orderId: pending.orderId, amount: pending.amount })
      });
      if (!r.ok) throw new Error("Your payment could not be confirmed. You have not been charged.");
      sessionStorage.removeItem(PENDING_KEY);
      return {
        draft: pending.draft,
        payment: { status: "paid", provider: "toss", method: pending.method, amount: pending.amount, transactionId: params.get("paymentKey"), paidAt: new Date().toISOString() }
      };
    },

    async refund() {
      // Refunds must be issued from your server (Toss cancel API + secret key).
      throw new Error("Refunds are handled by the host. We'll email you once it's processed.");
    }
  };

  const providers = { demo, toss };
  window.PJ.Payment = {
    get provider() { return C.payment.provider; },
    get isDemo() { return C.payment.provider === "demo"; },
    charge(args) { return providers[C.payment.provider].charge(args); },
    refund(args) { return providers[C.payment.provider].refund(args); },
    completeRedirect(params) { return providers[C.payment.provider].completeRedirect?.(params); }
  };
})();
