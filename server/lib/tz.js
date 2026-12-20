// Dates (check-in, "today", refund windows) are Seoul dates. Must be
// imported before anything else creates a Date.
process.env.TZ = process.env.TZ || "Asia/Seoul";
