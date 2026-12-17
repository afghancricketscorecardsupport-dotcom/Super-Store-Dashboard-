# Super Store Dashboard — Project Audit & Architecture

**Updated:** 2026-12-17  
**Repository:** afghancricketscorecardsupport-dotcom/Super-Store-Dashboard-  
**Default branch:** main

## Verified state
The repository initially contained only a README. A React + TypeScript + Vite dashboard starter and this audit have since been committed. Build and browser tests have not yet been run.

## Confirmed product decision: single-owner system
The system is controlled by **one owner/operator only**. Do not build multi-user administration, staff accounts, role-based access control (RBAC), permission matrices, invitations, or team management.

The dashboard should provide one secure owner sign-in and one owner workspace. Authentication protects the owner's data; it is not a multi-role system. Keep the account-recovery and session-security design simple but secure.

## Dashboard direction
- React + TypeScript + Vite.
- Responsive web dashboard with accessible forms, tables, dialogs and navigation.
- Ten languages: Pashto, Dari, English, Arabic, Urdu, Persian, Turkish, French, German, Spanish; complete RTL/LTR support.
- Typed API client based on the backend OpenAPI contract.
- Installable PWA and offline-capable workflows where safe.
- No staff/role/permission screens.

## Main modules
1. Owner sign-in, account security and store settings
2. Overview and business KPIs
3. Products, categories, barcodes and prices
4. POS checkout, receipts, discounts and returns
5. Inventory, stock movements and adjustments
6. Purchases, suppliers and receiving
7. Customers, credit balances and payments
8. Cash register, expenses and closing
9. Accounting summaries and reports
10. Backup, sync, language and application settings

## Cross-repository contract
Use a versioned API. Define DTOs, validation errors, pagination, currency/decimal representation, date/time conventions, idempotency keys and the single-owner identity model. Every business record belongs to the one owner's store/workspace; avoid unnecessary multi-tenant/team abstractions.

## Quality gates
- TypeScript strict mode and linting
- Unit, integration and end-to-end tests for sales, refunds, stock receipt and cash closing
- RTL/LTR and all ten locale smoke tests
- No secrets in client bundles
- Production build and API compatibility checks
- Secure owner authentication and audit trail for important financial changes

## Next steps
1. Implement single-owner authentication.
2. Complete product, inventory, POS, purchasing and finance API integrations.
3. Add localization and offline sync.
4. Run tests and deploy only after security and production checks.

## Limitations
This document records the intended architecture and verified starter state. It does not claim that modules are implemented, tested or deployed.
