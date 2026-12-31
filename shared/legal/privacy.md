---
title: Privacy Policy
version: "1.0"
effectiveDate: "2026-12-31"
lastUpdated: "2026-12-31"
summaryOfChanges: "Initial dedicated Privacy Policy for panino.sh, app.panino.sh, docs.panino.sh, and Panino for iOS/iPadOS."
---

# Privacy Policy

**Effective Date:** 2026-12-31 · **Version:** 1.0

## 1. Who We Are

Panino (`panino.sh`, `app.panino.sh`, `docs.panino.sh`, and the official Panino for iOS / iPadOS app) is operated by **Kris Camilleri** in **Malta (European Union)**, who acts as the Data Controller under the EU General Data Protection Regulation (GDPR).

- **Privacy & GDPR Contact:** `privacy@panino.sh` (or open a GitHub issue at [kriscamilleri/panino](https://github.com/kriscamilleri/panino) with `COMPLIANCE` in the title).

## 2. Zero Tracking & Zero Advertising

- **`panino.sh` and `docs.panino.sh`** do not run advertising trackers, third-party behavioral analytics, or cross-site tracking cookies.
- **`app.panino.sh`** uses only strictly necessary cookies and local browser storage required to keep you signed in, load authenticated images, and store your local offline database.
- **We never sell or rent your personal data or document content.**

## 3. Data We Collect & Lawful Basis

| Data Category | What Is Stored | Purpose & GDPR Lawful Basis |
|---|---|---|
| **Account Information** | Display name, email address, salted password hash, email verification timestamp | Creating and authenticating your account, sending password resets and space invites (**Contract — Art. 6(1)(b)**) |
| **Workspace Content** | Markdown documents, folders, tags, style presets, templates, variables, uploaded images, revision history, Shared Space membership & invitations | Syncing your workspace across devices, rendering PDFs, and enabling Shared Spaces you opt into (**Contract — Art. 6(1)(b)**) |
| **Session & Security Metadata** | Hashed refresh tokens, device user-agent & session timestamps, short-lived IP rate-limit counters and server error logs | Securing sessions, letting you sign out other devices, and preventing abuse (**Legitimate Interest — Art. 6(1)(f)**) |
| **Optional Add-On Credentials** *(only if you enable an add-on)* | Encrypted GitHub or Odoo tokens; SHA-256 hashed AI API keys and OAuth grants | Operating the integrations you explicitly turn on in Settings (**Contract / Consent — Art. 6(1)(a)/(b)**) |

## 4. Local-First Storage & iOS App

- Your documents live locally in SQLite on your device (WebAssembly in the browser; embedded SQLite on iOS/iPadOS) and sync over TLS (HTTPS / WSS) to isolated per-user and per-space SQLite databases on our server.
- On iOS/iPadOS, Spotlight indexing and Share Extension inbox items are processed on-device.

## 5. Sub-Processors & External Services

We rely on a minimal set of infrastructure providers to operate the hosted service:

- **Cloudflare** — Edge CDN hosting for `panino.sh` and `docs.panino.sh`, DNS, and Cloudflare Turnstile bot protection on account sign-up.
- **VPS Hosting Provider** — Hosts the `app.panino.sh` API, WebSocket, and per-user/per-space SQLite storage.
- **Transactional Email (SMTP) Provider** — Delivers account verification, password reset, and Shared Space invitation emails.
- **User-Initiated Third Parties (Optional):** If you choose to donate via **Patreon**, or switch on **GitHub Backup**, **Odoo**, or connect an **AI assistant** (such as Claude, ChatGPT, or Cursor) via MCP/API keys, data you send to those services is governed by their respective privacy policies.

## 6. Data Retention & Deletion

- Account and workspace data are retained while your account remains active.
- Revision history automatically thins snapshots older than 48 hours to one per day (capped at 200 revisions per document; manual milestones are retained within the cap).
- You can export your entire workspace at any time from **Tools → Export** (Markdown ZIP with images, Panino JSON, StackEdit JSON, or raw SQLite).
- To request permanent deletion of your account and personal server data, contact `privacy@panino.sh` (or open a `COMPLIANCE` issue). We fulfill verified deletion requests within 30 days. Note that copies of Shared Space documents already synced to other space members' devices remain on those devices.

## 7. Your Rights Under GDPR

If you are in the European Economic Area (EEA) or UK, you have the right to:

- **Access** the personal data we hold about you (Art. 15)
- **Rectify** inaccurate personal data (Art. 16)
- **Erase** your personal data ("right to be forgotten", Art. 17)
- **Restrict** or **object** to processing (Arts. 18 & 21)
- **Data portability** (Art. 20 — also available self-service via Export)
- **Lodge a complaint** with the Information and Data Protection Commissioner (IDPC) in Malta or your local supervisory authority.

## Change Log

- **2026-12-31 (v1.0):** Initial Privacy Policy published for `panino.sh`, `app.panino.sh`, `docs.panino.sh`, and Panino for iOS/iPadOS.
