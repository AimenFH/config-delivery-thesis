# 20: A method review, and nine fixes before the full campaigns

*6 December 2026, before step L2 of the [final plan](15-final-plan-and-design-review.md#the-plan)*

## Summary

I asked for a review of the setup the way an examiner would read it: the
architecture, the experiment plan and the decisions. It found seven major and
five minor points. None of them needs a new Way. Each one is cheap to fix now and
would cost a full campaign if found after it.

| Point | Problem in one line | Fix | Decision entry |
|---|---|---|---|
| 1 | Two rules for settings (tuned vs documented), nobody knows which made which value | One table of every setting and its source | [settings](../../docs/DECISIONS.md#2026-12-06-every-setting-of-a-way-names-the-rule-that-produced-it) |
| found in 1 | Ways A and D have a 5 s `preStop`, B and C do not, but S3 and S5 delete pods in all four | Same 5 s `preStop` on all four | [preStop](../../docs/DECISIONS.md#2026-12-06-ways-b-and-c-get-the-same-5-s-prestop-as-ways-a-and-d) |
| 2 | Hardened variants compared with defaults from another night | Defaults run in the same control campaign | [control](../../docs/DECISIONS.md#2026-12-06-the-hardened-control-campaign-also-runs-the-three-default-ways) |
| 3 | "Raise to 20 runs if they vary" decides after seeing data | 10 runs, fixed | [runs](../../docs/DECISIONS.md#2026-12-06-s2-to-s5-keep-10-valid-runs-fixed-before-the-campaigns) |
| 4 | Bootstrap of the median is weak at 10 runs | Exact interval added to `summary.csv` | [interval](../../docs/DECISIONS.md#2026-12-06-summarycsv-adds-an-exact-interval-of-the-median) |
| 5 | 42 intervals in S1 and no rule for when a difference counts | Descriptive analysis; counts only if large | [analysis](../../docs/DECISIONS.md#2026-12-06-the-analysis-estimates-differences-and-counts-one-only-when-it-is-large) |
| 6 | Nobody knows how large F1 is when nothing changes | New metric F5, the noise floor | [F5](../../docs/DECISIONS.md#2026-12-06-f5-measures-the-noise-of-f1-inside-the-baseline) |
| 7a | Constants come from the MacBook, campaigns run on the work laptop | Rule for `refreshDelay` fixed before measuring | [kubelet](../../docs/DECISIONS.md#2026-12-06-the-kubelet-delay-on-the-work-laptop-decides-refreshdelay-by-a-rule-fixed-now) |
| 7b | The Google run has no defined scope | S1, 5 runs, agreement means the same order | [Google](../../docs/DECISIONS.md#2026-12-06-the-google-run-checks-the-order-of-the-ways-in-s1) |

The minor points were outdated sentences in the documents, fixed in place. The
review also led to a new document, the [failures log](../failures.md).
[Previous entry](19-fair-and-realistic-rule.md).

## The idea behind most of the fixes

Five of the nine fixes have the same reason: a choice must be made before the
data is seen, or it looks as if the data made it.

```mermaid
flowchart LR
    subgraph bad["Decided after the data"]
        d1["Run 10"] --> d2["Look at results"] --> d3{"Do they vary?"}
        d3 -- yes --> d4["Run 10 more"]
        d3 -- no --> d5["Stop"]
    end
    subgraph good["Decided before the data"]
        g1["Write the rule<br/>in DECISIONS.md"] --> g2["Run 10"] --> g3["Report what came out,<br/>with its uncertainty"]
    end
```

On the left the number of runs depends on the results. If I keep running only
when results look messy, I keep sampling until they look clean, and the clean
look is partly my doing. Researchers call this optional stopping. On the right
the rule is fixed and dated, so a reader can check it was there first. Points
3, 5, 6, 7a and 7b all move a choice from the left side to the right side.

## Point 1 and the preStop: where each setting comes from

Each setting that differs between Ways now names its source. Five sources are
allowed:

```mermaid
flowchart TD
    q{"Does the tool or Kubernetes<br/>give a default?"} -- yes --> def["Use the default"]
    q -- no --> fix{"Does the setting fix a failure<br/>seen in the smoke runs, and<br/>does the tool document it?"}
    fix -- yes --> hard["Hardened profile"]
    fix -- no --> prac{"Is it common practice,<br/>for example preStop?"}
    prac -- yes --> same["Same value on every Way"]
    prac -- no --> tune["Tuning rule: fastest value<br/>with no stale replica in pilots,<br/>say so next to every result"]
```

Collecting the table brought up something the review had missed. Ways A and D
have a `preStop` sleep of 5 s; Ways B and C did not. Here is what the sleep does
when a pod is deleted:

```mermaid
sequenceDiagram
    participant K as Kubernetes
    participant P as Pod being deleted
    participant KP as kube-proxy on each node
    participant C as Runner
    K->>P: delete
    par without preStop
        P->>P: stops at once
        K->>KP: remove the pod from the Service (takes a moment)
        C->>KP: new request
        KP->>P: still routed to the stopped pod
        P--xC: no answer, timeout after 2 s
    and with preStop 5 s
        P->>P: sleeps 5 s, still answering
        K->>KP: remove the pod from the Service
        C->>KP: new request
        KP->>C: routed to another pod
        P->>P: stops after the sleep, no traffic left
    end
```

Example from 6 November, Way A without the sleep: 41 and 33 failed requests in
two runs, all in the 0.7 s after an old pod was told to stop. With the sleep: 0.

Why it matters for B and C: their pods are never restarted by a change, so S1
does not show it. But S3 runs `deletePod` and S5 runs `deleteReadyPod` in every
Way. Without the sleep, Ways B and C would lose requests in those scenarios that
A and D do not, only because of a pod setting. U5 and E3 would compare `preStop`,
not delivery. So all four Ways now have it.

## Point 2: a control in the same night

```mermaid
flowchart LR
    subgraph before["Before"]
        n1["Night 1: S1<br/>way-a, way-b, way-c, way-d"]
        n2["Night 2: control<br/>3 hardened variants"]
        n1 -. "compared across nights" .- n2
    end
    subgraph after["After"]
        n3["Night 1: S1<br/>way-a, way-b, way-c, way-d"]
        n4["Night 2: control<br/>3 defaults and 3 hardened,<br/>mixed in random blocks"]
    end
```

Example of what could go wrong before: if the laptop runs 10 mCPU warmer on
night 2 (another update in the background, a hotter room), every hardened tool
looks 10 mCPU more expensive than its default. With both in the same night and
in random order, that drift hits both equally and cancels out in the
comparison. The cost is 15 more runs, about 1.7 hours.

## Point 4: the exact interval of the median

Take 10 values of P1 from 10 runs, sorted:

```
 1.9   2.9   4.9   5.9   9.9   13.9   14.9   19.9   29.9   39.9   (seconds)
  1     2     3     4     5      6      7      8      9     10    (rank)
        |___________________________________________________|
        2nd                                                 9th
        exact interval of the median, at least 97.9 %
```

Why the 2nd and the 9th: the true median is the point with half of all possible
runs below it. Each of my 10 runs falls below it with probability one half, like
a coin. The interval from the 2nd to the 9th value misses the true median only if
at most one of the 10 coins came up "below" or at most one came up "above". That
chance is 2 × 11 / 1024 = 2.1 %, so the interval covers the median with 97.9 %.
No assumption about the shape of the data is needed. With 20 runs the same
reasoning gives the 6th to the 15th value at 95.9 %. With 5 runs even the 1st to
the 5th value only reach 93.8 %, so below 6 runs there is no interval.

The bootstrap interval stays in the file. It is the method of the plan, and the
differences between Ways need it. For 10 runs the thesis reports the exact one.

## Point 5: when does a difference count?

```mermaid
flowchart TD
    d["Difference of medians between two Ways<br/>on a primary metric"] --> i{"Does its 95 % interval<br/>exclude 0?"}
    i -- no --> n["No clear difference"]
    i -- yes --> c{"Is |Cliff's delta| at least 0.474?"}
    c -- no --> n
    c -- yes --> y["Counts as a finding,<br/>goes into the decision model"]
```

Cliff's delta asks: if I pick one run of Way X and one of Way Y at random, how
much more often is X larger than Y than the other way round? It runs from −1 to
1. Example: if every Way B run converged slower than every Way C run, delta is 1.
If half of the pairs go one way and half the other, it is 0. Romano et al. (2006)
call 0.474 and above a large effect.

Why two conditions: with 20 runs, an interval can exclude 0 for a difference of
a few milliseconds that nobody would choose a Way for. The delta makes sure the
two groups barely overlap. Why a rule at all: S1 has 7 primary columns and 6
pairs of Ways, 42 intervals. At 95 % each, about 2 of them exclude 0 by chance.

## Point 6: F5, the noise floor of F1

F1 asks "how many more slow requests came after the change than usual?". F5 asks
the same question at a time when nothing changed:

```
 run timeline (S1)
 |---- warm-up 30 s ----|---------- baseline B, 60 s ----------|------------ H, 150 s ------------|
                        |  first half 30 s  |  second half 30 s |
                        |  θ = p99 here     |  F5 counts here   |  F1 counts here, θ = p99 of all B
                                                                ^ commit
```

Both use the same rule: requests slower than θ, minus 1 %. If F1 of a run is
inside the range F5 takes over the campaign, the change made no visible
difference to latency.

The S1 smoke campaign of 5 December, evaluated again:

| Run | F5 (noise) | F1 (after the change) |
|---|---|---|
| way-d, block 1 | 17 | 1150 |
| way-b, block 1 | 22 | −5 |
| way-a, block 1 | 13 | 22 |
| way-c, block 1 | −1 | 91 |
| way-d, block 2 | −15 | 46 |
| way-c, block 2 | −15 | 0 |
| way-b, block 2 | −12 | 1 |
| way-a, block 2 | 3 | 71 |

F5 ranges from −15 to 22. The 1150 of the first Way D run is far outside it, so
something real happened there (a quiet baseline, see the F4 entry). Way A's 22
is inside the noise. Way C's 91 and Way A's 71 are above it, but only by a few
dozen requests out of 7500. Eight runs are too few to say more; the full
campaign has 80.

## Point 7: the work laptop and Google

```mermaid
flowchart TD
    m["Measure the kubelet delay on the work laptop:<br/>10 changes, 3 pods, tools/kubelet-delay.sh"] --> s{"Slowest value<br/>at most 80 s?"}
    s -- yes --> keep["refreshDelay stays 90 s"]
    s -- no --> raise["refreshDelay = slowest + 10 s, rounded up to 10 s<br/>settle = refreshDelay + 10 s<br/>new protocol version"]
    keep --> l2["L2, then the full campaigns"]
    raise --> l2
```

The rule is written before the measurement, so whatever the laptop shows, the
reaction is already fixed. For Google, the S1 campaign runs with 5 valid runs per
Way. It agrees with kind if the four Ways come out in the same order by median P1
and by median C1. Absolute numbers will differ (real network, real nodes) and are
only reported.

## What changed in the code

| Change | Where | Tests |
|---|---|---|
| `preStop` 5 s | `deploy/way-b-volume`, `deploy/way-c-configserver`, `deploy/way-c-hardened` | none, manifests |
| Defaults in the control campaign | `campaigns/s1-hardened-control.json` and its smoke file | `CampaignConfigTest` |
| Exact interval | `Statistics.exactMedianInterval`, three columns in `Summary` | `StatisticsTest`, `SummaryTest` |
| F5 | `MetricId.F5`, `Performance.baselineNoise`, `Evaluator` | `PerformanceTest`, `EvaluatorTest` |

Built test first: the tests were written and failed before the code existed.
640 tests pass. All six smoke campaigns of 5 December were evaluated again; no
existing cell of any `runs.csv` changed.

## What I learned

- Most method problems are not wrong numbers but choices without a date. The
  same rule can be fair or not depending on whether it was written before or
  after the data.
- A pod setting such as `preStop` can look like delivery behaviour. I only found
  it by writing every setting into one table, which is a reason to keep that
  table up to date.
- A noise floor costs nothing when the data already has a quiet period. The
  baseline was there all along.
- Small samples need methods made for small samples. The exact interval is older
  and simpler than the bootstrap, and at n = 10 it is the better tool.

## Open points

- My professor has to agree to the threshold of 0.474 and to the scope of the
  Google run before the full campaigns.
- The S3 and S5 smoke campaigns ran Ways B and C without `preStop`. The next
  smoke run (S3 with 3 blocks, step L1) uses the new manifests.
- The kubelet measurement on the work laptop is still to do, before L2.
