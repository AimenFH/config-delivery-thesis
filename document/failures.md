# Failures log

Everything that went wrong in the project so far, in one table: setup mistakes,
runner bugs, invalid runs and bad behaviour of the delivery Ways. Each row links
to the journal entry or decision where the full story is.

The most important column is the class:

| Class | Meaning | What happens to the run |
|---|---|---|
| instrument | The measurement or the setup failed: a bug, a wrong setting, a busy machine | The run is INVALID, kept on disk and repeated. The fix goes into the setup |
| approach | A delivery Way behaved badly: a missed change, failed requests, no recovery | The run stays VALID. The behaviour is a result of the thesis and stays in the data |

The difference matters because excluding approach failures would make a weak Way
look better. The rule is in the [experiment plan](../docs/experiment-plan.md#failure-handling).

State on 2026-12-06: 72 failures, 60 of the instrument and 12 of an
approach. The approach failures that a documented tool setting fixes are the
reason for the [hardened profile](../docs/DECISIONS.md#2026-11-29-every-way-is-measured-in-a-default-and-a-hardened-profile).

## How to add a failure

Add one row at the end, on the day it happens, with the date, the scenario and
Way (or `setup`), what failed with numbers, the cause if known ("Not found" if
not), the class, what was done ("Open" if nothing yet), and the source. A failure
whose cause is still open also goes into the open points of its journal entry.

## The log

| Date | Where | What failed | Cause | Class | What was done | Source |
|---|---|---|---|---|---|---|
| 2026-10-11 | setup, probe-service | The validation endpoint crashed with 500 for `timeoutMs` "abc" before validation could run | `timeoutMs` was bound as a number | instrument | Read as text and checked by hand, answers `503 INVALID` | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-11 | setup, Way A | The first `rollout restart` hung: one new pod stayed Pending, old pods kept serving v1 with no error or alert | Topology spread counted the tainted control-plane node | instrument | `nodeTaintsPolicy: Honor` | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-11 | setup, Way A | Two new pods landed on thesis-worker3 and none on thesis-worker2 | The spread rule also counted old pods that were about to stop | instrument | `matchLabelKeys: [pod-template-hash]` | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-11 | setup | `docker run` failed with "pull access denied" | The image was not built yet, so Docker looked on Docker Hub | instrument | Build the image first | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-11 | setup | `kubectl apply` did not reset the patched ConfigMap to v1 | apply only changes fields that differ from the last apply | instrument | Delete the namespace to reset | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-11 | Way A, by hand | A ConfigMap change from v1 to v2 had no effect, every replica kept answering v1 | Environment variables are read once at process start and nothing restarted the pods | approach | Reloader as the trigger | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-11 | setup, measurement | A curl loop could not measure the window: no timestamps, one request at a time, failed answers dropped | Ad hoc tool | instrument | The Java experiment runner | [01](journal/01-setup-and-first-experiment.md) |
| 2026-10-15 | setup, Way B | The old Way B manifest could never have worked: replicas would answer `UNSET` | `configtree:` uses file names as property names, and the keys were short | instrument | ConfigMap keys are full property names | [02](journal/02-way-b-and-automatic-triggers.md) |
| 2026-10-17 | Way B, by hand | Mounted files changed to v2, the service kept answering v1 | Spring does not re-read files without `/actuator/refresh` | approach | The Configuration Watcher as the trigger | [02](journal/02-way-b-and-automatic-triggers.md) |
| 2026-10-17 | Way B | The first automatic Way B change took 90 s, slower than Way A | The chosen `refreshDelay`, needed because of the kubelet delay | approach | Kubelet delay measured on 2026-11-06 (9.2 to 77.6 s), 90 s kept | [02](journal/02-way-b-and-automatic-triggers.md) |
| 2026-10-17 | setup, Way B | The Watcher image is amd64 only and runs emulated on the arm64 nodes | No arm64 image published | instrument | Official image kept, emulation stated next to Way B results | [02](journal/02-way-b-and-automatic-triggers.md) |
| 2026-10-18 | setup, Way B | The Watcher would have started cold in every Way B run while Reloader stayed warm | The namespace `thesis` is deleted every run | instrument | Both triggers moved to `platform` | [02](journal/02-way-b-and-automatic-triggers.md) |
| 2026-10-24 | runner | The first 10 s run had a p99 of 777 ms instead of about 15 ms | The runner's own JVM warming up | instrument | Warm-up before the change | [03](journal/03-experiment-runner.md) |
| 2026-10-24 | runner | Without `Connection: close`, 300 of 301 requests went to one pod | The JDK client reuses connections; kube-proxy picks a pod per connection | instrument | A new connection per request | [03](journal/03-experiment-runner.md) |
| 2026-10-24 | runner | At 20 req/s one pod went unobserved for 1 251 ms | Random pod choice by kube-proxy | instrument | Coverage check under 1 000 ms per pod, 50 req/s | [03](journal/03-experiment-runner.md) |
| 2026-10-24 | runner build | `pom.xml` in the package folder, empty shade goals, a file never saved but the build passed | IDE and paste mistakes | instrument | Fixed | [03](journal/03-experiment-runner.md) |
| 2026-10-25 | runner data | Times written as `1.79E12`; run id in local time, start time in UTC | Absolute times from Jackson, mixed time zones | instrument | Times in ms since run start, time zones documented | [03](journal/03-experiment-runner.md) |
| 2026-11-03 | runner, Way B | A run patched `configVersion` instead of `demo.configVersion`: all answers stayed old and the run still said VALID | Wrong key; only coverage was checked | instrument | "New version never observed" is checked | [04](journal/04-change-and-window-detection.md) |
| 2026-11-03 | runner | A failure burst at 30.0 s was not counted; only the wrapper exception was logged | Failures counted only near convergence | instrument | Every failure after the change counts, cause recorded | [04](journal/04-change-and-window-detection.md) |
| 2026-11-03 | S1 pilot, Way A | 41 of 6 251 requests failed (33 in a rerun) with 2 s timeouts during the rolling restart | kube-proxy still routed new connections to stopping pods | approach | `preStop` sleep of 5 s: 0 failures | [04](journal/04-change-and-window-detection.md) |
| 2026-11-03 | setup, switching Ways | Reloader added its variable to Way B pods after a switch from Way A | `kubectl apply` keeps fields it did not write | instrument | Delete the Deployment before applying another Way | [04](journal/04-change-and-window-detection.md) |
| 2026-11-06 | setup, Way A | The first apply put Reloader back into `default` | The manifest still said `default` | instrument | `kubectl delete -f` before editing the namespace | [05](journal/05-platform-namespace-and-kubelet-delay.md) |
| 2026-11-06 | Way B | After the move to `platform` the Watcher silently stopped refreshing; the run was INVALID | Watcher discovery searches only its own namespace | instrument | `SPRING_CLOUD_KUBERNETES_DISCOVERY_NAMESPACES_0=thesis` | [05](journal/05-platform-namespace-and-kubelet-delay.md) |
| 2026-11-06 | runner, Way B | One pod unobserved for 1 216 ms, over the limit | Not found | instrument | Watched in later runs | [05](journal/05-platform-namespace-and-kubelet-delay.md) |
| 2026-11-07 | smoke, Way A | A new pod answered nothing for 1.3 s after convergence; the run was INVALID | Strict coverage rule; answers were slow, not lost | instrument | Campaigns repeat invalid runs; since 2026-11-15 a gap after the change is a flag | [decisions](../docs/DECISIONS.md) |
| 2026-11-15 | pilot, all Ways | Propagation counted from the end of the whole change command (4 082 ms for Way C); versions chained; phase lengths per Way | Pilot design | instrument | Protocol version 1: `T0` at the end of the commit, fresh deployment, fixed phases | [decisions](../docs/DECISIONS.md) |
| 2026-11-15 | S1 smoke | The fingerprint listed image 0.1.0 | Taken before the first run, from old pods | instrument | Image read from each run's `cluster.json` | [06](journal/06-experiment-protocol.md) |
| 2026-11-15 | S2 smoke, Way B | All 3 pods served the invalid v2, then every request failed; the fix was never observed | The Watcher refreshes only ready pods, and the gate made all pods unready | approach | Result; `way-b-hardened` recovers (R1 about 92 s on 2026-12-05) | [07](journal/07-way-b-gate-deadlock.md) |
| 2026-11-15 | S2 smoke, Way C | All 3 pods took the invalid v2 and went unready: 5 797 failed requests, longest outage 108.36 s | A bus refresh reaches all replicas within seconds | approach | Result, no tool setting fixes it | [06](journal/06-experiment-protocol.md) |
| 2026-11-15 | S3 smoke, Way A | With Reloader down the commit changed nothing, and 2 pods stayed on v1 after it came back (`LOST_UPDATE`) | Reloader ignores a change made while it was down | approach | `way-a-hardened` caught up after 35.8 s on 2026-12-05 | [06](journal/06-experiment-protocol.md) |
| 2026-11-15 | S3 smoke, Way C | The trigger failed during the outage; all 3 attempts INVALID, exit code 2 | The failed-trigger rule and a blocking step executor | instrument | `TRIGGER_FAILED` flag, 15 s trigger timeout | [06](journal/06-experiment-protocol.md) |
| 2026-11-15 | evaluator | `v0` answers made runs INVALID; P2 and C1 empty or exact when they were open | Gaps in the failure table and the formulas | instrument | `UNCONFIGURED` flag, P2 and C1 censored | [08](journal/08-open-points-in-the-runner.md) |
| 2026-11-19 | Way B | The Watcher refreshes every labelled ConfigMap when it starts, so a restart shortly before a commit shortens propagation | The Watcher treats every ConfigMap as new at start | approach | Stated in the thesis notes | [07](journal/07-way-b-gate-deadlock.md) |
| 2026-11-19 | Way B, by hand | The Watcher was restarted 12 s before a commit, so v2 came after 78 s instead of 90 s | A restart is a delivery event | instrument | Wait over 90 s after a Watcher restart | [07](journal/07-way-b-gate-deadlock.md) |
| 2026-11-19 | Way B, tooling | At normal log level a refresh that reached 3 pods and one that reached none look the same | Send lines are logged at DEBUG only | instrument | Debug logging, then Loki | [07](journal/07-way-b-gate-deadlock.md) |
| 2026-11-19 | S3 smoke, Ways A and B | 2 of 5 runs INVALID for schedule lag (max 260 ms) | The machine was in use during the campaign | instrument | Runs repeated; machine kept quiet | [08](journal/08-open-points-in-the-runner.md) |
| 2026-11-19 | runner | No rule checks that a step starts on time | Design gap | instrument | Open | [08](journal/08-open-points-in-the-runner.md) |
| 2026-11-20 | Loki | The namespace came after `loki.yaml` | `kubectl apply -f dir/` reads files in alphabetical order | instrument | `00-namespace.yaml` | [09](journal/09-loki-and-grafana.md) |
| 2026-11-20 | Loki | Results loaded with 204 but invisible in queries | A look-back setting | instrument | `query_store_max_look_back_period: -1` | [09](journal/09-loki-and-grafana.md) |
| 2026-11-20 | Loki | Every run stored twice | The exporter's existence check failed because of the issue before | instrument | WAL deleted, reloaded | [09](journal/09-loki-and-grafana.md) |
| 2026-11-20 | runner tests | 11 old tests failed after a new test class | A JDK property is read once, at first HTTP client use | instrument | The test class sets it in a static block | [09](journal/09-loki-and-grafana.md) |
| 2026-11-20 | Grafana | The pod timeline was grey | Grafana ignores value mappings when a thresholds block exists | instrument | Thresholds removed | [09](journal/09-loki-and-grafana.md) |
| 2026-11-21 | Argo CD install | The ClusterRoleBinding pointed to namespace `argocd` | Kustomize `namespace` does not change that field | instrument | A patch sets `platform` | [10](journal/10-way-d-argo-cd-and-helm.md) |
| 2026-11-21 | setup, Git | The local config repository was two commits behind after a merge on GitHub | Manual merge | instrument | `git pull --ff-only` | [10](journal/10-way-d-argo-cd-and-helm.md) |
| 2026-11-21 | runner tests | 24 tests failed when Way D was added | Tests counted three approaches | instrument | Expected values updated | [10](journal/10-way-d-argo-cd-and-helm.md) |
| 2026-11-21 | setup, Way A | `kubectl apply` says `configured` instead of `unchanged` | Not found | instrument | Open | [10](journal/10-way-d-argo-cd-and-helm.md) |
| 2026-11-21 | S5 design | `deletePod` would have made S5 random | Two ReplicaSets during a stopped rollout | instrument | New step `deleteReadyPod` | [11](journal/11-scenarios-from-incident-reports.md) |
| 2026-11-21 | setup | The cluster did not answer | Docker Desktop was not running | instrument | Started Docker | [11](journal/11-scenarios-from-incident-reports.md) |
| 2026-11-21 | S4 smoke, Way C | I expected the commit to push back the second one, but commit and trigger took 4.5 s | Wrong assumption | instrument | Recorded | [11](journal/11-scenarios-from-incident-reports.md) |
| 2026-11-21 | S4 smoke, Way A | Three versions served at once (505 answers with v2) | A second rollout started while the first ran | approach | Result | [11](journal/11-scenarios-from-incident-reports.md) |
| 2026-11-21 | S5 smoke, Ways A and D | The replacement pod read the invalid value and never became ready; 2 replicas until the fix | Pods read ConfigMaps with fixed names at start | approach | Result | [11](journal/11-scenarios-from-incident-reports.md) |
| 2026-11-21 | S5 smoke, Way B | No recovery, 2 replicas exposed | The gate deadlock of S2 | approach | `way-b-hardened` (R1 92.4 s on 2026-12-05) | [11](journal/11-scenarios-from-incident-reports.md) |
| 2026-11-28 | S1 smoke | The campaign stopped before its first run: the protocol said image 0.2.0 | Protocol file not updated with the image | instrument | Protocol file set to 0.3.0 | [12](journal/12-database-behind-the-probe-service.md) |
| 2026-11-28 | database | Each run added about 12 000 rows and nothing removed them | No cleanup step | instrument | The runner empties `probe_request` before every run | [12](journal/12-database-behind-the-probe-service.md) |
| 2026-11-28 | probe-service tests | Mockito warned that it attaches itself, which a later JDK forbids | Dynamic agent loading | instrument | Mockito as a Java agent at JVM start | [decisions](../docs/DECISIONS.md) |
| 2026-11-28 | protocol | `protocolVersion` stayed 1 through Way D, S4, S5, the database and image 0.3.0 | Version not raised on changes | instrument | Protocol version 2 frozen | [13](journal/13-protocol-version-2.md) |
| 2026-11-28 | S2 smoke, Way D | First attempt INVALID for schedule lag (max 128.2 ms) | Not found | instrument | Second attempt VALID | [12](journal/12-database-behind-the-probe-service.md) |
| 2026-11-28 | S3 smoke | The campaign stopped: a late Argo CD sync replaced the Way B Deployment during setup | Way D's Application kept auto sync with a pending revision | instrument | The Application is deleted at every run start; rerun 4 of 4 VALID | [12](journal/12-database-behind-the-probe-service.md) |
| 2026-11-28 | S3 smoke, Way D | No pod reached v2 inside the run (`LOST_UPDATE`) | Argo CD skipped auto sync while the repo server was not ready and waited for its resync; the run ended 150 s after `infraUp` | instrument | Protocol version 4 watches longer; caught up at 400.5 s on 2026-12-05 | [12](journal/12-database-behind-the-probe-service.md) |
| 2026-11-29 | all Ways | The tools of all four Ways ran in every run; Argo CD acted on another Way's Deployment | One shared cluster | instrument | Protocol version 3 runs only the tools of the Way under test | [14](journal/14-only-the-tools-of-one-way.md) |
| 2026-11-29 | S1 smoke, runner | A runner stopped by hand left the tools at 0 | `rollout status` on a Deployment scaled to 0 returns while pods still stop | instrument | `kubectl wait --for=delete pod` | [14](journal/14-only-the-tools-of-one-way.md) |
| 2026-11-29 | S3, Way C | `busrefresh` failed while Config Server was down and was never repeated; 2 pods stayed on v1 | Nobody repeats a failed pipeline step | instrument | Protocol version 4 repeats a failed trigger; caught up after 14.9 s on 2026-12-05 | [15](journal/15-final-plan-and-design-review.md) |
| 2026-11-29 | S3, Way C | A pod started during the outage gave up after 6 tries in about 9 s and answered only after `infraUp` | Default client retry | approach | `way-c-hardened` with 100 retries and fail-fast | [15](journal/15-final-plan-and-design-review.md) |
| 2026-11-29 | runner | The database was not checked before the load, so a database fault would look like a delivery fault | Missing check | instrument | Protocol version 4 checks the database pod | [16](journal/16-protocol-version-4-built.md) |
| 2026-11-29 | version 4 design | Six design errors found in review: window too short, override by scenario name, repeat as a step, and others | Found before the build | instrument | Fixed in the design | [15](journal/15-final-plan-and-design-review.md) |
| 2026-11-29 | runner tests | A fixture used `"COMMIT"`, the runner writes `"commit"` | Written from memory | instrument | Fixture from the real format | [16](journal/16-protocol-version-4-built.md) |
| 2026-11-29 | O1 and O2 | Hardened Watcher pods were charged to the default Watcher | Matching by name prefix | instrument | At most two name parts after the tool name | [17](journal/17-hardened-variants-built.md) |
| 2026-11-29 | hardened setup | No runbook applied the hardened tools; a message said every approach was up | Found in review | instrument | Runbook step and message fixed | [17](journal/17-hardened-variants-built.md) |
| 2026-12-05 | S1 smoke, Way D | F1 of 1150 in the first run, 46 in the second | A quiet first baseline (p99 10.9 ms against 13 to 15 ms) | instrument | Secondary metric F4; on 2026-12-06 the noise floor F5 | [18](journal/18-first-smoke-run-on-protocol-version-4.md) |
| 2026-12-05 | S3 smoke, Way D | Catch-up after 400.5 s, only 20 s inside the 420 s window | The window was based on an assumed worst case of 300 s | instrument | Window 600 s for every Way | [18](journal/18-first-smoke-run-on-protocol-version-4.md) |
| 2026-12-05 | smoke night | S3 ran 1 block instead of 3, no Loki load, the loop's rules were outside Git | Ad hoc loop | instrument | `tools/run-campaigns.sh`; S3 with 3 blocks still open. S1 and the hardened control were in Loki after all, S2 to S5 loaded on 2026-12-06 | [18](journal/18-first-smoke-run-on-protocol-version-4.md), [21](journal/21-grafana-dashboards.md) |
| 2026-12-06 | design, Ways B and C | Ways B and C had no `preStop`, while S3 and S5 delete a pod in every Way | The sleep was added for rolling restarts, which B and C never do | instrument | Same 5 s `preStop` on all four Ways | [20](journal/20-method-review-fixes.md) |
| 2026-12-06 | Grafana | The UI kept loading; health showed `"database": "failing"` and the pod was not ready | 512 MiB limit; the 520 MB of plugins in Grafana 13 kept the pod at its limit, so the kernel reread files all the time | instrument | Memory limit 1 GiB | [21](journal/21-grafana-dashboards.md) |

## Borderline cases

- Way D's `LOST_UPDATE` in S3 (2026-11-28) and Way C's failed `busrefresh`
  (2026-11-29) are classed as instrument, as in
  [journal entry 15](journal/15-final-plan-and-design-review.md): the protocol
  watched too briefly and did not repeat a visibly failed step, which an operator
  would have done. The slow catch-up of Argo CD itself stays a result of Way D.
- Way B's 90 s delay and the Watcher's refresh at start are classed as approach.
  They come from the tool and its settings, not from the runner.
- Dates of entries 01 to 05 are the dates of the matching decision entries,
  because those journal entries give only the month.
