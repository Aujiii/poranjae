// Small JSON-file store. Fine for a two-house property; move to a real
// database (Postgres, Supabase…) if you run more than one server process.
import fs from "node:fs";
import path from "node:path";

export function fileDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = { bookings: [], holds: [], blocks: {}, external: {} };
  if (fs.existsSync(file)) data = { ...data, ...JSON.parse(fs.readFileSync(file, "utf8")) };
  return {
    data,
    save() {
      const tmp = file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, file); // atomic replace
    }
  };
}

export function memoryDb() {
  const data = { bookings: [], holds: [], blocks: {}, external: {} };
  return { data, save() {} };
}
