# 15: Final plan and design review

*29 November 2026, design of milestone 12*

## Summary

After the smoke campaigns of 28 and 29 November I looked for every place where
the test does something that cannot happen in a real system, or treats one Way
unfairly. This entry records what I found, the design of protocol version 4 and
the hardened profile, the review of that design, and the plan up to the full
campaigns. No test campaign ran today and no code was changed.

| | Result |
|---|---|
| Fixes of the measurement | S3 observed 420 s after `infraUp`, a trigger that failed in the outage repeated, database checked before the load |
| Hardened profile | `way-a-hardened` in S3, `way-b-hardened` in S2 and S5, `way-c-hardened` in S3, each also in an S1 control campaign; no hardened Way D |
| Sources | Each setting checked against the version in the cluster: Reloader v1.4.22, Watcher 3.1.6, Spring Cloud Config client 5.1.0, Argo CD v3.5.8 |
| Design review | Two reviews, one of the code structure, one of the Kubernetes manifests. Verdict: sound with changes; 12 changes taken over |
| Extra campaign time | About 11 h for the hardened variants and 2.5 h for the longer S3, about 44 h in total |
| Code | Not built yet |

The design is in [architecture.md](../architecture.md#protocol-version-4-and-the-hardened-profile),
the reasons in two decisions of 29 November in
[DECISIONS.md](../../docs/DECISIONS.md#2026-11-29-every-way-is-measured-in-a-default-and-a-hardened-profile).
[Previous entry](14-only-the-tools-of-one-way.md).

## The plan

```mermaid
flowchart LR
    subgraph today["29 November, no campaigns"]
        p0["P0 docs<br/>done"] --> p1["P1 protocol v4<br/>S3 window, repeat, DB check"] --> p2["P2 hardened<br/>A, B, C"]
    end
    subgraph talk["Meeting with my professor"]
        t1["10 min code tour"] --> t2["5 min test plan<br/>ask about hardened"] --> t5["summary to him<br/>record his answer"]
    end
    subgraph later["Later, in this order"]
        l1["L1 smoke on v4<br/>Loki on, S3 with 3 blocks"] --> l2["L2 work laptop pilot<br/>then freeze v4"] --> l3["L3 full campaigns<br/>about 44 h"] --> l4["L4 one run on Google<br/>protocol v5"] --> l5["L5 decision model"]
    end
    p1 -- "shown in the tour" --> t1
    p2 -- "fix table" --> t2
    t5 -- "decides if hardened runs" --> l1
```

Each phase ends with all unit tests passing and a review in IntelliJ before the
next one starts. If my professor says no to the hardened profile, only the
hardened names leave the campaign files; the code stays.

## What I found in the smoke runs

Three results came from the instrument, not from the Ways:

1. Argo CD did not lose the update in S3. Its controller log shows a refresh 1 s
   after `infraUp`, a comparison that failed because the repo-server was not
   ready, `Skipping auto-sync: application status is Unknown`, and the next try
   only after its resync period of 2 minutes plus up to 1 minute of jitter. The
   run ended 150 s after `infraUp`, before that try.
2. Way C's `busrefresh` failed while Config Server was down and was never
   repeated. A team would rerun the failed step.
3. The runner did not check the database before the load, so a database fault
   would look like a delivery fault.

Three results are real behaviour of the tools, and each has a setting that the
tool documents for it:

| Way | Failure | Setting |
|---|---|---|
| A | Reloader ignores a change made while it was down (S3) | `--reload-on-create` and `--sync-after-restart`: on start it compares the hash of the ConfigMap with the one on the Deployment |
| B | The Watcher sends the fix only to ready pods, and the gate made all pods not ready (S2, S5) | `include-not-ready-addresses`: its discovery client also returns not ready pods |
| C | A pod started during the outage gives up after 6 tries in about 9 s (S3) | `retry.max-attempts` 100 with `fail-fast` |

Way C exposing all replicas to an invalid configuration in S2 and S5 has no such
setting and stays a result.

## What the design review changed

The first design had problems that only showed when the reviews read the code
and the manifests:

- 300 s after `infraUp` was too short for the worst case of Argo CD; it is 420 s.
- The override was keyed by the scenario name; a typo would have given 150 s
  without any error. It is now keyed by the `infraUp` step.
- A repeated trigger as its own step would have stopped the campaign at the
  first failed attempt and moved the end of every run by a different amount. The
  attempts are now a list on the commit's record.
- Config Server can answer before the probe pods have their queues in RabbitMQ
  again; a `busrefresh` then reaches no pod without an error. Way C gets a
  `readyCheck` that waits for those queues.
- Two Config Server replicas show nothing in S3, because the scenario scales
  both to 0. They were dropped.
- A hardened tool with the same pod label as its default would make the
  runner's wait for deleted pods hang on the wrong pods. Each gets its own label.
- The Watcher reads the setting only under the name
  `SPRING_CLOUD_KUBERNETES_DISCOVERY_INCLUDENOTREADYADDRESSES`.
- Running a hardened variant in every scenario would measure the same thing as
  its default where its setting does not act. Each runs only where it acts,
  which cut the extra time from about 17 h to about 11 h.
- The cost of a setting is reported only in S1, so an S1 control campaign was
  added for the three variants.

## What I learned

A result that looks like a failure of a Way has to be checked against the logs
of the tool before it goes into the thesis. Way D's `LOST_UPDATE` read like a
weakness of GitOps; the controller log showed it was my observation window.

A design is cheaper to fix before it is built. Each of the review findings above
would have cost a smoke campaign or a broken full campaign to find.

## Open points

1. Build P1 and P2, with their tests, and write the journal entries for them.
2. My professor has not seen the hardened profile, the database reading of
   journal 12, the three decisions of 19 November or the three for Way D. I show
   them in the meeting.
3. The constants of version 4 come from the MacBook and are checked on the work
   laptop before version 4 is frozen.
4. The benefit of a second Config Server replica, surviving the loss of one, is
   not tested by any scenario. It goes into the limitations.
