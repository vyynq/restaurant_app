# 0011 — Kubernetes platform: zero trust, signed images, GitOps, secrets store

**Status**: Accepted · **Date**: 2026-11-30 · Builds on 0009 and 0010

## Context

Satellite services (0010) need an orchestrator to enforce what the code cannot: that the
sandbox has no route out, that only the worker may call it, that only our images run, that
secrets never live in Git. The target is a single free VM (Oracle Always Free, 4 Arm cores,
24 GB), so the platform must fit one node.

## Decision

- **k3s** on the VM (k3d locally, kind in CI), manifests with Kustomize: `base`, components
  (`in-cluster-postgres`, `mesh`, `external-secrets`, `observability`), overlays (`dev`,
  `dev-mesh`, `prod`).
- **Isolation in layers**, each tested on its own: Pod Security `restricted`, default-deny
  NetworkPolicies, Linkerd mTLS with identity-based AuthorizationPolicies.
- **Admission**: Kyverno verifies cosign keyless signatures (identity: this repository's CI
  workflow on main) and pins digests; other registries are refused. Postgres is re-published
  through our pipeline (scanned, `gosu` removed, signed) so the rule has no exception.
- **GitOps**: Argo CD with an AppProject that whitelists namespaced kinds and excludes
  Secrets. CI promotes a commit to `overlays/prod` only after both cluster test jobs passed.
- **Secrets**: OpenBao + External Secrets. Values are generated inside OpenBao; External
  Secrets reads with a Kubernetes-auth role limited to `secret/copilote/*` (read only);
  every read is audited. Root token revoked after bootstrap.
- **Runtime**: Falco with application-specific rules, alerts into the security event log.
- **Third-party installers pinned by SHA-256** in the scripts.

## Alternatives considered

- **Docker Compose on the VM**: no NetworkPolicies, no admission control, no identity
  between containers. Simpler, but none of the guarantees above could be enforced.
- **Istio**: richer, heavier (memory, complexity) for 5 workloads. Linkerd's Rust proxy is
  lighter and its policy model is enough.
- **Sealed Secrets / SOPS**: encrypted secrets in Git. Simpler, but no audit of reads, no
  dynamic generation, and the decryption key becomes the new crown jewel.
- **Managed Kubernetes**: not free at this scale.

## Consequences

- More moving parts: the CI runs the whole stack twice (plain and meshed) plus a
  production rehearsal, ~10 minutes.
- OpenBao unseal: one key share in development; production must use KMS auto-unseal.
- Telemetry is the one flow every pod may open (to the collector only).
