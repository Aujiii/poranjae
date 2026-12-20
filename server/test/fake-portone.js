// Stand-in for PortOne's PaymentClient, for tests only.
export function fakePortOne() {
  const payments = new Map();
  const cancels = [];
  return {
    payments, cancels,
    /** Simulate the guest completing payment in PortOne's window. */
    pay(paymentId, { amount, currency = "KRW", status = "PAID" }) {
      payments.set(paymentId, { id: paymentId, status, amount: { total: amount, cancelled: 0 }, currency, paidAt: new Date().toISOString(), receiptUrl: "https://receipt.example/" + paymentId });
    },
    async getPayment({ paymentId }) {
      const p = payments.get(paymentId);
      if (!p) return { id: paymentId, status: "READY", amount: { total: 0 }, currency: "KRW" };
      return structuredClone(p);
    },
    async cancelPayment({ paymentId, amount, reason, currentCancellableAmount }) {
      const p = payments.get(paymentId);
      if (!p) throw new Error("no such payment");
      const left = p.amount.total - p.amount.cancelled;
      if (currentCancellableAmount !== undefined && currentCancellableAmount !== left) throw new Error("cancellable amount mismatch");
      const amt = amount ?? left;
      if (amt > left) throw new Error("over-refund");
      p.amount.cancelled += amt;
      p.status = p.amount.cancelled === p.amount.total ? "CANCELLED" : "PARTIAL_CANCELLED";
      cancels.push({ paymentId, amount: amt, reason });
      return { cancellation: { status: "SUCCEEDED", totalAmount: amt } };
    }
  };
}
