# 18: First smoke run on protocol version 4

*5 December 2026, step L1 of the [final plan](15-final-plan-and-design-review.md#the-plan), first part*

## Summary

The six smoke campaigns of protocol version 4 ran overnight on the MacBook, one
after the other, without me at the machine. All 31 runs are VALID, every
campaign ended with exit code 0, and none had to be repeated.

| Campaign | Folder in `results/aggregated/` | Runs | Valid | Time |
|---|---|---|---|---|
| S1 | `20261205-003811_s1-smoke` | 8 | 8 | 00:38 to 01:37 |
| S2 | `20261205-013732_s2-smoke` | 5 | 5 | 01:37 to 02:24 |
| S3 | `20261205-022408_s3-smoke` | 6 | 6 | 02:24 to 03:47 |
| S4 | `20261205-034710_s4-smoke` | 4 | 4 | 03:47 to 04:16 |
| S5 | `20261205-041657_s5-smoke` | 5 | 5 | 04:16 to 05:03 |
| S1 hardened control | `20261205-050328_s1-hardened-control-smoke` | 3 | 3 | 05:03 to 05:25 |

Total 4 h 48 min. The fingerprint names commit `4211412`, not dirty, image
`probe-service:0.3.0`, Java 27, 10 Docker CPUs.

This is a check of the instrument. One or two runs per approach give no
results. Step L1 is not complete: S3 ran with 1 block instead of 3, and the
campaigns were not loaded into Loki (see [open points](#open-points)).
[Previous entry](17-hardened-variants-built.md).

## How it ran

Before the campaigns:

```bash
cd tools/experiment-runner && mvn -q package && cd ../..
```

```bash
(cd services/probe-service && mvn -q test)
```

Both ended with exit code 0: 625 runner tests and 29 probe-service tests, no
failure. The six checks of the
[experiment runbook](../runbook-experiment-1.md#before-a-campaign) passed. Both
configuration repositories still held v2 from the last run, which the reset of
the first run puts back to v1.

The campaigns were started by a small shell loop, outside the repository, that
ran the six commands of the runbook in order, wrapped in `caffeinate -dims`.
The rule agreed before: a campaign that stops with exit code 1 is started once
more, then the loop goes on; exit code 2 is not repeated. The rule was never
needed. The console output went to `results/raw/smoke-night-20261205.log`.

## What the campaigns showed

Medians, in seconds unless a unit is given.

### S1 valid change

| | Way A | Way B | Way C | Way D |
|---|---|---|---|---|
| P1 convergence | 36.0 | 90.6 | 4.8 | 38.0 |
| P2 first activation | 11.3 | 90.6 | 3.8 | 13.0 |

The order is the one of every earlier smoke run. No request failed. The
hardened control gave P1 40.2 s for Way A, 90.7 s for Way B and 4.5 s for Way C,
so on a valid change the hardened settings cost no time.

F1 of Way D is 598 as a median of 1150 and 46. The run with 1150 was the first
run of the night, and its baseline p99 was 10.9 ms against 13 to 15 ms in the
other seven runs. F1 counts requests slower than that p99, so a quiet baseline
raises the count. The second Way D run is in line with Ways A and C.

### S2 invalid configuration and S5 with a pod restart

| | Way A | Way B | Way C | Way D | Way B hardened |
|---|---|---|---|---|---|
| S2 E1 exposed pods | 0 | 3 | 3 | 0 | 3 |
| S2 E3 failed share before the fix | 0 | 0.19 | 0.90 | 0 | 0.19 |
| S2 R1 recovery | 36.6 | not recovered | 6.3 | 39.4 | 92.5 |
| S5 E3 failed share before the fix | 0 | 0.20 | 0.90 | 0 | 0.19 |
| S5 R1 recovery | 36.2 | not recovered | 5.5 | 35.3 | 92.4 |

The rolling restart of Ways A and D stops at the first pod that the gate keeps
not ready, so no request sees the invalid version. Way C refreshes all three
pods within a second, they all go not ready, and about 90 % of the requests fail
for about 108 s until the fix. Way B does the same after its 90 s delay and then
never recovers, as in [journal entry 07](07-way-b-gate-deadlock.md). The values
of Ways B and C match the smoke runs of 28 November (E3 0.19 and 0.90 in S2).

`way-b-hardened` recovers in both scenarios. This is the first time the fix of
journal entry 17 ran inside a campaign.

### S3 infrastructure outage

| | Way A | Way B | Way C | Way D | A hardened | C hardened |
|---|---|---|---|---|---|---|
| U1 pods on v2 during the outage | 1 | 1 | 0 | 0 | 1 | 0 |
| U2 replacement pod | 11.7 | 10.9 | 102.2 | 11.7 | 10.9 | 83.9 |
| U4 catch-up after `infraUp` | lost | 104.7 | 14.9 | 400.5 | 35.8 | 15.6 |
| Flags | `LOST_UPDATE` | none | `TRIGGER_FAILED` | none | none | `TRIGGER_FAILED` |

No request failed in any S3 run. Compared with the S3 rerun of 29 November on
protocol version 3:

| Way | Version 3 | Version 4 | Why |
|---|---|---|---|
| A | Change lost | Change lost | Reloader does not act on a change made while it was down. Expected for the default |
| A hardened | | Caught up after 35.8 s | `--sync-after-restart` applies the change when Reloader starts |
| C | Change lost | Caught up after 14.9 s | The trigger that failed during the outage is now repeated once the bus is ready |
| D | Change lost | Caught up after 400.5 s | The observation now ends 420 s after `infraUp`, and Argo CD synced inside it |

Way D needs 400.5 s, 20 s before the end of the observation. That is close to
the limit; the full campaign will show how many Way D runs stay inside it.

The Way C replacement pod waits for the Config Server and starts only after
`infraUp`, 102 s after `deletePod` (113 s in journal entry 12). With fail-fast
and retry the hardened pod starts 18 s earlier.

### S4 rapid successive changes

| | Way A | Way B | Way C | Way D |
|---|---|---|---|---|
| Q1 final convergence | 33.8 | 90.2 | 3.9 | 36.2 |
| Q2 mixed-version time | 22.4 | 9.6 | 1.8 | 23.3 |
| Q5 regressions | 0 | 0 | 0 | 0 |

All four ended on v3.

## What I learned

A night is enough for all six smoke campaigns. With 4 h 48 min for 31 runs the
average run takes about 9 minutes, and the S3 runs about 14 minutes because of
the 420 s observation.

The hardened profile does what the smoke runs of November asked for: each
failure seen in a default Way is gone in its hardened variant, and the S1
control shows no cost in speed.

An F1 value has to be read together with the baseline p99 of the same run. One
quiet baseline is enough to make a single run stand out.

## Open points

1. Finish step L1: run `s3-smoke` with 3 blocks, as the plan asks, and load the
   campaigns into Loki with `--loki`. On 2026-12-11 this became its own campaign file,
   `campaigns/s3-smoke-3blocks.json` (3 valid runs, at most 3 blocks, the same
   six approaches and seed), so that `s3-smoke` stays the one of 5 December and
   both results can be compared; a test pins the new file. The Loki load was
   done on 2026-12-06 (journal 21).
2. Watch Way D's S3 catch-up in the full campaign. 400.5 s of 420 s leaves
   little room.
3. Watch F1 in the first run of each campaign. If quiet first baselines repeat,
   decide whether the first run needs a longer warm-up.
4. Journal entry 17, point 2: check the `cluster.json` of the two
   `way-a-hardened` runs for a rollout of probe-service inside the settle time.
   Both runs are VALID, but that alone does not rule it out. Checked on 2026-12-11 from the events
   in `cluster.json`: yes, in both runs. 13 to 14 s after the runner created
   the Deployment, a second ReplicaSet rolled out the three pods (S3 run: 02:19:31
   deploy, 02:19:45 to 02:20:19 rollout; S1 control: 04:03:53 deploy, 04:04:06 to
   04:04:46 rollout), the restart the hardened Reloader does once when it starts.
   Both rollouts ended about two minutes before the load started (02:22:10 and
   04:06:48), and `podsBefore` lists only the new pods, so the baseline and the
   measurement are not affected. On a slower machine the rollout could reach
   into the load; the L2 pilot on the work laptop should check the same events.
