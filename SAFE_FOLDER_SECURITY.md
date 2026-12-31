# Safe Folder Security Architecture & Honest Threat Model

**Status:** Experimental (located under **Lab — Safe Folder**).

## Cryptographic Design (`src/core/vault/crypto.ts`)

- **Key Derivation:** PBKDF2-SHA-256 with `310,000` iterations and a unique 16-byte cryptographically random salt per wrap.
- **Envelope Encryption:**
  - A random 256-bit **AES-GCM Data Encryption Key (DEK)** encrypts vault contents and metadata.
  - The user's PIN/passphrase derives a **Key Encryption Key (KEK)** that wraps the DEK.
  - A separate random 128-bit **Recovery Key** derives an independent KEK that wraps the same DEK so lost PINs can re-wrap the DEK without re-encrypting every file.
  - **No plaintext PIN, passphrase, or recovery key is ever stored.**
- **Per-Record IV Uniqueness:** Every encryption call generates a fresh 12-byte random IV via `crypto.getRandomValues`.
- **Encrypted Metadata:** File names, MIME types, sizes, and timestamps are JSON-serialized and encrypted with the DEK alongside file blobs.
- **Memory Hygiene:** Raw key byte buffers are zero-filled (`zeroBytes`) immediately after wrapping/unwrapping. Locking clears the runtime `CryptoKey` handle and cancels timers.

## Storage Isolation (`src/core/vault/db.ts`)

Safe Folder uses its own Dexie IndexedDB database named **`rfiles-vault`**, completely separate from the main `rfiles` database. Regular browsing, search, Recent, Favorites, Trash, Storage stats, and `resetDemo()` never read or modify vault records.

## Operational Controls (`src/core/vault/manager.ts`)

- **Failed-Attempt Throttling:** After 5 consecutive failed unlock attempts, exponential backoff lockout (`30s` up to `15m`) is enforced and persisted in vault metadata.
- **Auto-Lock:** Configurable inactivity timeout (`1m`, `5m`, `15m`, `30m`, or tab-hide-only) plus automatic lock on `document.visibilitychange` when hidden.
- **Encrypted Backup & Restore:** Exporting and importing a vault backup requires PIN re-authentication. Backup JSON files remain fully encrypted with the AES-256-GCM DEK and are verified before overwriting local vault data.

## Honest Threat Model

**What Safe Folder protects against:**
- Casual snooping on a shared browser profile when locked.
- Accidental discovery through normal R-FILES browsing, search, or demo resets.
- Offline inspection of raw IndexedDB rows without the PIN or recovery key.

**What Safe Folder CANNOT protect against:**
- Compromised OS, malware, keyloggers, or malicious browser extensions.
- Clearing browser site data/storage (permanently deletes the vault unless you exported an encrypted backup).
- Weak user-chosen PINs against determined offline brute force (use a longer passphrase for stronger security).
- Memory inspection while the vault is actively unlocked.
