# 19: A rule for fair and realistic, and what it changed

*6 December 2026, after step L1 of the [final plan](15-final-plan-and-design-review.md#the-plan)*

## Summary

After the smoke run of [journal entry 18](18-first-smoke-run-on-protocol-version-4.md)
I asked what could still be improved before the full campaigns. Every proposal
was checked against fairness and against the protocol, and one more aim came in:
each Way should run the way it runs in practice. That gave a rule, written down
as its own [decision entry](../../docs/DECISIONS.md#2026-12-06-every-way-runs-the-way-a-real-team-would-run-it-under-one-rule-for-all):
real settings, real actions, one rule for all, and no metric changed after its
data is seen.

| Proposal | Outcome | Reason under the rule |
|---|---|---|
| S3 window after `infraUp` 420 s to 600 s | Done, every Way | Argo CD's real resync is watched, not tuned. 400.5 s was measured against an assumed worst case of 300 s |
| F1 against one threshold per campaign | Done as the new secondary metric F4; F1 unchanged and primary | Users feel absolute latency, a service has one target. Replacing F1 after seeing the data would break the rule |
| Way B's P1 minus its `refreshDelay` | Dropped | The 90 s are a real cost of reading mounted files safely, and correcting one Way only is unfair |
| Script that runs all campaigns | Done, `tools/run-campaigns.sh` | Part of the instrument; retries a stopped campaign once and never adds blocks |

Nothing of this has run on the cluster yet. The next smoke run uses all of it.
[Previous entry](18-first-smoke-run-on-protocol-version-4.md).

## The rule as a picture

```mermaid
flowchart TD
    change["A proposed change"] --> s{"Real settings?<br/>tool default or documented fix"}
    s -- no --> out["Rejected"]
    s -- yes --> a{"Real actions?<br/>only what an operator would visibly do"}
    a -- no --> out
    a -- yes --> o{"Same rule for every Way?"}
    o -- no --> out
    o -- yes --> m{"Changes a metric<br/>after its data was seen?"}
    m -- yes --> add["Only as an added metric,<br/>announced before L3"]
    m -- no --> ok["Accepted"]
```

## What changed in the code

Test first, as before: the new tests failed before the code was written.

| File | Change |
|---|---|
| `MetricId` | New `F4`, secondary, after `F3`, so S1 reports it through `EnumSet.range(P1, O5)` |
| `Performance` | `excessSlowRequests(double[], Double)`: the counting rule of F1 for any threshold; F1 now uses it |
| `Evaluator` | `sharedThreshold`: median `F2_p99_B` of the valid runs. `evaluateCampaign` keeps the latencies of `H` of every run, computes the threshold after the last run and fills F4 in `runs.csv` and in the summary |
| `protocol/protocol-v4.json` | `observationSecondsAfterInfraUp` 600 |
| `tools/run-campaigns.sh` | New |

```bash
cd tools/experiment-runner && mvn -q package && cd ../..
```

Expected result: no output; 631 tests pass, 6 more than on 5 December.

I evaluated the six smoke folders of 5 December again with the new jar:

```bash
java -jar tools/experiment-runner/target/experiment-runner.jar --evaluate results/raw/20261205-003811_s1-smoke
```

No existing cell of `runs.csv` changed in any of the six folders, and every line
of `summary.csv` except the new F4 rows is the same. Only the two S1 folders
have the column. Their copies in `results/aggregated/` are updated.

| S1 smoke run | F1, own threshold | F4, shared threshold |
|---|---|---|
| Way D, block 1 | 1150 | 73 |
| Way D, block 2 | 46 | 64 |
| Way C, block 1 | 91 | 70 |
| Way A, block 2 | 71 | 21 |

The quiet first baseline of Way D no longer decides its value.

The script was tested in the scratch folder with a stand-in for `java` that
returned each exit code in turn: 1 then 0 (retried, then done), 2 (not
repeated), 1 twice (given up after the second try), and 7 (runner failure, not
repeated). Each attempt kept its folder and its copy in `aggregated/`.

## What I learned

Fair and realistic do not pull in different directions once the rule is about
the procedure and not about the numbers. Real behaviour may differ between the
Ways; the rule that lets it happen may not.

The tempting correction was the unfair one. Taking Way B's delay out looked like
removing a handicap, but the delay is what keeps Way B from serving stale
files. A metric that hides a necessary cost makes a Way look better than it is in
practice.

A metric whose value depends on other runs needs its own place in the code. F4
cannot be computed when a run ends, so the evaluation of one run leaves it empty
and the evaluation of the folder fills it.

## Open points

1. Run the six smoke campaigns with `tools/run-campaigns.sh --smoke` to try the
   600 s window and the script on the cluster. S3 with 3 blocks and the Loki load
   from journal entry 18 are still open.
2. Write the section of the thesis that explains, for every Way, where its time
   goes (P1 and P2), with Way B's delay as a cost.
3. The decision model has to show the gate trade-off of S2 (exposure against
   availability) without ranking one side as the loser.
