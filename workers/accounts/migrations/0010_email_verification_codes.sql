CREATE TABLE IF NOT EXISTS account_email_otps (
  firebase_uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS account_verified_emails (
  firebase_uid TEXT NOT NULL,
  email TEXT NOT NULL,
  verified_at INTEGER NOT NULL,
  PRIMARY KEY (firebase_uid, email)
);
