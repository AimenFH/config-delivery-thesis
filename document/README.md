# Project documentation

Documentation for the master thesis *Configuration Delivery in Replicated Spring Boot
Microservices on Kubernetes: A Reference Architecture, Controlled Experiments, and an
Evidence-Based Decision Model*.

The main quantity the thesis measures is the inconsistency window: how long replicas
of the same service answer with different configuration versions after a change.
This folder explains how the measurement setup is built, how to run it, and what I
have learned so far.

## Quick start: see the inconsistency window in 5 minutes

You need Docker Desktop (running), `kind`, `kubectl`, Java 21 or newer, and Maven.

From the repository root:

```bash
kind create cluster --config deploy/kind/kind-cluster.yaml
```

```bash
(cd services/probe-service && mvn -q -DskipTests package && docker build -t probe-service:0.3.0 .)
```

```bash
kind load docker-image probe-service:0.3.0 --name thesis
```

probe-service writes every request to PostgreSQL and does not start without it,
so the database comes first:

```bash
kubectl apply -f deploy/data/ && kubectl -n data rollout status statefulset/postgres --timeout=120s
```

```bash
kubectl apply -f deploy/namespace.yaml && kubectl apply -f deploy/probe-db-secret.yaml && kubectl apply -f deploy/way-a-envvar/
```

```bash
kubectl -n thesis rollout status deployment/probe-service
```

Check that it answers:

```bash
curl -s localhost:30080/probe
```

The response should contain `"configVersion":"v1"`. To watch the window itself,
follow [the Way A runbook](runbook-way-a.md#3-run-the-experiment).

## Documents

| Document | Read it when you want to |
|---|---|
| [System overview in six figures](system-overview.md) | get the whole picture first: what runs where, one request inside a pod, the four Ways, the readiness gate, the runner and one run |
| [Presentation](presentation/README.md) | build the slide deck of the interim presentation, for presenting and for submission |
| [Architecture](architecture.md) | understand how the setup is built and why: the fixed core, the adapter boundary, the timeline of a run, the five scenarios |
| [Failures log](failures.md) | look up everything that went wrong so far, its cause, whether the instrument or the approach failed, and what was done |
| [Explainer: method review of 6 December](explainers/2026-12-06-method-review.html) | learn the nine fixes of 6 December with diagrams, small simulations and a quiz |
| [Related work](related-work.md) | see what docs and papers say about each delivery approach, the few published propagation numbers, and the variants left out |
| [Probe service API](probe-api.md) | know what each endpoint returns and how the readiness gate works |
| [Experiment runner](runner.md) | know the arguments, the input files, the files of a campaign and the exit codes |
| [Runbook: experiment 1](runbook-experiment-1.md) | run a smoke or full campaign, evaluate a folder again, add an approach or a scenario, fix a stopped campaign |
| [Runbook: Way A experiment](runbook-way-a.md) | set up the cluster and run Way A by hand |
| [Runbook: Way D with Argo CD and Helm](runbook-way-d.md) | install Argo CD, put the Helm chart into Git and change a configuration through a commit |
| [Runbook: logs and results in Grafana](runbook-monitoring.md) | install Loki, Alloy and Grafana, read the pod logs, load a campaign and look at a run |
| [Runbook: Grafana dashboards](runbook-grafana-dashboards.md) | read the five dashboards, add a dropdown or a panel, keep the change in its file, take a figure |
| [Code walkthrough](code-walkthrough.md) | learn the code: every class, every metric with a worked example, one run from `main` to `summary.csv` |
| [Experiment plan](../docs/experiment-plan.md) | read the specification of protocol version 1 |
| [Design decisions](../docs/DECISIONS.md) | see each decision with the alternatives I rejected |
| [Results](../results/README.md) | find the result files and know which are committed |
| [Journal](journal/) | read what happened, what broke, and what I learned |

Journal entries:

| Entry | Milestone |
|---|---|
| [01](journal/01-setup-and-first-experiment.md) | Setup and first experiment |
| [02](journal/02-way-b-and-automatic-triggers.md) | Way B and automatic triggers |
| [03](journal/03-experiment-runner.md) | Experiment runner |
| [04](journal/04-change-and-window-detection.md) | Change and window detection |
| [05](journal/05-platform-namespace-and-kubelet-delay.md) | Platform namespace and kubelet delay |
| [06](journal/06-experiment-protocol.md) | Experiment protocol version 1 and the smoke campaigns |
| [07](journal/07-way-b-gate-deadlock.md) | Why Way B did not recover in S2 |
| [08](journal/08-open-points-in-the-runner.md) | Three open points closed in the runner |
| [09](journal/09-loki-and-grafana.md) | Logs and results in Grafana with Loki |
| [10](journal/10-way-d-argo-cd-and-helm.md) | Way D, GitOps with Argo CD and Helm |
| [11](journal/11-scenarios-from-incident-reports.md) | Two scenarios from incident reports |
| [12](journal/12-database-behind-the-probe-service.md) | A database behind the probe service |
| [13](journal/13-protocol-version-2.md) | Protocol version 2 for the full campaigns |
| [14](journal/14-only-the-tools-of-one-way.md) | Only the tools of one Way per run |
| [15](journal/15-final-plan-and-design-review.md) | Final plan and design review |
| [16](journal/16-protocol-version-4-built.md) | Protocol version 4 built |
| [17](journal/17-hardened-variants-built.md) | Hardened variants built |
| [18](journal/18-first-smoke-run-on-protocol-version-4.md) | First smoke run on protocol version 4 |
| [19](journal/19-fair-and-realistic-rule.md) | A rule for fair and realistic |
| [20](journal/20-method-review-fixes.md) | A method review, and nine fixes before the full campaigns |
| [21](journal/21-grafana-dashboards.md) | Grafana dashboards, built step by step |

## Project status

State on 2026-12-06.

| Part | State |
|---|---|
| Probe service | Working, version 0.3.0 on Spring Boot 4.2: writes one row to PostgreSQL per `GET /probe`, readiness gate behind `CONFIG_GATE_ENABLED` |
| Local cluster (kind, 1 control plane and 3 workers) | Working |
| Way A: environment variables and rolling restart | Working; restart triggered by Reloader, 5 s `preStop` delay |
| Way B: mounted ConfigMap and runtime refresh | Working; refresh triggered by the Configuration Watcher, `refreshDelay` 90 s; 5 s `preStop` since 2026-12-06 |
| Way C: Config Server and Spring Cloud Bus | Working; Config Server reads a Git repository on GitHub, refresh over RabbitMQ; 5 s `preStop` since 2026-12-06 |
| Way D: GitOps with Argo CD and Helm | Working by hand: Argo CD 3.5.8 syncs a Helm chart from the branch `way-d`, a new value restarts the pods. In the protocol file since 2026-11-21. Run by the runner in the S4 and S5 smoke campaigns of that day, 2 runs, both VALID. On 2026-11-28 run in all five smoke campaigns with the database. The first S3 campaign stopped before Way B because of a late Argo CD sync; the rerun with the fix passed, see [journal entry 12](journal/12-database-behind-the-probe-service.md#s3-infrastructure-outage), and journal entries [10](journal/10-way-d-argo-cd-and-helm.md) and [11](journal/11-scenarios-from-incident-reports.md) |
| Shared `platform` namespace for all delivery components | Working |
| Experiment plan, protocol version 1 | Frozen on 2026-11-15. Used by the smoke campaigns |
| Protocol version 2 | Frozen on 2026-11-28 in `protocol/protocol-v2.json` for the full campaigns S1 to S5: four approaches, image 0.3.0, the database, the gate modes of 0.3.0, database not in the readiness group, see [journal entry 13](journal/13-protocol-version-2.md). Replaced by version 3 for all campaigns on 2026-11-29 |
| Protocol version 3 | Built on 2026-11-29 in `protocol/protocol-v3.json`: version 2 plus `infrastructureScope` `run`, so each run has only the tools of the Way under test. All ten campaign files use it. One Way D run checked on the cluster, VALID. The five smoke campaigns on it have not run, see [journal entry 14](journal/14-only-the-tools-of-one-way.md) |
| Protocol version 4 | Built on 2026-11-29 in `protocol/protocol-v4.json`, complete in the code: S3 observed 420 s after `infraUp`, a trigger that failed in the outage repeated after Way C's bus is ready, the database checked before the load, seven approaches. All twelve campaign files use it, each with its run set. The six smoke campaigns ran on 2026-12-05: 31 runs, all VALID, see [journal entry 18](journal/18-first-smoke-run-on-protocol-version-4.md). On 2026-12-06 the S3 observation after `infraUp` went from 420 s to 600 s for every Way, under the new rule that every Way runs as a real team would run it, see the [decision entry](../docs/DECISIONS.md#2026-12-06-every-way-runs-the-way-a-real-team-would-run-it-under-one-rule-for-all). Not yet run with 600 s. Frozen after the pilot on the work laptop. See journal entries [16](journal/16-protocol-version-4-built.md) and [17](journal/17-hardened-variants-built.md) |
| Hardened profile | Built on 2026-11-29: `way-a-hardened` in S3, `way-b-hardened` in S2 and S5, `way-c-hardened` in S3, all three in `s1-hardened-control`. Each fix checked by hand on the cluster, see [journal entry 17](journal/17-hardened-variants-built.md). In the smoke campaigns of 2026-12-05 each variant removed the failure of its default Way, and the S1 control showed no cost in propagation time, see [journal entry 18](journal/18-first-smoke-run-on-protocol-version-4.md). Not yet agreed with my professor |
| Experiment runner | Working: campaigns in randomized blocks, five scenarios, adapter per approach, resource sampling, 35 metrics computed from raw data, `--evaluate`, `--loki`. Three verdict and metric rules changed on 2026-11-19. S4 and S5 added on 2026-11-21. Since 2026-11-28 it refuses a protocol file whose name and `protocolVersion` disagree. Since 2026-11-29 it runs each Way with only its own tools under protocol version 3. 625 unit tests pass on 2026-11-29 with protocol version 4 and the hardened variants, and again on 2026-12-05. On 2026-12-06 the secondary metric F4 (slow requests at one threshold per campaign) and `tools/run-campaigns.sh` came in, 631 tests pass, see [journal entry 19](journal/19-fair-and-realistic-rule.md). Later on 2026-12-06 the noise floor F5 and an exact interval of the median in `summary.csv` came in, 640 tests pass, see [journal entry 20](journal/20-method-review-fixes.md) |
| Smoke campaign S1 valid change | Run on 2026-11-15 with three approaches: 6 runs, all VALID. Run again on 2026-11-28 with the database and four approaches: 8 runs, all VALID, see [journal entry 12](journal/12-database-behind-the-probe-service.md#smoke-campaign-with-the-database) |
| Smoke campaign S2 invalid configuration | Run: 3 runs, all VALID. Way B did not recover: the Watcher sends no refresh to pods that are not ready, see [journal entry 07](journal/07-way-b-gate-deadlock.md). Run again on 2026-11-28 with the database and four approaches: 4 valid runs of 5, one Way D attempt INVALID for schedule lag, same pattern as before, Ways A and C slower to recover, see [journal entry 12](journal/12-database-behind-the-probe-service.md#smoke-campaigns-s2-to-s5-with-the-database) |
| Smoke campaign S3 infrastructure outage | Run on 2026-11-15: Way A and Way B VALID, Way C INVALID in all 3 attempts, exit code 2. Run again on 2026-11-19 with the new rules: one valid run per approach, Way C VALID with `TRIGGER_FAILED`, two first attempts INVALID for schedule lag, see [journal entry 08](journal/08-open-points-in-the-runner.md). Run again on 2026-11-28 with the database: the Way D run VALID with `LOST_UPDATE`, then exit code 1 before Way B because Argo CD synced late into the next run. Fixed on 2026-11-29 with a runner step that deletes the Argo CD Application of Way D at every run start. The rerun had 4 runs, all VALID, Way C again with `TRIGGER_FAILED`, see [journal entry 12](journal/12-database-behind-the-probe-service.md#s3-rerun-with-the-release-step) |
| Scenario S4 rapid successive changes | Defined on 2026-11-21: scenario file, two campaign files, metrics Q1 to Q7 with unit tests. Smoke campaign run on 2026-11-21 with four approaches: 4 runs, all VALID, see [journal entry 11](journal/11-scenarios-from-incident-reports.md#s4). Run again on 2026-11-28 with the database: 4 runs, all VALID, Way A no longer served v2, see [journal entry 12](journal/12-database-behind-the-probe-service.md#s4-rapid-successive-changes), and the [decision entry](../docs/DECISIONS.md#2026-11-21-s4-commits-two-valid-changes-10-seconds-apart) |
| Scenario S5 invalid configuration and pod restart | Defined on 2026-11-21: scenario file, two campaign files, the new step `deleteReadyPod` with unit tests, metrics of S2. Smoke campaign run on 2026-11-21 with four approaches: 4 runs, all VALID. Ways A and D served with 2 replicas after the pod start, see [journal entry 11](journal/11-scenarios-from-incident-reports.md#s5). Run again on 2026-11-28 with the database: 4 runs, all VALID, same pattern, see [journal entry 12](journal/12-database-behind-the-probe-service.md#s5-invalid-configuration-and-pod-restart), and the [decision entry](../docs/DECISIONS.md#2026-11-21-s5-deletes-a-ready-pod-while-the-invalid-configuration-waits-at-the-source) |
| Smoke campaigns on protocol version 4 | Run on 2026-12-05, overnight: S1 to S5 and the S1 hardened control, 31 runs, all VALID, no campaign repeated. S3 ran with 1 block instead of the 3 of step L1, and the campaigns are not yet in Loki, see [journal entry 18](journal/18-first-smoke-run-on-protocol-version-4.md) |
| Full campaigns S1 to S5 | Not run. They are the last step, together with the decision model, and need about 31 hours with four approaches, about 44 hours with the hardened variants and the longer S3 of protocol version 4. They wait for the open points in journal entries [07](journal/07-way-b-gate-deadlock.md#open-points), [08](journal/08-open-points-in-the-runner.md#open-points), [09](journal/09-loki-and-grafana.md#open-points), [10](journal/10-way-d-argo-cd-and-helm.md#open-points) and [11](journal/11-scenarios-from-incident-reports.md#open-points) |
| Logs and results in Grafana with Loki and Alloy | Working in the namespace `monitoring`: pod logs of `thesis` and `platform`, results loaded with `tools/loki-load.sh`, metrics of every run included. The smoke campaigns of 5 December are loaded. All five dashboards are built: Run detail, Way comparison and Logs from Loki, Service inside and Cluster resources from Prometheus, which runs only while exploring, see [journal entry 09](journal/09-loki-and-grafana.md) and [21](journal/21-grafana-dashboards.md) |
| Database | Built on 2026-11-23: PostgreSQL 17.2 in the namespace `data`, probe-service 0.3.0 on Spring Boot 4.2 writes one row per `GET /probe`, all four Ways get the settings from the Secret `probe-db`. Applied by hand. Since 2026-11-28 the runner empties the table `probe_request` before every run and stops the campaign if that fails, see the [decision entry](../docs/DECISIONS.md#2026-11-28-the-runner-empties-the-probe_request-table-before-every-run). Run in the smoke campaigns S1 to S5 of 2026-11-28. Ways A and D take 8 to 17 s longer to converge or recover than with 0.2.0, see [journal entry 12](journal/12-database-behind-the-probe-service.md#smoke-campaigns-s2-to-s5-with-the-database) |
| Metrics with Prometheus | Not built. The runner reads resource data from the kubelet itself |
| Angular dashboard | Planned, last |
