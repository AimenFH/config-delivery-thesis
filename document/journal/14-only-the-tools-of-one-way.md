# 14: Only the tools of one Way per run

*29 November 2026, milestone 11*

## Summary

Protocol version 3 runs every Way with only its own tools. Before each run the
runner turns off the tools of the other three Ways and starts the tools of the Way
under test. In a real system a team picks one Way, and the tools of the others are
not installed.

| | Result |
|---|---|
| New file | `protocol/protocol-v3.json`: version 2 plus `"infrastructureScope": "run"` |
| Campaign files | All ten, full and smoke, point to version 3 |
| Versions 1 and 2 | Unchanged behaviour, kept to read the old results |
| Runner | Scales tools per run, waits until the pods of a turned off tool are deleted, checks before the load, turns every tool on again after the campaign |
| Tests | 12 new runner tests, 571 pass |
| Cluster check | The first S1 smoke run on version 3 (Way D) was VALID with only the three Argo CD parts running |
| Smoke campaigns on version 3 | Not run yet |

The reasons are in the
[decision of 29 November](../../docs/DECISIONS.md#2026-11-29-protocol-version-3-runs-every-way-with-only-its-own-tools).
[Previous entry](13-protocol-version-2.md).

## Why

In the first S3 smoke campaign of 28 November Argo CD was down when the v2 commit
came. It caught up two minutes after the Way D run had ended and replaced the
Deployment of the Way B run that had just started. The `release` step of
[entry 12](12-database-behind-the-probe-service.md#s3-rerun-with-the-release-step)
stopped that, but the tools of all Ways still ran in every run. Argo CD, RabbitMQ
and Config Server used CPU and memory on the same nodes while Way A or Way B was
measured. With version 3 each Way is measured the way it would run alone.

I did not run one Way through all scenarios first and then the next one. That
would save the start of the tools per run, but over more than 31 hours the laptop
changes: it gets warm, other programs run, Loki fills up. Those changes would then
fall on one Way. The random block order is there to spread them over all four.

## What one run does now

1. The `release` step of Way D deletes its Argo CD Application, as before.
2. The tools of the other Ways are scaled to 0. For each one the runner waits for
   `kubectl rollout status` and then, with `kubectl wait --for=delete pod`, until
   no pod of it is left, also none that is still shutting down.
3. The tools of the Way under test are scaled to 1 and the runner waits until they
   are ready.
4. Delete the service, empty the table, reset, deploy, settle 100 s, as before.
5. Before the load the invariant check requires the own tools up and every other
   tool at 0 desired and 0 existing replicas. Otherwise the campaign stops.

At the start of a campaign every tool is turned on once, so a tool that a stopped
campaign left at 0 is back before the fingerprint. After the last run, and after a
stop, every tool is turned on again, so the Ways still work by hand.

## What I saw on the cluster

The first S1 smoke campaign on version 3, `results/raw/20261129-105248_s1-smoke`,
started at 10:52. Its first run, Way D, was VALID. During it only
`argocd-application-controller`, `argocd-redis` and `argocd-repo-server` ran in
`platform`. During the Way B run that followed, only `config-watcher` was there.

I stopped the campaign by hand during that Way B run, to add the wait for deleted
pods in step 2. Before that the runner relied on the 100 s settle time for pods
that were still shutting down, because `rollout status` does not count them. Since
the runner was killed, it could not turn the tools on again, so I scaled all seven
back to 1 by hand. The folder holds the one Way D run and is not a complete
campaign.

## What I learned

`kubectl rollout status` on a Deployment scaled to 0 returns as soon as no pod is
counted, and a pod that is shutting down is no longer counted. Waiting for the
real condition with `kubectl wait --for=delete` is better than a fixed pause: it
waits only as long as needed and fails clearly if a pod hangs. With no pod left it
returns 0 at once.

## Open points

1. The five smoke campaigns on version 3 have not run. Their results replace the
   smoke results of 28 November for the comparison with the full campaigns.
2. Each run takes up to about a minute longer, because Config Server, RabbitMQ or
   Argo CD start fresh. The estimate of 31 hours for the full campaigns grows.
3. The tools of a Way start fresh in each of its runs. The 100 s settle time lies
   between their start and the first change. Whether a freshly started tool
   reacts as fast as one that has run for hours is not measured.
