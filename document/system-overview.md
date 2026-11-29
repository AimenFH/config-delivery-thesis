# System overview in six figures

A guided tour for a developer or DevOps engineer who is new to the project. It
explains what each part does and what you have to know before you change it. The
details live in the documents linked from each section.

State: 2026-11-29. Protocol version 4 is the current one and is built,
including the hardened variants ([journal entries 16 and 17](journal/16-protocol-version-4-built.md)).
The figures below show protocol version 3; version 4 adds the longer S3
observation, the repeated trigger and the hardened tools on top of it.

## What the project measures

One question: how fast and how safely does a configuration change reach all
three replicas of a Spring Boot service on Kubernetes? The service under test,
probe-service, only reports which configuration it runs right now. The experiment
runner sends it 50 requests per second and reads from the answers when every
replica has the new version and how long the replicas disagree.

## 1. What runs where

![System overview: runner, GitHub, and the four namespaces of the kind cluster](figures/01-system-overview.svg)

| Part | Location | Role |
|---|---|---|
| Experiment runner | `tools/experiment-runner/` | Sends the load, runs the scenario steps, writes and evaluates the results. Runs outside the cluster, so every timestamp comes from one clock |
| Namespace `thesis` | `deploy/way-*/` | probe-service with 3 replicas, one per worker node, and the ConfigMap `demo-config` |
| Namespace `platform` | `deploy/platform/`, `deploy/reloader/` | The delivery tools of the four Ways. Since protocol version 3 only the tools of the Way under test run, the others are scaled to 0 |
| Namespace `data` | `deploy/data/` | One PostgreSQL 17.2. probe-service writes one row per request. It is not a configuration source |
| Namespace `monitoring` | `deploy/monitoring/` | Loki, Alloy and Grafana for logs. Not part of what is measured |
| GitHub config repo | outside the cluster | The source of truth for Way C (Config Server) and Way D (branch `way-d`, read by Argo CD) |

The service, the replicas and the database are the same in every Way. Only the
tool in `platform` that carries a change differs. More in
[Architecture](architecture.md#overview).

## 2. Inside one pod

![Inside one pod: the request path and the readiness path share ConfigRules](figures/02-inside-one-pod.svg)

A pod has two paths through the code.

The request path is `GET /probe`. `ProbeController` asks `ConfigRules` for the
timeout, and `ProbeRequestRepository.save()` sets PostgreSQL's
`statement_timeout` to that value and inserts one row into `probe_request`. The
answer holds `value`, `configVersion`, `pod`, `startedAt` and `servedAt`. When
the database fails, the pod answers `503 {"error":"database"}`.

The readiness path is the kubelet's probe of `/actuator/health/readiness` every
2 s. With `CONFIG_GATE_ENABLED=true` the readiness group contains
`ConfigGateHealthIndicator`, which reports DOWN while `ConfigRules.violations()`
is not empty. A pod that is not ready gets no traffic from the Service.

| Class | Job |
|---|---|
| `ConfigRules` | Holds `demo.timeoutMs` and `demo.configVersion`. `violations()` reports a timeout outside 100 to 30000 ms, a timeout that is not a number, or a version that does not match `v<number>`. `effectiveTimeoutMs()` falls back to 1000 ms for a bad value |
| `ProbeController` | `GET /probe`. Turns database errors into 503 |
| `ConfigHealth` | `GET /config-health`: 200 `VALID` or 503 `INVALID` with the violations. For people and the runner, Kubernetes does not call it |
| `ConfigGateHealthIndicator` | Exists only when `CONFIG_GATE_ENABLED=true`. The runner sets the variable per scenario |
| `PodIdentity` | Pod name from `HOSTNAME` and the start time of the process |
| `ProbeRequestRepository` | Plain JDBC with `JdbcClient`. Flyway creates the table at startup |
| `ProbeResponse`, `ProbeRequest` | Records for the answer and for one row |

What a developer has to know:

- `@RefreshScope` decides what a refresh changes. `ProbeController` and
  `ConfigRules` carry it, so Spring rebuilds them with the new values after a
  refresh. A bean that reads `@Value` without it keeps the old value until the
  pod restarts.
- `PodIdentity` has no `@RefreshScope` on purpose. A new `startedAt` means a
  restart, an unchanged `startedAt` with a new `configVersion` means a refresh.
- An invalid configuration does not break `/probe`, because the timeout falls
  back to 1000 ms. Only `/config-health` and, with the gate on, readiness show
  the problem.
- The configured timeout is used in every request as the database query
  timeout, so a configuration value takes part in real work.
- The database is not in the readiness group. A pod without its database stays
  ready and answers 503, in every Way alike. The reason is in
  [DECISIONS.md](../docs/DECISIONS.md#2026-11-28-the-database-stays-out-of-the-readiness-group).

Every endpoint is described in the [Probe service API](probe-api.md).

## 3. The four Ways

![The four Ways compared: source, how config enters the pod, activation, result](figures/03-four-ways.svg)

The Ways fall into two families. Way A and Way D read the configuration once,
when the process starts, so a change needs new pods and a rolling restart. Way B
and Way C read it again while the pod runs, so the pods stay and only the
`@RefreshScope` beans are rebuilt. The runner tells the families apart from
outside by `startedAt`.

| Way | Weak spot to watch |
|---|---|
| A | Reloader must be running when the ConfigMap changes. A change made while it is down is not applied later |
| B | The Watcher waits `refreshDelay` (90 s). It has to be longer than the slowest kubelet needs to rewrite the mounted files, or a pod re-reads the old files |
| C | Pods need the Config Server, and through it GitHub, to start at all. The refresh needs RabbitMQ |
| D | Needs Argo CD and GitHub. After an outage Argo CD waits for its next resync before it applies a change |

Sequence diagrams of each Way are in
[Architecture](architecture.md#the-four-configuration-paths).

## 4. The readiness gate with an invalid configuration

![Readiness gate: restart Ways keep serving v1, refresh Ways lose all endpoints](figures/04-readiness-gate.svg)

This is scenario S2, and S5 adds a pod restart to it. The same gate has opposite
effects in the two families.

In Way A and Way D only the first new pod gets the invalid v2. It never becomes
ready, and with `maxUnavailable: 0` the rollout stops there. The three old pods
keep serving v1, and the fix v3 rolls out normally.

In Way B and Way C every running pod reloads v2 at nearly the same moment, all
three become not ready, and the Service has no endpoints left. The fix then
reaches the pods in Way C over RabbitMQ. In Way B it does not, because the
Watcher sends its refresh only to pods that the Service lists as ready, and there
are none. Details in [journal entry 07](journal/07-way-b-gate-deadlock.md).

The hardened profile, designed but not built, gives Way B the documented setting
for this case: the Watcher also refreshes pods that are not ready. See
[Architecture](architecture.md#default-and-hardened-variants).

## 5. The experiment runner

![Experiment runner: input files, Campaign, executors, adapter, RunRecord, Evaluator](figures/05-experiment-runner.svg)

The runner has a fixed core and one adapter. The core knows no Way by name.
Everything specific to a Way is in `approaches/way-x/approach.json`, and
`CommandAdapter` runs its commands `deploy`, `reset`, `commit` and `trigger`.
Adding a Way means adding a descriptor and its manifests, not changing the core.

`InvariantCheck` stops a campaign when a Way changes anything that must be the
same for all: replicas, image, resources, readiness probe, Service or the gate
setting. `Evaluator` computes every metric from the files of `RunRecord` only, so
a campaign folder can be evaluated again later with `--evaluate`.

Arguments, input files and exit codes are in [Experiment runner](runner.md).
Every class is in the [code walkthrough](code-walkthrough.md).

## 6. One run over time

![Timeline of one S1 run: preparation, warm-up, baseline, observation](figures/06-run-timeline.svg)

Each run starts from scratch. The runner turns off the tools of the other Ways,
empties the table `probe_request`, resets the source to v1, deploys, waits 100 s
and checks the invariants. Only then does the load start, and it runs through
warm-up, baseline and observation.

The delivery clock starts at `T0`, when the commit is done. Every wait after that
counts as delivery time: Reloader's reaction, the Watcher's 90 s, Way C's
`busrefresh` call or Argo CD's sync.

| Scenario | Steps after the baseline |
|---|---|
| S1 valid change | commit v2 |
| S2 invalid configuration | commit invalid v2, fix v3 120 s later, gate on |
| S3 infrastructure outage | tools down, commit v2, delete a pod, tools up |
| S4 rapid changes | commit v2, commit v3 10 s later |
| S5 invalid configuration and restart | S2 plus deleting a ready pod at 60 s |

Protocol version 4 will observe S3 for 420 s after the tools come back and will
repeat a trigger that failed during the outage. See
[Architecture](architecture.md#protocol-version-4-and-the-hardened-profile).

## What DevOps has to know

- The image is the same for all Ways. Environment variables switch behavior:
  `CONFIG_CLIENT_ENABLED`, `BUS_ENABLED`, `CONFIG_GATE_ENABLED`, and `DB_URL`,
  `DB_USER`, `DB_PASSWORD` from the Secret `probe-db`.
- `server.shutdown: graceful` lets a pod finish open requests during a rolling
  restart. `hikari.connection-timeout: 1000` makes a database outage fail within
  a second with a 503.
- `/actuator/refresh` is open without authentication, and `application.yml` has
  default passwords for RabbitMQ and the database. Acceptable in the lab, listed
  as limitations for the thesis.
- `/actuator/prometheus` is exposed for metrics.
- Port 30080 reaches only ready pods. To look at a pod that is not ready, use
  `kubectl port-forward` to that pod.

The full list of limitations is in
[Architecture](architecture.md#known-limitations).

## Regenerating the figures

The SVG files in `figures/` are generated by `figures/make_figures.py`. Edit the
script, not the SVG files, then run it and open the result in a browser:

```bash
python3 document/figures/make_figures.py
```

Expected output: `written`, and the six SVG files are replaced. The figures have
a white background so they read the same in GitHub, IntelliJ and a PDF export.
