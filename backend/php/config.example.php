<?php
/**
 * RESQ backend configuration — TEMPLATE.
 *
 * Copy this file to `config.php` (same folder) and fill in the values
 * below, then upload `config.php` to your server. `config.php` itself is
 * git-ignored on purpose so your real database password and SMS API key
 * never end up in version control — this example file is the only one
 * that gets committed.
 */

// --- Database (cPanel > MySQL Databases) --------------------------------
define('DB_HOST', 'localhost');
define('DB_NAME', 'truszed1_sos');
define('DB_USER', 'truszed1_adyems');
define('DB_PASS', 'CHANGE_ME');           // <-- the MySQL password for truszed1_adyems

// --- eBulkSMS (https://www.ebulksms.com) ---------------------------------
define('EBULKSMS_USERNAME', 'CHANGE_ME'); // <-- your eBulkSMS login username (not your display name)
define('EBULKSMS_APIKEY', 'CHANGE_ME');   // <-- your eBulkSMS API key
define('EBULKSMS_SENDER', 'RESQ');        // <-- max 11 characters; must be an approved sender ID on your account

// Which SMS provider sends OTPs and SOS fallbacks: 'termii' or 'ebulksms'.
// If it fails and the other one is configured too, that one is tried next.
define('SMS_PROVIDER', 'ebulksms');      // switch to 'termii' once that account is set up
define('TERMII_API_KEY', 'CHANGE_ME');   // <-- Termii dashboard > API settings
define('TERMII_SENDER_ID', 'RESQ');      // <-- an APPROVED sender ID on your Termii account (3-11 chars)
define('TERMII_BASE_URL', 'https://v3.api.termii.com'); // <-- use the base URL shown in your Termii dashboard
define('TERMII_CHANNEL', 'dnd');         // 'dnd' reaches DND numbers 24/7; ask Termii support to enable it
define('DEFAULT_COUNTRY_CODE', '234');    // used to expand a leading "0" on a phone number, e.g. 0801... -> 234801...

// --- One-time passcodes ---------------------------------------------------
define('OTP_LENGTH', 6);
define('OTP_TTL_MINUTES', 10);
define('OTP_MAX_ATTEMPTS', 5);
define('OTP_RESEND_COOLDOWN_SECONDS', 30);

// --- Sessions ---------------------------------------------------------------
define('AUTH_TOKEN_TTL_DAYS', 365); // long-lived; the app holds onto this and only re-verifies if it's cleared

// --- Admin dashboard owner account ------------------------------------------
// The first time anyone signs in at /admin/, the owner account is created from
// these two values, so there's no separate setup step. They live here (and not
// in any committed file) because this file is git-ignored — a password written
// into tracked source would end up in your GitHub history.
//
// Changing the password later from inside the dashboard wins: this only ever
// runs when NO admin account exists at all.
define('ADMIN_SEED_USERNAME', 'CHANGE_ME'); // <-- your admin login (a plain username or an email)
define('ADMIN_SEED_PASSWORD', 'CHANGE_ME'); // <-- at least 8 characters
define('ADMIN_SEED_NAME', '');              // optional display name

// A random string used to hash OTPs and session tokens at rest. Generate one
// value and never change it again once real users exist — changing it
// invalidates every stored session and any in-flight OTP.
define('APP_SECRET', 'CHANGE_ME_TO_A_LONG_RANDOM_STRING');
