<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0276: Verify a common Rust minimum for both shells and the shared crates

Status: proposed on 2026-12-22.

## Context

The declared compiler versions differed across the shells and libraries. Both locked macOS dependency graphs include Tauri 2.12.5 and related packages requiring Rust 1.90. A newer developer installation concealed the mismatch.

## Decision

Declare Rust 1.90 in both shells and all four shared crates. Keep the two application lockfiles. Standalone library tests have no tracked locks. The [crate resolver policy](../../crates/.cargo/config.toml) asks Cargo to prefer compatible releases when resolving fresh library dependencies.

## Consequences

The [manifest test](../../tests/unit/native-msrv.test.ts) detects declaration drift. Verify the actual floor with Rust 1.90.0 using the [environment recipe](../agents/environment.md#tests), including the locked shell graphs and a release build on Apple Silicon. Recheck it when upgrading dependencies. Cargo's fallback preference cannot supply a compatible release where none exists. The Mac build verifies the companion shell on macOS only.
