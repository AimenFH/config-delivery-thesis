# 16: Protocol version 4 built

*29 November 2026, milestone 12, part 1*

## Summary

The measurement part of protocol version 4 is built, test first. The hardened
variants are the second part and come next. No campaign ran.

| | Result |
|---|---|
| New file | `protocol/protocol-v4.json`: version 3 plus `observationSecondsAfterInfraUp` 420 and `repeatFailedTriggers` with `intervalSeconds` 5 and `deadlineSeconds` 60 |
| Campaign files | All ten, full and smoke, point to version 4 |
| Runner | S3 ends 420 s after `infraUp`; a trigger that failed in the outage is repeated after `infraUp`; the database pod must be `Ready` before the load; repeats go to Loki as `repeatTrigger` |
| Way C | `readyCheck` with the new script `tools/way-c-bus-ready.sh` |
| Way D | Tools listed as Redis, repo server, controller, so the start before a run brings the controller up last |
| Tests | 35 new, 606 pass |
| Old results | Re-evaluated with the new jar: `runs.csv` and `summary.csv` byte-identical for the S1, S2 and S3 smoke folders of 28 and 29 November |

The design and its graphs are in
[architecture.md](../architecture.md#protocol-version-4-and-the-hardened-profile),
the reasons in the
[decision of 29 November](../../docs/DECISIONS.md#2026-11-29-protocol-version-4-observes-s3-for-420-s-after-infraup-and-repeats-a-trigger-that-failed-in-the-outage).
[Previous entry](15-final-plan-and-design-review.md).

## How it was built

Every change started with a test that failed for the expected reason, then the
smallest code that made it pass, then the whole suite. The order:

```mermaid
flowchart LR
    a["Protocol fields<br/>5 tests"] --> b["Run end 420 s<br/>2 tests"] --> c["Repeat after infraUp<br/>7 tests"]
    c --> d["readyCheck in adapter<br/>and descriptor, 3 tests"] --> e["Verdict rule<br/>3 tests"] --> f["Loki entry<br/>1 test"]
    f --> g["Database Ready<br/>4 tests"] --> h["Campaign files, Way C script,<br/>Way D order, 10 tests"]
```

The times in the repeat tests are worked out by hand from the fake timings, for
example: the first repeat at 210 000 ms, a failed attempt, the next at 215 000 ms.
With 5 s and 60 s at most 13 attempts can start, at 0, 5, … 60 s after the
tools are ready.

The Way C script is tested by running it with a fake `kubectl` on the `PATH`
that prints chosen pod and queue lists. On the cluster it read the real
RabbitMQ output correctly: one bus queue, Config Server's, and three ready
probe pods that are not Way C pods, so it reported not ready, as it should.

## What changed in existing tests, and why

| Test | Change | Reason |
|---|---|---|
| `theSchemaHasNoPlaceForTimingRateReplicasOrValidity` | `readyCheck` added to the allowed fields | It is a command of the approach, not a time, rate or replica count |
| `one_run_of_s1_follows_the_steps_1_to_9_of_the_plan_in_order` and `with_every_infrastructure_deployment_up_…` | The database read added to the expected command list | The new check runs between the workload pods and the tools |
| `wayDDeliversThroughGitWithItsOwnResetScript` and the same campaign test | New order of the Argo CD tools | The descriptor order changed on purpose |
| `CampaignConfigTest` | Version 4 instead of 3 | The campaign files moved to version 4 |

## What I learned

A test of my own caught a fixture of my own: I first wrote an old step record
with `"action":"COMMIT"`, but the runner writes `"commit"`. The test failed with
a parse error, and the real format in `Scenario.java` settled it. A fixture has
to come from the real format, not from memory.

Re-evaluating old folders is the cheapest proof that a change keeps old
behaviour: three real campaigns, two files each, compared byte for byte.

## Open points

1. The Watcher logs its start-up refresh only at debug level, so the data of
   29 November cannot show whether it lands in the settle time or the baseline
   (journal 14, open point 3). The refresh carries unchanged values, so the
   answered version stays v1 and no window metric can change; at most a short
   latency rise. The L1 smoke runs check Way B's baseline latency for it.
2. Build the hardened variants (part 2 of milestone 12).
3. Run the smoke campaigns on version 4, with S3 over at least 3 blocks.
