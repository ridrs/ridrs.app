<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0181: Workout step trail and row tint

Status: proposed on 2026-12-13

## Context

The left workout list already gives the exact remaining time. Counting lit marks at the top centre competes with reading the riding cue.

## Decision

A tapered stroke makes one clockwise lap per timed step. Only the last 5% brings up the full border. The current row fills behind a single layer of text and keeps its accessible progress value. Both use the current step's power zone, including intensity changes, with neutral blue for an unknown zone. Each plugin follows the workout and activity events and the frame clock independently.

## Consequences

The rider can associate the cue with its step by colour and see time passing by position. Untimed steps have no implied finish. The two panels can run separately. A joint scenario checks their alignment through intensity changes, skips and halts.
