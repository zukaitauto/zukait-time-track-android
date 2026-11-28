# V427 release readiness

- Candidate includes PRs 161 and 162 integrated via PR 163. Prior integrated source 1cfa0d063bc6c142a4934e5c2134f2eafc20f945: all eight PR workflows succeeded.
- Version code 390 / V427. Public latest-version.json remains V426 until coordinated publication.
- Staff approval disabled, no inherited V426 waiver. Exact-source signed and regression builds plus browser/device and production verification still required.
- Database deployment order: Customer Visit Directory, Customer Master Identity Foundation, Customer Master Ownership, Vehicle Master History. Validate SQL transaction ordering, permissions and live schema drift before any deployment. Only additive staged functions and tables; no historical backfill or ownership reassignment in this release. Existing unlinked historical and Mechanical jobs are not inferred by plate.
- QA transaction checks passed for same-plate identity isolation and history filters; complete authenticated QA Edge integration and live acceptance remain outstanding.
- Do not drop new customer/ownership data to roll back an activated release. Roll back Edge/client routing first; retain tables/receipts and audit history. Before live DDL, confirm backup/recovery, resource health, no workshop disruption and role restrictions. No production action authorized by this preparation commit.

- PR #164 adds staff full Job Card detail corrections prior to delivery. Stage STAFF_PRE_DELIVERY_FULL_EDIT.sql after the master functions. Legacy and compact linked/direct QA saves and delivery denial passed under service_role; compact QA required a temporary production-equivalent projection helper, rolled back. Full source regression, authenticated acceptance and signed APK still pending.
