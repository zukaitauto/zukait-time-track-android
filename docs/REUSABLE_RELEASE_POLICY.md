# Reusable release policy

Owner direction, 2026-11-30: develop, automated verification, publish coordinated Android and PC, live owner testing, fix and repeat.

Routine client-only changes may use post-publication manual acceptance after explicit owner publication approval. Record unperformed manual checks as NOT_PERFORMED, never passed. Unknown or business-logic changes require review; backend, authentication, financial, employee time, data integrity and release-control changes require extended acceptance. No automatic database modification or additional Supabase costs.

Each release must pin an immutable source commit and a monotonically increasing version, verify exact-source required CI runs, signed APK package/certificate/digest, and preserve the previous stable release. Publish both clients through coordinated verification; do not advance updater metadata until public assets match. Fail closed on missing evidence or source drift. Never overwrite existing tags or signed release assets.

Publication credentials must have explicitly authorized release-tag creation permission; no credential escalation or secret exposure. A new workflow must be verified separately before adoption. V431 remains the first intended release, using its already verified signed candidate only if source and publication-control provenance remain valid.
