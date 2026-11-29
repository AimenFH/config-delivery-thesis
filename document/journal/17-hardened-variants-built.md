# 17: Hardened variants built

*29 November 2026, milestone 12, part 2*

## Summary

The hardened variants of Ways A, B and C are built, test first, and each fix was
checked on the cluster by hand, without a campaign and without load. With this,
protocol version 4 is complete in the code. It is frozen only after the pilot on
the work laptop.

| | Result |
|---|---|
| Descriptors | `way-a-hardened`, `way-b-hardened`, `way-c-hardened`, each with `variantOf` |
| Tools | `deploy/reloader/reloader-hardened.yaml`, `deploy/platform/watcher-hardened.yaml`, both `replicas: 0`; probe-service with client retry in `deploy/way-c-hardened/` |
| Protocol | `protocol/protocol-v4.json` lists seven approaches |
| Campaigns | `approaches` run set in all ten files, new `s1-hardened-control.json` and its smoke file |
| Runner | Runs only the run set, holds tools that only variants use at 0 at the start and after the campaign, records the args and env of every tool in `fingerprint.json` |
| Bug fixed | O1 and O2 charged the hardened Watcher to the default one, found by the code review |
| Tests | 19 new, 625 pass |
| Old results | The five smoke campaigns of 28 and 29 November re-evaluate byte-identical |

The design is in [architecture.md](../architecture.md#default-and-hardened-variants),
the reasons in the
[decision of 29 November](../../docs/DECISIONS.md#2026-11-29-every-way-is-measured-in-a-default-and-a-hardened-profile)
and the [decision on O1 and O2](../../docs/DECISIONS.md#2026-11-29-o1-and-o2-count-a-pod-for-a-tool-only-when-at-most-two-name-parts-follow-the-tool-name).
[Previous entry](16-protocol-version-4-built.md).

## Which approaches run where

```mermaid
flowchart LR
    subgraph defaults["Default Ways, every campaign"]
        a["way-a"]
        b["way-b"]
        c["way-c"]
        d["way-d"]
    end
    ah["way-a-hardened"] -- "S3, S1 control" --> s3["campaigns"]
    bh["way-b-hardened"] -- "S2, S5, S1 control" --> s3
    ch["way-c-hardened"] -- "S3, S1 control" --> s3
    defaults -- "S1 to S5" --> s3
```

Every campaign loads all seven descriptors, so the tools of the approaches that
do not run are held at 0 in every run.

## What the cluster showed

Each fix was tried on the cluster that the campaigns use, with the default tool
of the same kind at 0, then everything was put back: the seven default tools at
1 and the two hardened tools at 0.

| Way | What I did | Default behaviour (smoke runs) | Hardened, seen today |
|---|---|---|---|
| A | Way A at v1, Reloader at 0, ConfigMap patched to v2, 15 s wait, then `reloader-hardened` started | The change is lost | 15 s after the patch all pods still on v1. Reloader logged `Changes detected in 'demo-config' … updated 'probe-service'` 1 s after its start; all pods on v2 22 s later |
| B | Way B with the gate on, `config-watcher-hardened` only, bad config `abc`, then the fix v3 | All pods stay not ready, no recovery | 102 s after the bad commit 0 of 3 pods ready. 102 s after the fix 3 of 3 ready on v3, 0 restarts: a refresh reached pods that were not ready |
| C | Config Server at 0, `deploy/way-c-hardened/` applied, Config Server started after 61 s | A pod started during the outage needed 113 s (journal 12) | 61 s at 0 with 0 restarts, the log repeating `Fetching config from server` and `Exception on Url`; ready 30 s after Config Server came back, 0 restarts |

The Way C ready check ran against the real bus for the first time: with the
three hardened Way C pods and Config Server it found 4 bus queues with a
consumer, 4 needed, and passed. A `busrefresh` then answered 204.

For Way B the review could only infer that Watcher 3.1.6 honours
`SPRING_CLOUD_KUBERNETES_DISCOVERY_INCLUDENOTREADYADDRESSES`. The run above shows
it does.

## The code review

A read-only review of the diff found no high-severity bug and four smaller
points:

| Point | What I did |
|---|---|
| A pod `config-watcher-hardened-…` was also counted for `config-watcher` in O1 and O2 | Test first, then the rule of at most two name parts after the tool name; decision entry written |
| The hardened tools must exist in every version 4 campaign, and no runbook applied them | Step 4 of the [experiment runbook](../runbook-experiment-1.md#4-the-platform-deployments-are-there) applies them |
| `infrastructureImages` in the fingerprint has no image id for tools at 0 | Described in [runner.md](../runner.md#fingerprintjson) |
| The message after a campaign said every approach is up again | Now says the default approaches are up and the variant-only tools at 0 |

## What I learned

Spring reads environment variables with dashes removed: `max-attempts` is set
by `SPRING_CLOUD_CONFIG_RETRY_MAXATTEMPTS`, `fail-fast` by
`SPRING_CLOUD_CONFIG_FAILFAST`. The same rule set the Watcher name in the design
review. Writing them with underscores between the words would have given a
hardened Way C that is silently the same as the default one.

A fix is only proven when the failure is reproduced first. For Way B the three
pods had to be not ready before the fix was sent; otherwise a recovery would
have shown nothing about the deadlock.

## Open points

1. Run the smoke campaigns on version 4, the six of them including
   `s1-hardened-control-smoke.json`, with S3 over at least 3 blocks.
2. Watch the first `way-a-hardened` smoke run for a rollout of probe-service
   inside the settle time: the hardened Reloader starts before the previous
   run's Deployment is deleted and restarts what it finds once (review point 4,
   not seen today).
3. The two hardened tools add memory requests to a Docker VM of 7.75 GiB; give
   it more memory before the smoke campaigns on the MacBook.
