/* ==========================================================
   Poranjae — site configuration
   Edit prices, fees, policies and payment settings here.
   All amounts are in KRW (whole won).
   ========================================================== */
window.PORANJAE_CONFIG = {
  currency: "KRW",
  locale: "en-US",

  // Languages offered in the top bar. Translations live in js/i18n-ko.js.
  languages: [
    { code: "en", label: "English", short: "EN", locale: "en-US" },
    { code: "ko", label: "한국어", short: "한", locale: "ko-KR" }
  ],
  // Currencies guests can view prices in (menu → Currency). Display only:
  // guests are always charged in KRW. rate = Korean won per 1 unit.
  // Placeholder rates — update them now and then.
  displayCurrencies: {
    KRW: { symbol: "₩", rate: 1 },
    USD: { symbol: "$", rate: 1400 },
    EUR: { symbol: "€", rate: 1500 },
    JPY: { symbol: "¥", rate: 9.4 },
    CNY: { symbol: "¥", rate: 195 }
  },
  timezone: "Asia/Seoul",

  checkInTime: "15:00",
  checkOutTime: "11:00",

  // How far ahead guests can book (months from the current month)
  bookingWindowMonths: 12,

  // Background photos for the slideshow. Files live in assets/photos/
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
    "assets/photos/slide-8.jpg",
    "assets/photos/slide-9.jpg"
  ],
  slideIntervalMs: 8000,

  // Gallery page, organised by space. Add photos to assets/gallery/ (or
  // reuse assets/photos/) and list them under their room. Sections with no
  // photos stay hidden until you add some. Captions are optional and are
  // translated in js/i18n-ko.js. The homepage "Explore the house" strip
  // shows the photos marked featured: true (or the first eight).
  gallery: {
    spaces: [
      { id: "entrance", title: "Entrance", photos: [
        { src: "assets/photos/slide-9.jpg", caption: "Rooftops and the entry court", featured: true },
        { src: "assets/photos/slide-3.jpg", caption: "The hallway, opening onto the courtyard", featured: true }
      ] },
      { id: "study", title: "Study & sofa room", photos: [] },
      { id: "kitchen", title: "Kitchen & dining", photos: [] },
      { id: "bedroom-1", title: "First-floor bedroom", photos: [] },
      { id: "bath-1", title: "Bathroom 1", photos: [] },
      { id: "bedroom-2", title: "Second-floor bedroom", photos: [] },
      { id: "bath-2", title: "Bathroom 2", photos: [] },
      { id: "jacuzzi", title: "Jacuzzi", photos: [] },
      { id: "sarangbang", title: "Sarangbang", photos: [] },
      { id: "bath-3", title: "Bathroom 3", photos: [] },
      { id: "courtyard", title: "Courtyard", photos: [
        { src: "assets/photos/slide-7.jpg", caption: "The main hall, under the signboard", featured: true },
        { src: "assets/photos/slide-6.jpg", caption: "The courtyard garden", featured: true },
        { src: "assets/photos/slide-4.jpg", caption: "Timber, eaves and lattice windows", featured: true }
      ] }
    ],
    details: [
      { id: "lamps", title: "Lamps & light", photos: [] },
      { id: "hanji", title: "Hanji", photos: [
        { src: "assets/photos/slide-8.jpg", caption: "Maple leaves pressed into hanji", featured: true }
      ] },
      { id: "joinery", title: "Wooden joinery", photos: [] },
      { id: "giwa", title: "Giwa & stone", photos: [
        { src: "assets/photos/slide-1.jpg", caption: "Giwa tiles on the courtyard wall", featured: true }
      ] },
      { id: "craft", title: "Ironwork & other details", photos: [
        { src: "assets/photos/slide-5.jpg", caption: "抱卵齋, the house's name board", featured: true },
        { src: "assets/photos/slide-2.jpg", caption: "Iron door rings" }
      ] }
    ]
  },

  // Shuttle service, booked with the stay or added later from Manage
  // Reservation. Priced per ride: arrival pickup, departure drop-off, or both.
  shuttle: {
    enabled: true,
    pricePerRide: 95000,
    // Guests can add, change or remove rides online until this many days
    // before check-in. After that they contact you.
    changeCutoffDays: 2
  },

  // Guest reviews on the homepage. Reviews left on this website are added
  // and approved on the host page. Copy Airbnb and Google reviews here (or
  // add them on the host page once the booking server is live).
  reviews: {
    airbnbUrl: "",                          // your Airbnb listing link
    googleUrl: "https://maps.app.goo.gl/4vPDwSEmPzW6wHfr7",
    items: [
      // { source: "airbnb", name: "Sarah", from: "London", date: "2027-03", rating: 5, text: "…" },
      // { source: "google", name: "Minji", date: "2027-04", rating: 5, text: "…", lang: "ko" }
    ]
  },

  // Homepage slideshow: always open with this photo, then show the rest in a
  // random order (a new order on every visit). Set slideFirst to null to
  // shuffle all of them, or slideShuffle to false to keep the list order.
  slideFirst: "assets/photos/slide-5.jpg",
  slideShuffle: true,

  properties: {
    "34": {
      id: "34",
      name: "Poranjae 34",
      status: "open",               // "open" | "coming-soon"
      lead: "A spacious premium Hanok from 1934 restored with care and love in 2026 using traditional methods and materials.",
      bedrooms: 3,
      bathrooms: 3,
      sizeSqm: 130,
      maxGuests: 8,                 // absolute maximum (infants not counted)
      baseGuests: 6,                // guests included in the nightly rate; 7–8 pay extraGuestFee
      extraGuestFee: 30000,         // per extra guest, per night
      minNights: 2,
      maxNights: 28,
      nightly: 450000,              // Sun–Thu nights
      weekendNightly: 520000,       // Fri & Sat nights
      cleaningFee: 80000,           // once per stay
      weeklyDiscount: 0.10,         // 7+ nights
      photo: "assets/photos/slide-7.jpg",
      // Nights the host has closed (YYYY-MM-DD). The host page adds to this
      // in the browser; list permanent closures here.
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
  // provider: "demo"    -> simulated payments, no server needed, nothing charged
  //           "portone" -> real payments through PortOne V2. Requires the Node
  //                        server in /server (it verifies every payment).
  payment: {
    provider: "demo",
    portone: {
      // From the PortOne console (admin.portone.io): Store ID and one
      // channel key per payment provider contract. Store ID and channel
      // keys are public; the API secret lives only on the server.
      storeId: "",
      channels: {
        // Korean cards, KakaoPay, NaverPay, Toss Pay via Toss Payments
        domestic: { enabled: true, channelKey: "", currency: "KRW", locale: "KO_KR" },
        // Foreign cards (Visa, Mastercard, JCB, Amex, UnionPay) via Eximbay.
        // Confirm the settlement currency in your Eximbay contract.
        international: { enabled: true, channelKey: "", currency: "KRW", locale: "EN_US" },
        // PayPal does not take KRW, so PayPal charges are made in USD at the
        // rate below. Update it regularly, or leave PayPal off.
        paypal: { enabled: false, channelKey: "", currency: "USD", locale: "EN_US", krwPerUsd: 1400 }
      }
    }
  },

  // Guests can change dates online up to this many days before check-in.
  changeCutoffDays: 7,

  // Holds a guest's dates while they are in the payment window.
  paymentHoldMinutes: 20,

  contact: {
    email: "poranjae1934@gmail.com",
    phone: "+82 10-0000-0000",       // replace
    address: "Jongno-gu, Seoul",
    mapsUrl: "https://maps.app.goo.gl/4vPDwSEmPzW6wHfr7",
    instagram: { handle: "@poranjae1934", url: "https://www.instagram.com/poranjae1934" }
  },

  // Host page passcode for DEMO mode only (hides the page from casual
  // visitors; not security). With PortOne, the host signs in with the
  // HOST_TOKEN set on the server instead.
  hostPasscode: "poranjae"
};
