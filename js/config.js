/* ==========================================================
   Poranjae — site configuration
   Edit prices, fees, policies and payment settings here.
   All amounts are in KRW (whole won).
   ========================================================== */
window.PORANJAE_CONFIG = {
  currency: "KRW",
  locale: "en-US",
  timezone: "Asia/Seoul",

  checkInTime: "15:00",
  checkOutTime: "11:00",

  // How far ahead guests can book (months from the current month)
  bookingWindowMonths: 12,

  // Background photos for the slideshow. Drop files into assets/photos/
  // using these names (or change the list). Missing files fall back to a
  // warm gradient, so the site still works before photos are added.
  photos: [
    "assets/photos/slide-1.jpg",
    "assets/photos/slide-2.jpg",
    "assets/photos/slide-3.jpg",
    "assets/photos/slide-4.jpg",
    "assets/photos/slide-5.jpg",
    "assets/photos/slide-6.jpg",
    "assets/photos/slide-7.jpg",
    "assets/photos/slide-8.jpg"
  ],
  slideIntervalMs: 6000,

  properties: {
    "34": {
      id: "34",
      name: "Poranjae 34",
      status: "open",               // "open" | "coming-soon"
      lead: "A spacious premium Hanok from 1934 restored with care and love in 2026 using traditional methods and materials.",
      bedrooms: 3,
      bathrooms: 3,
      sizeSqm: 112,
      maxGuests: 6,
      baseGuests: 4,                // guests included in the nightly rate
      extraGuestFee: 30000,         // per extra guest, per night
      minNights: 2,
      maxNights: 28,
      nightly: 450000,              // Sun–Thu nights
      weekendNightly: 520000,       // Fri & Sat nights
      cleaningFee: 80000,           // once per stay
      weeklyDiscount: 0.10,         // 7+ nights
      photo: "assets/photos/slide-1.jpg",
      // Nights the host has closed (YYYY-MM-DD). The host page adds to this
      // in the browser; list permanent closures here.
      blocked: []
    },
    "36": {
      id: "36",
      name: "Poranjae 36",
      status: "coming-soon",
      lead: "Dreaming it. Building it. Almost Ready.",
      bedrooms: null,
      bathrooms: null,
      sizeSqm: null,
      maxGuests: 6,
      baseGuests: 4,
      extraGuestFee: 30000,
      minNights: 2,
      maxNights: 28,
      nightly: 450000,
      weekendNightly: 520000,
      cleaningFee: 80000,
      weeklyDiscount: 0.10,
      photo: "assets/photos/slide-5.jpg",
      blocked: []
    }
  },

  // Prices shown include 10% VAT (Korean consumer pricing convention).
  vatIncludedRate: 0.10,

  // Refund schedule, checked from the top: the first rule whose
  // daysBefore <= days until check-in applies.
  cancellation: [
    { daysBefore: 14, refund: 1.0, label: "Full refund up to 14 days before check-in" },
    { daysBefore: 7,  refund: 0.5, label: "50% refund 7–13 days before check-in" },
    { daysBefore: 0,  refund: 0.0, label: "No refund within 7 days of check-in" }
  ],

  // ---------- Payments ----------
  // provider: "demo"  -> simulated payment, nothing is charged (default)
  //           "toss"  -> Toss Payments hosted payment window (see js/payment.js
  //                      and README — needs a server to confirm payments)
  payment: {
    provider: "demo",
    toss: {
      clientKey: "",               // e.g. "live_ck_..." / "test_ck_..."
      confirmEndpoint: "/api/payments/confirm", // your server route (see README)
      successPath: "booking.html?pay=success",
      failPath: "booking.html?pay=fail"
    }
  },

  contact: {
    email: "stay@poranjae.example",  // replace with the real address
    phone: "+82 10-0000-0000",       // replace
    address: "Jongno-gu, Seoul"
  },

  // Host page passcode. This only hides the page from casual visitors —
  // it is NOT security. Real reservation management needs a server login.
  hostPasscode: "poranjae"
};
