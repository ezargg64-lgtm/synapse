#!/usr/bin/env node
// Usage: node scripts/hash-password.mjs 'your-password'
// Prints a value for OWNER_PASSWORD_HASH in the format scrypt:<saltHex>:<hashHex>.
// Must stay in sync with hashPassword() in lib/auth.ts.
import { randomBytes, scrypt } from "node:crypto";

const password = process.argv[2];
if (!password) {
  console.error("Usage: node scripts/hash-password.mjs '<password>'");
  process.exit(1);
}

const salt = randomBytes(16);
scrypt(password, salt, 64, (err, hash) => {
  if (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(`scrypt:${salt.toString("hex")}:${hash.toString("hex")}`);
});
