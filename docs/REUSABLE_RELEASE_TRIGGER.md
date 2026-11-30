# Reusable release triggering (development only)

The release manifest is the single candidate record. Do not edit workflow code to change a version.

1. Prepare a held manifest with the exact candidate commit, selected workflow IDs, signed artifact ID and digest, previous release identity and pending manual acceptance.
2. Commit it as release-manifest.json on refactor/reusable-release-approval. The read-only preflight workflow automatically validates its structure. Held manifests cannot retrieve the APK or publish.
3. Record explicit owner approval and actual acceptance evidence or explicitly authorized deferral in the manifest. Never record deferred checks as passed.
4. Commit the approved manifest. The same read-only preflight automatically verifies live evidence, candidate safety and signed artifact bytes. Configure ZUKAIT_AUTHORIZED_RELEASE_OWNER separately before an approved preflight; a manifest owner string is not authentication.
5. Inspect the workflow result and exact commit. An approved preflight is not a publication authorization or a production release.
6. Until the production integration is reviewed and activated, the existing protected publication workflow remains the only supported production publisher. Its existing release-request and acceptance checks still apply. From GitHub Actions choose Publish Approved Signed APK, Run workflow, architecture-v2, coordinated-release. Alternatively an authenticated operator with Actions write access may use:
   `gh workflow run publish-approved-release.yml --repo zukaitauto/zukait-time-track-android --ref architecture-v2 -f publication_mode=coordinated-release`
   Do not execute this command for a held candidate, a shadow-only manifest, or an already published version.
7. Confirm the actual release, APK digest and live website separately.

No push-triggered production publication, new publication token, or automatic backend deployment is introduced. The GitHub chat connector currently exposes no workflow-dispatch operation. The production dispatch remains an explicit authenticated action. The owner identity variable is not a substitute for protected environment authorization.
