---
title: Terms of Service
version: "2.0"
effectiveDate: "2026-12-31"
lastUpdated: "2026-12-31"
summaryOfChanges: "Updated for panino.sh / app.panino.sh / docs.panino.sh domain split, Shared Spaces, opt-in Add-ons (AI/MCP, GitHub Backup, Odoo), native iOS app, and voluntary Patreon donations."
---

# Terms of Service

**Effective Date:** 2026-12-31 · **Version:** 2.0

## 1. Introduction

Welcome to **Panino**, a free and open-source Markdown note and document management application. These Terms of Service govern your use of the public hosted service across **`panino.sh`**, **`app.panino.sh`**, **`docs.panino.sh`**, and the official **Panino for iOS / iPadOS** app when connected to the hosted service.

By creating an account or using the hosted service, you agree to these Terms. If you do not agree, stop using the hosted service (you may still self-host Panino under its open-source license).

## 2. Provider, License & Donations

- **Operator:** Panino is operated by Kris Camilleri in Malta (EU).
- **Open Source License:** Panino is distributed under the [GNU AGPL-3.0 license](https://www.gnu.org/licenses/agpl-3.0.en.html).
- **Repository:** [https://github.com/kriscamilleri/panino](https://github.com/kriscamilleri/panino)
- **No Premium Tier & Donations:** Every feature of Panino is available without a paid tier or subscription. Development and hosting of the public instance are supported entirely by voluntary donations (including via [Patreon](https://patreon.com/panino)). Donations are voluntary and non-refundable, and do not create a commercial service-level agreement (SLA) or dedicated support contract.
- **Contact:** For legal, privacy, or compliance inquiries, email `privacy@panino.sh` or open a GitHub issue on the repository with `COMPLIANCE` in the title.

## 3. Accounts, Local-First Storage & Sync

- **Local-First Architecture:** Panino stores your documents primarily on your own device (in a local SQLite database in your browser or native iOS app) and synchronizes changes with dedicated per-user and per-space SQLite databases on our server when you are signed in and online.
- **Transport & Server Isolation:** Data in transit is encrypted with TLS (HTTPS / WSS). On the server, each personal library and each Shared Space resides in its own separate SQLite database file.
- **Backups & Your Responsibility:** While we take operational database backups for server disaster recovery, those backups are not guaranteed for individual data recovery and may not cover personal image uploads. You remain responsible for keeping your own backups using Panino's built-in export tools (Markdown ZIP, Panino JSON, raw SQLite export) or the optional GitHub Backup add-on.
- **Data Retention:** We do not guarantee indefinite availability or retention on the public hosted instance. Accounts that violate these Terms or remain abandoned may be suspended or removed.

## 4. Shared Spaces & Collaboration

- **Isolated Space Databases:** When you create or join a Shared Space, documents in that space sync to all active space members. Your personal workspace remains separate from Shared Spaces.
- **Member Access & Offline Copies:** Space owners may invite or remove editors and revoke pending invitations. Removing a member or revoking access immediately stops future server synchronization, **but local copies already synchronized to a former member's device cannot be remotely recalled or deleted**.
- **Responsibility for Shared Content:** Only invite people you trust to Shared Spaces, and ensure you have the right to share any text or images placed inside a space.

## 5. Optional Add-Ons & Third-Party Services

Panino offers opt-in add-ons that remain disabled until you switch them on in Settings:

- **AI Assistants (MCP & API Keys):** When you enable the AI agents add-on and authorize an external AI client (such as Claude, ChatGPT, or Cursor) or issue an API key, requested document content is transmitted to that third-party service under their own terms and privacy policies. You are responsible for reviewing scopes and revoking keys or connected apps you no longer use.
- **GitHub Backup:** Connecting GitHub stores an encrypted OAuth token so Panino can push document, folder, and image snapshots to a GitHub repository you choose.
- **Odoo Integration:** Connecting Odoo stores encrypted credentials so Panino can publish Knowledge articles, attach PDFs, and query sales order data from your designated Odoo server.

We are not responsible for the availability, security, or policies of third-party services you choose to connect.

## 6. Acceptable Use

- **Lawful Use Only:** You must comply with all applicable EU, Maltese, and local laws.
- **Prohibited Content & Conduct:** You may not use Panino to store or distribute illegal, abusive, infringing, harassing, or fraudulent content, attempt to bypass rate limits or security boundaries, or abuse public hosting resources (such as automated bulk PDF rendering or non-document file hosting).

## 7. Privacy & GDPR

Our collection and handling of personal data are described in our [Privacy Policy](https://panino.sh/privacy), which forms part of these Terms.

## 8. Disclaimer of Warranties & Limitation of Liability

- **Provided "As Is":** Panino and the public hosted instance are provided "as is" and "as available", without warranties of any kind, express or implied.
- **Your Responsibility:** You use the hosted service at your own risk and are solely responsible for the content you create, upload, share, or export.
- **Limitation of Liability:** To the maximum extent permitted by EU and Maltese law, the operator is not liable for indirect, incidental, or consequential damages, data loss, or service interruption.

## 9. Changes & Termination

- **Updates:** We may update these Terms from time to time. Material changes will be dated here and noted in the repository changelog. Continued use of the hosted service after updates take effect constitutes acceptance.
- **Termination:** We may suspend or terminate access to the public hosted instance for violations of these Terms, abuse, or legal compliance. You may export your data and delete your account at any time.

## Change Log

- **2026-12-31 (v2.0):** Added coverage for `panino.sh` / `app.panino.sh` / `docs.panino.sh`, Shared Spaces & offline copy notice, opt-in Add-ons (AI/MCP, GitHub Backup, Odoo), native iOS app, voluntary Patreon donations, updated repository URL, and dedicated Privacy Policy reference.
- **2025-07-28 (v1.0):** Initial Terms of Service for the public hosted instance.
