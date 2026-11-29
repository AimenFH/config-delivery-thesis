# 13: Protocol version 2

*28 November 2026, milestone 10*

## Summary

I froze protocol version 2 for the full campaigns S1 to S5. It has the same
constants as the version 1 file of today, with four approaches, image
`probe-service:0.3.0` and the `database` object. Before the freeze I decided the
two open gate questions. Neither needs a new image.

| | Result |
|---|---|
| New file | `protocol/protocol-v2.json`, `protocolVersion` 2, otherwise equal to `protocol/protocol-v1.json` |
| Full campaigns | `campaigns/s1.json` to `campaigns/s5.json` point to version 2 |
| Smoke campaigns | Stay on version 1, unchanged |
| Image | `probe-service:0.3.0` |
| Database | Namespace `data`, pod `postgres-0`, container `postgres`, user `thesis`, database `probe`, table `probe_request` |
| Gate mode | The two modes of 0.3.0: gate off in S1, S3, S4, gate on (pod not ready) in S2 and S5. No mode that keeps the last good values |
| Database and readiness | The database stays out of the readiness group `readinessState,configGate` |
| Runner change | `Protocol.read` refuses a file named `protocol-v<N>.json` whose `protocolVersion` is not N |
| Tests | 5 new runner tests; 552 pass at the freeze, 559 with `mvn -o test` on 29 November |

The reasons are three entries of 2026-11-28 in
[docs/DECISIONS.md](../../docs/DECISIONS.md#2026-11-28-protocol-version-2-is-frozen-for-the-full-campaigns).
[Previous entry](12-database-behind-the-probe-service.md).

## Why now and not in December

The entry on image 0.3.0 planned the freeze for December, because the gate mode
that keeps the last good values was still open and would have needed another
image. Once I decided against that mode and against putting the database into the
readiness group, nothing was left that would change the image or the protocol
before the campaigns. A freeze in December would only have meant more smoke
results under the number 1 with a setup that is no longer the one of 15 November.

## The two decisions

Gate mode. probe-service 0.3.0 has one switch, `CONFIG_GATE_ENABLED`. Off, an
invalid `timeoutMs` is taken over and the pod stays ready. On, the pod reports not
ready while its values are invalid, so the Service stops routing to it and a
rolling update stops at that pod. The open idea from
[entry 11](11-scenarios-from-incident-reports.md#open-points) was a third mode that
refuses the invalid values and keeps serving the last good ones, as Cloudflare,
Azure and Google did after their outages. I kept the two modes. The third would be
behaviour I build into the service, and by the rule of 21 November each approach is
measured as teams run it. It goes into the thesis text instead. The Way B deadlock
of [entry 07](07-way-b-gate-deadlock.md) stays in S2 and S5 as a finding.

Database and readiness. A pod without its database stays ready and answers 503
([entry 12](12-database-behind-the-probe-service.md#open-points), open point 3).
If the database were in the readiness group, a database outage would make every pod
of every Way not ready at once, and in Way B the Watcher would stop sending
refreshes, the deadlock of entry 07 for a reason outside configuration delivery. I
left it out, so a database fault hits all four Ways in the same way and readiness
keeps meaning that the configuration is valid.

## What changed in the code

`protocol/protocol-v2.json` was made from the version 1 file with one line
changed:

```bash
diff protocol/protocol-v1.json protocol/protocol-v2.json
```

Expected output:

```
2c2
<   "protocolVersion": 1,
---
>   "protocolVersion": 2,
```

The five full campaign files changed their `protocol` field from
`protocol/protocol-v1.json` to `protocol/protocol-v2.json`. In
`tools/experiment-runner/`:

| File | Change |
|---|---|
| `Protocol.java` | `read` compares the number in a file name `protocol-v<N>.json` with `protocolVersion` and stops with `the file name says version N, protocolVersion is M` |
| `Fixtures.java` | `PROTOCOL_V2` and `protocolV2()` next to the version 1 fixture |
| `ProtocolTest.java` | Version 2 equals version 1 apart from the number; version 2 names image 0.3.0 and the database; the file name check fails on `protocol-v3.json` with version 2 and ignores `protocol.json` |
| `CampaignConfigTest.java` | Full campaigns load version 2, smoke campaigns version 1 |
| `EvaluateCampaignTest.java` | Evaluates with the version 1 fixture, because its expected rows start with `1,` and the campaign file `s1.json` now loads version 2 |

The gate modes and the readiness group are not fields of the protocol file. They
are fixed by the image 0.3.0 (`ConfigRules`, `application.yml`), and
`InvariantCheck` compares the image tag of every Deployment with the protocol.

## How I tested it

The S2 to S5 smoke campaigns were running with the jar in
`tools/experiment-runner/target/` while I worked, so I did not run Maven. I
compiled the main and test sources with `javac` into a scratch folder and ran all
tests with the JUnit 5.10.3 launcher, from `tools/experiment-runner/`. No test
calls `kubectl`; the only processes the tests start are `sh -c` with `echo` and
`sleep`.

Result: 552 tests found, 552 successful, 0 failed. Before this change the suite had
547 tests.

After the smoke campaigns had ended, `mvn -o test` in `tools/experiment-runner`
on 29 November ran 559 tests with 0 failures. The suite had grown by 7 tests from
the Argo CD fix of another session in the meantime. The jar in `target/` had
already been built again at 00:20 on 29 November, after this change was
committed, and it contains the file name check.

## Open points

1. The constants of version 2 come from this MacBook. The kubelet delay, the settle
   time, the `preStop` delay of Way A and the pilot blocks have to be measured on
   the work laptop
   ([entry 11](11-scenarios-from-incident-reports.md#open-points), open point 4).
   If one changes, that is version 3.
2. `docs/experiment-plan.md` still describes itself as protocol version 1. It needs
   a note that version 2 has the same rules with the additions since 15 November.
3. The runner still does not check the database before a run
   ([entry 12](12-database-behind-the-probe-service.md#open-points), open point 2).
