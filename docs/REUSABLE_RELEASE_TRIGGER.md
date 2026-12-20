# Protected Android and Web releases

## Release policy setup

After reviewing a release-engineering change, set the protected `github-pages` environment variable `ZUKAIT_RELEASE_POLICY_COMMIT` to its full commit SHA on `architecture-v2`. Keep the existing environment reviewers, `ZUKAIT_AUTHORIZED_RELEASE_OWNER`, and publication credentials. Update the policy SHA only when reviewing changes to `.github/` or `scripts/`. Regular app releases reuse the same SHA.

## Release a candidate

1. Merge application changes and set the Android version. A source push on `architecture-v2` starts all eight required workflows. Approval and updater metadata pushes do not start another build. The signed workflow records the candidate SHA, package, version, certificate, and signed artifact.
2. Record the exact candidate commit, eight successful workflow run IDs, signed artifact ID and digest, and the previous published release in `release-manifest.json`. The preflight checks these against GitHub. A successful run from a different commit provides no evidence for this release.
3. Record the owner's explicit approval and acceptance results in the manifest. Record an authorized manual deferral as `DEFERRED_BY_OWNER_NOT_PERFORMED` with `passed: false` and bind it to the exact candidate and signed run. Commit only `release-manifest.json` after signing. Application or test changes require a fresh candidate.
4. In GitHub Actions, open **Publish Approved Signed APK** and run **coordinated-release** on `architecture-v2`. The protected job verifies the live baseline, policy, approval, eight runs, APK archive, package, version and signer. It builds the Web deployment from the signed candidate SHA. Backend changes require their own reviewed policy and live readback. V451 uses a dedicated verifier for the Manager Full Edit receipt migrations and the deployed Job Card cancellation API; the client-only path disallows backend changes.
5. Check the workflow's final public verification. It checks the Pages asset manifest, signed APK download, and Android updater metadata. Treat a failed or interrupted workflow as an incomplete publication and reconcile the public state before another release.

Changing the version requires candidate and approval metadata. The protected workflow is shared across versions.
