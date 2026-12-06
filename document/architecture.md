# Architecture

## Context and goals

A configuration change is not atomic across replicas. While it propagates, replicas
of one service answer with different configuration versions. Nothing fails and
monitoring stays green, so the problem is invisible by default.

The setup has three goals:

1. Make the window observable: every response must say which replica answered
   and which configuration it used.
2. Measure it reliably: timestamps come from one clock, outside the cluster,
   at a constant request rate.
3. Compare the configuration approaches fairly: the same service, cluster and
   measurement are used for every approach. Only the configuration path changes.

Since protocol version 1 (2026-11-15) the third goal is enforced by the structure
of the code. The smoke campaigns up to 2026-11-28 used version 1. Version 2,
frozen on 2026-11-28 with four approaches, image 0.3.0 and the database
([decision](../docs/DECISIONS.md#2026-11-28-protocol-version-2-is-frozen-for-the-full-campaigns)),
was replaced on 2026-11-29 by version 3, which runs every Way with only its own
tools ([decision](../docs/DECISIONS.md#2026-11-29-protocol-version-3-runs-every-way-with-only-its-own-tools)).
All ten campaign files, smoke and full, point to version 3. Everything that measures is a fixed core. An approach is a folder
with manifests and one descriptor file, and the core reaches it only through an
adapter. The specification is [docs/experiment-plan.md](../docs/experiment-plan.md).

## Overview

```mermaid
flowchart LR
    runner["Experiment runner<br/>one clock, constant rate"]
    curl["curl / browser<br/>(manual tests)"]

    subgraph mac["Developer machine"]
        runner
        curl
    end

    subgraph kind["kind cluster 'thesis' (Docker)"]
        cp["control-plane<br/>NodePort 30080"]
        svc(["Service probe-service<br/>kube-proxy spreads connections"])
        subgraph nodes["Worker nodes"]
            p1["probe pod<br/>thesis-worker"]
            p2["probe pod<br/>thesis-worker2"]
            p3["probe pod<br/>thesis-worker3"]
        end
        cm[("ConfigMap<br/>demo-config")]
    end

    runner -- "GET /probe" --> cp
    curl -- "GET /probe" --> cp
    cp --> svc
    svc --> p1
    svc --> p2
    svc --> p3
    cm -. "config path<br/>(differs per Way)" .-> p1
    cm -.-> p2
    cm -.-> p3
```

### Components

| Component | Location | Role |
|---|---|---|
| probe-service | `services/probe-service/` | The object under study. Reports its config version, pod name and start time on every request. See [Probe service API](probe-api.md). |
| kind cluster | `deploy/kind/kind-cluster.yaml` | One control plane and three workers, so per-node effects can appear. |
| Namespace `thesis` | `deploy/namespace.yaml` | Holds every experiment object. Deleting it resets an experiment. |
| Way A manifests | `deploy/way-a-envvar/` | ConfigMap, Deployment with three replicas, NodePort Service. |
| Way B manifests | `deploy/way-b-volume/` | Same service, configuration mounted as files, ConfigMap labelled for the Watcher. |
| Way C manifests | `deploy/way-c-configserver/` | Same service, configuration fetched from the Config Server, Bus enabled. |
| Way D manifests | `deploy/way-d-gitops/` | The Argo CD Application and its project. The folder `chart/` is a copy of the Helm chart of the same service. Argo CD reads the chart from the branch `way-d` of the configuration repository. |
| Platform | `deploy/platform/`, `deploy/reloader/` | Namespace `platform` with the delivery components of all approaches: Reloader (Way A), the Configuration Watcher (Way B), Config Server and RabbitMQ (Way C), Argo CD (Way D, `deploy/platform/argocd/`). Installed once. Since protocol version 3 only the tools of the Way under test run; the others are scaled to 0. |
| Database | `deploy/data/`, `deploy/probe-db-secret.yaml` | Namespace `data` with one PostgreSQL 17.2 on the control-plane node. probe-service writes one row per `GET /probe` into `probe_request`. It is not a configuration source, and every Way reaches it in the same way through the Secret `probe-db`. See [journal entry 12](journal/12-database-behind-the-probe-service.md). |
| Config Server | `services/config-server/` | Spring Cloud Config Server that reads a Git repository on GitHub. |
| Monitoring | `deploy/monitoring/` | Namespace `monitoring` with Loki, Alloy and Grafana on the control-plane node. Keeps the pod logs and shows loaded results. It is not part of what is measured. See the [monitoring runbook](runbook-monitoring.md). |
| Experiment runner | `tools/experiment-runner/` | Measurement instrument and fixed core: campaigns, load, resource sampling, evaluation. See [Experiment runner](runner.md). |
| Protocol, scenarios, approaches, campaigns | `protocol/`, `scenarios/`, `approaches/`, `campaigns/` | The input files of a campaign. See [Input files](runner.md#input-files). |

## The fixed core and the adapter boundary

The diagram is the one of the plan.

```mermaid
flowchart TB
    subgraph core["Fixed core: identical for every approach"]
        protocol["protocol file<br/>every constant"]
        scen["scenario files<br/>S1 valid change, S2 invalid configuration, S3 outage,<br/>S4 rapid changes, S5 invalid configuration and restart"]
        campaign["Campaign<br/>randomized blocks, fresh deployment, retries"]
        steps["Step executor<br/>commit, infraDown, infraUp, deletePod, deleteReadyPod"]
        inv["InvariantCheck<br/>same workload and gate setting for all"]
        load["LoadGenerator and ProbeClient<br/>50 req/s on one clock"]
        res["ResourceSampler<br/>CPU and memory every 5 s"]
        raw[("raw data per run")]
        eval["Evaluator<br/>five criteria and scenario metrics from raw data"]
        out["runs.csv and summary.csv"]
    end

    adapter["DeliveryAdapter<br/>deploy, reset, commit, trigger, infrastructure"]

    subgraph approaches["approaches/: the only part that grows"]
        a["way-a<br/>environment variables, rolling restart"]
        b["way-b<br/>mounted files, refresh"]
        c["way-c<br/>Config Server on GitHub, Bus refresh"]
        d["way-d<br/>Helm chart on GitHub, Argo CD, rolling restart"]
        n["next approach"]
    end

    subgraph cluster["kind cluster"]
        svc["Service and 3 probe-service replicas<br/>image 0.3.0, readiness gate switch"]
        infra["platform namespace<br/>Reloader, Watcher, Config Server, RabbitMQ, Argo CD"]
    end

    protocol --> campaign
    scen --> campaign
    campaign --> inv
    campaign --> steps
    steps --> adapter
    steps -- "scale, delete pod" --> cluster
    adapter --> a
    adapter --> b
    adapter --> c
    adapter --> d
    adapter --> n
    approaches -. "kubectl, git" .-> cluster
    campaign --> load
    campaign --> res
    load -- "GET /probe" --> svc
    res -- "kubelet metrics" --> cluster
    load --> raw
    res --> raw
    raw --> eval
    eval --> out
```

The core holds no approach name, no ConfigMap name and no key. It knows the
workload only through the protocol file (namespace `thesis`, Deployment
`probe-service`) and an approach only through the interface `DeliveryAdapter`.
One class implements it, `CommandAdapter`, which runs the commands of a descriptor
file.

| Operation | Meaning | Timing counted |
|---|---|---|
| `deploy` | `kubectl apply -f` of the manifests. Result: 3 replicas serving v1 | No, before the run |
| `reset` | Put the configuration source back to v1 | No, before the run |
| `commit(payload)` | Make a `configVersion` and a `timeoutMs` the source of truth in one atomic change | Start is `t_cs`, end is `T0` |
| `trigger` | Optional. Whatever a webhook or operator would do after the commit | Yes, part of propagation |
| `sourceCheck` | Optional. A command whose duration shows how reachable the source is | No, stored in the meta file |
| `infrastructure` | Namespace and Deployment of each delivery component | Used for overhead and for the outage scenario |
| `declared` | Extra components, operator actions per change, RBAC scope, coupling | Reported as declared (O5) |

How the four approaches fill the contract:

| | Way A | Way B | Way C | Way D |
|---|---|---|---|---|
| Descriptor | `approaches/way-a/approach.json` | `approaches/way-b/approach.json` | `approaches/way-c/approach.json` | `approaches/way-d/approach.json` |
| `manifests` | `deploy/way-a-envvar` | `deploy/way-b-volume` | `deploy/way-c-configserver` | `deploy/way-d-gitops`, the Argo CD Application |
| `reset` | The `kubectl patch` of `commit` with v1 | The `kubectl patch` of `commit` with v1 | The commit script with v1 | `tools/way-d-reset.sh`: commit of v1, Application created again, wait for the sync |
| `commit` | `kubectl patch` of `configVersion` and `timeoutMs` in `demo-config` | `kubectl patch` of `demo.configVersion` and `demo.timeoutMs` in `demo-config` | `tools/way-c-commit.sh`: one Git commit, pushed to GitHub | `tools/way-d-commit.sh`: one Git commit to `values.yaml`, pushed to the branch `way-d` |
| `trigger` | none | none | `POST /actuator/busrefresh` inside the Config Server pod | `kubectl annotate` of the Application with a refresh request |
| `sourceCheck` | none | none | `git ls-remote` | `git ls-remote` |
| `infrastructure` | `platform/reloader-reloader` | `platform/config-watcher` | `platform/config-server`, `platform/rabbitmq` | `platform/argocd-application-controller`, `platform/argocd-repo-server`, `platform/argocd-redis` |

The descriptor has no field for rate, replicas, durations, repetitions or validity
rules, so an approach has no place to change the measurement.

Way D is the one approach where `deploy` does not create the pods. Argo CD creates
them from Git during `reset`, and `deploy` applies the Application file, which is
then unchanged. The fixed fields are checked on the live Deployment as for every
approach.

### What the core checks before every run

`InvariantCheck` reads the live Deployment, Service and pods and stops the
campaign if a fixed field differs from the protocol file.

| Fixed for all, checked | Free per approach |
|---|---|
| 3 replicas, 3 running pods, one per node | Environment variables other than `CONFIG_GATE_ENABLED`, volumes and mounts |
| Image `probe-service:0.3.0`, and the same image id in every run of a campaign | Labels and annotations |
| CPU and memory requests and limits | `preStop` and rollout strategy |
| Readiness probe path, port and period | Configuration source objects (ConfigMap, Git repository) |
| One topology spread constraint with the key, skew and policy of the protocol | Delivery components in `platform` |
| Service type, port, target port, node port and selector | Parameters of those components, for example `refreshDelay` |
| `CONFIG_GATE_ENABLED` equal to the gate of the scenario | |

The campaign also checks that every infrastructure Deployment of every approach
has at least one replica and all of them ready, so the background load is the same
in every run.

### Collection and evaluation are separate

A run produces a `RunRecord` with observations, resource samples, step times and
pod lists. `ResultWriter` saves it as four files. `Evaluator` computes every
metric from a `RunRecord` only. Because of that a campaign folder can be evaluated
again later with `--evaluate`, and the verdict of a run never depends on anything
that is not on disk.

## Timeline of one run

```
                       not measured                        measured on the runner clock
 _______________________________________________________   _____________________________________________________
|           |       |       |        |        |         | |          |            |                             |
| tools,    | empty | reset | deploy | settle | checks, | | warm-up  | baseline B | observation H               |
| delete    | table |       |        | 100 s  | steady  | | 30 s     | 60 s       | 150 s                       |
|___________|_______|_______|________|________|_________| |__________|____________|_____________________________|
                                                          0          30 s         t_cs  T0                      t_cs + 150 s
                                                                                  |     |
                                                                    commit starts  commit acknowledged, trigger fires

 load at 50 req/s:                                        |======================================================|
 resource samples every 5 s:                              |======================================================|
```

This is S1. Every run starts from a deleted Deployment and a source reset to v1,
so no approach carries state from the run before. Since protocol version 3 the
runner first turns off the tools of the other three Ways (scaled to 0 replicas)
and starts the tools of the Way under test, so each run has only what its Way
needs, as in a system where a team picked that Way. The source is reset before the
workload is deployed, so no trigger fires on a fresh Deployment. Between the
deletion and the reset the runner empties the table `probe_request`, so every
run starts with the same table size. The checks before the load are the
`InvariantCheck` and the steady check, two snapshots of 60 probes each.

| Symbol | Definition |
|---|---|
| `t_cs` | Start of the first `commit` command |
| `T0` | End of that command with exit code 0. The source of truth holds the new version |
| `B` | The 60 s before the start of the first step |
| `H` | The 150 s after the start of the first step |

The first step is due at 90 s. `B` and `H` are placed at the time it really
started, a few milliseconds later. In S1 and S2 the first step is the commit, so
`B` ends at `t_cs`. In S3 the first step is `infraDown` and the commit follows
30 s later. A request belongs to an interval by its intended send time.

Everything after `T0` is delivery time, whether a controller reacts or a trigger
is called. Way C's `busrefresh` call therefore counts, as the reaction times of
Reloader and the Watcher do.

## The five scenarios

A scenario is a file in `scenarios/` with timed steps. The steps and offsets are
the same for every approach, and the core executes them.

| Scenario | Question | Gate | Steps, offset from the end of the baseline | Load ends | Metrics |
|---|---|---|---|---|---|
| S1 valid change | The five criteria | off | 0 s commit v2 with `timeoutMs` 1000 | 240 s | P1 to O5 |
| S2 invalid configuration | Does a bad configuration reach traffic, what does it cost, how fast does the fix arrive | on | 0 s commit v2 with `timeoutMs` `abc`. 120 s commit v3 with `timeoutMs` 1000 | 360 s | E1 to E4, R1 |
| S3 infrastructure outage | What happens to a change and to a restarted pod while the delivery components are down | off | 0 s `infraDown`. 30 s commit v2. 60 s `deletePod`. 120 s `infraUp` | 360 s | U1 to U5 |
| S4 rapid successive changes | Do all replicas end on the last version when a second change follows 10 s after the first, and which versions are served in between | off | 0 s commit v2. 10 s commit v3, both with `timeoutMs` 1000 | 250 s | Q1 to Q7 |
| S5 invalid configuration and pod restart | What happens to a pod that starts while the invalid configuration is still in the source | on | 0 s commit v2 with `timeoutMs` `abc`. 60 s `deleteReadyPod`. 120 s commit v3 with `timeoutMs` 1000 | 360 s | E1 to E4, R1 |

The load runs for 150 s after the start of the last step, which gives 240 s in S1,
360 s in S2, S3 and S5, and 250 s in S4.

Every payload has its own version. The version in an answer therefore tells which
payload the answering pod runs, and the runner sees an invalid configuration from
outside without a new endpoint.

S2 runs with the [readiness gate](probe-api.md#the-readiness-gate) on. Without it
an invalid `timeoutMs` changes nothing in the service and S2 would repeat S1. The
120 s before the fix stand for the time an operator needs to notice. They are
fixed by the scenario and are not a result. Protocol version 2 keeps this gate,
which makes a pod not ready. A mode that keeps the last good values and stays
ready is not measured, see the
[decision](../docs/DECISIONS.md#2026-11-28-protocol-version-2-keeps-the-readiness-gate-that-makes-a-pod-unready).

In S3 `infraDown` scales the infrastructure Deployments of the approach under test
to 0 and `infraUp` scales them back. The core restores them at the end of every
run, also after an error, and the next run starts only when they are ready.

S5 is S2 with one step more. `deleteReadyPod` deletes the first pod by name
among the ready pods, where `deletePod` takes the first by name whether it is
ready or not. During a stopped rollout of Way A or Way D one pod is unready,
and S5 must delete a pod that serves. The value to compare with S2 is E4. The
reasons are in the
[decision entry](../docs/DECISIONS.md#2026-11-21-s5-deletes-a-ready-pod-while-the-invalid-configuration-waits-at-the-source).

S4 was added on 2026-11-21, after the plan was frozen. The steps of a scenario
run one after the other, so a commit that takes longer than 10 s pushes the
second commit back. Q7 records the real gap. The reasons for the scenario, the
incident reports behind it and the definitions of Q1 to Q7 are in the
[decision entry](../docs/DECISIONS.md#2026-11-21-s4-commits-two-valid-changes-10-seconds-apart).

The five criteria and the metric definitions of S1 to S3 are in the
[plan](../docs/experiment-plan.md#the-five-criteria). A worked example for every
metric is in the [code walkthrough](code-walkthrough.md#the-metrics). What the
approaches did in the smoke runs is in
[journal entry 06](journal/06-experiment-protocol.md).

## The four configuration paths

The service is identical in every approach. What changes is how configuration
reaches the running process and what makes it take effect.

| | Way A | Way B | Way C | Way D |
|---|---|---|---|---|
| Source | ConfigMap | ConfigMap | Git repository via Config Server | Helm chart in a Git repository via Argo CD |
| Enters the pod as | Environment variables | Files in `/etc/config/` | HTTP fetch from the Config Server | Environment variables, from the ConfigMap that Argo CD renders |
| Read by Spring | Once, at process start | On every refresh (`configtree:`) | On every refresh (`configserver:`) | Once, at process start |
| Activation | Rolling restart, started by Reloader | Configuration Watcher calls `/actuator/refresh` after `refreshDelay` | `POST /actuator/busrefresh` on the Config Server, sent to every replica over RabbitMQ | Rolling restart, started by the sync: the annotation `checksum/config` of the pod template changes |
| Pod restarted? | Yes (new `startedAt`) | No | No | Yes |
| Extra components | Reloader | Configuration Watcher | Config Server, RabbitMQ | Argo CD application controller, repo server, Redis |
| Status | Working | Working | Working | Working. Run by the runner since 2026-11-21, in all five smoke campaigns since 2026-11-28 |

### Way A in detail

```mermaid
sequenceDiagram
    participant Op as Operator
    participant K8s as Kubernetes
    participant R as Reloader
    participant Old as Old pods (v1)
    participant New as New pods (v2)

    Op->>K8s: patch ConfigMap (v1 → v2)
    Note over Old: still serving v1, env vars are never re-read
    K8s-->>R: ConfigMap changed
    R->>K8s: update pod template of probe-service
    loop three times (maxSurge 1, maxUnavailable 0)
        K8s->>New: start one new pod
        New-->>K8s: readiness probe passes (~9 s)
        K8s->>Old: stop one old pod
    end
    Note over Old,New: between the first ready v2 pod and the last stopped v1 pod,<br/>answers are mixed (≈18 s with three replicas, manual restart in milestone 1)
```

### Way B in detail

```mermaid
sequenceDiagram
    participant Op as Operator
    participant K8s as Kubernetes
    participant W as Configuration Watcher
    participant KL as Kubelet (per node)
    participant P as Pods (unchanged)

    Op->>K8s: patch ConfigMap (v1 → v2)
    K8s-->>W: ConfigMap changed (labelled, apps: probe-service)
    K8s-->>KL: ConfigMap changed
    KL->>P: rewrite files in /etc/config/ (each node on its own schedule)
    Note over W: waits refreshDelay (90 s)
    W->>P: POST /actuator/refresh on every pod
    P->>P: re-read files, rebuild @RefreshScope beans on next request
    Note over P: same pods, same startedAt, now serving v2
```

If the refresh arrives before a node's kubelet has rewritten the files, that pod
re-reads the old files and stays on the old version until the next change. The
lowest safe `refreshDelay` is therefore the slowest kubelet delay in the cluster.

### Way C in detail

```mermaid
sequenceDiagram
    participant Op as Operator
    participant Git as Git repository (GitHub)
    participant CS as Config Server
    participant MQ as RabbitMQ
    participant P as Pods (unchanged)

    Op->>Git: commit and push probe-service.yml (v1 → v2)
    Note over P: still serving v1
    Op->>CS: POST /actuator/busrefresh
    CS->>MQ: refresh event
    MQ-->>P: refresh event to every replica
    P->>CS: fetch configuration
    CS->>Git: pull
    P->>P: rebuild @RefreshScope beans on next request
    Note over P: same pods, same startedAt, now serving v2
```

The operator has two actions per change: the push and the refresh call. In the
experiment the push is the `commit` and the refresh call is the `trigger`. The
Config Server reads `https://github.com/AimenFH/config-delivery-config.git`, so
every Way C number contains a round trip to GitHub. The pods need the Config
Server when they start (`SPRING_CONFIG_IMPORT` is
`configserver:http://config-server.platform.svc:8888`).

### Way D in detail

```mermaid
sequenceDiagram
    participant Op as Operator
    participant Git as Git repository (GitHub)
    participant AC as Argo CD
    participant K8s as Kubernetes
    participant Old as Old pods (v1)
    participant New as New pods (v2)

    Op->>Git: commit and push values.yaml (v1 → v2)
    Note over Old: still serving v1
    Op->>AC: refresh request (stands for the webhook)
    AC->>Git: fetch the branch way-d
    AC->>AC: render the Helm chart
    AC->>K8s: apply ConfigMap and Deployment (new checksum/config)
    loop three times (maxSurge 1, maxUnavailable 0)
        K8s->>New: start one new pod
        New-->>K8s: readiness probe passes
        K8s->>Old: stop one old pod
    end
    Note over Old,New: mixed answers during the rolling restart, as in Way A
```

Nobody applies the Deployment in Way D. The Application
`deploy/way-d-gitops/application.yaml` tells Argo CD to make the namespace
`thesis` look like the folder `probe-service` on the branch `way-d`. The chart
puts the hash of the rendered ConfigMap on the pod template, so a new value in
`values.yaml` changes the pod template and Kubernetes restarts the pods one by
one.

The Application syncs automatically and without self-heal. Argo CD acts once per
new commit and leaves later changes in the cluster alone. That is what lets the
runner set `CONFIG_GATE_ENABLED` and lets the other approaches use the same
Deployment name. In one change by hand on 2026-11-21 the first answer with v2
came 21 s after the refresh request and the last answer with v1 after 49 s. Steps
by hand are in the [Way D runbook](runbook-way-d.md).

## Protocol version 4 and the hardened profile

Designed on 2026-11-29 and reviewed the same day for the code structure and for
Kubernetes. Both parts are built and checked on the cluster without a campaign:
the measurement part, the first two subsections below
([journal entry 16](journal/16-protocol-version-4-built.md)), and the hardened
variants ([journal entry 17](journal/17-hardened-variants-built.md)). No
campaign has run on version 4 yet. The reasons are in two decisions:
[protocol version 4](../docs/DECISIONS.md#2026-11-29-protocol-version-4-observes-s3-for-420-s-after-infraup-and-repeats-a-trigger-that-failed-in-the-outage)
and [the hardened profile](../docs/DECISIONS.md#2026-11-29-every-way-is-measured-in-a-default-and-a-hardened-profile).
The work plan is in [journal entry 15](journal/15-final-plan-and-design-review.md).

Version 4 changes two things: how S3 is measured, for every Way, and which
variants of a Way are measured.

### S3 is observed until Argo CD can catch up

Times count from the first step of S3. Version 3 stops watching 150 s after
`infraUp`; version 4 stops 600 s after it.

```mermaid
flowchart LR
    down["0 s<br/>infraDown"] --> commit["30 s<br/>commit v2"] --> del["60 s<br/>deletePod"] --> up["120 s<br/>infraUp"]
    up --> stop3["270 s<br/>end in version 3"]
    up --> stop4["720 s<br/>end in version 4"]
```

Why 600 s: after a full outage Argo CD skips its first chance to sync, so its
catch-up needs one full resync period. The design assumed a worst case of about
300 s and chose 420 s; the smoke run of 2026-12-05 measured 400.5 s, so the
window became 600 s for every Way
([update of the decision](../docs/DECISIONS.md#2026-11-29-protocol-version-4-observes-s3-for-420-s-after-infraup-and-repeats-a-trigger-that-failed-in-the-outage)).

```mermaid
sequenceDiagram
    participant R as Runner
    participant C as Argo CD controller
    participant S as Repo server
    participant P as probe-service pods
    R->>C: infraUp, scale to 1
    R->>S: infraUp, scale to 1
    C->>S: compare app at about +1 s
    S--xC: not ready yet
    Note over C: status Unknown, auto-sync skipped
    Note over C: waits for resync, 120 s plus up to 60 s jitter
    C->>S: compare again
    S-->>C: v2 rendered
    C->>P: sync, rolling restart of 3 pods, about 75 to 90 s
    Note over R,P: 400.5 s measured on 2026-12-05, 600 s leaves margin
```

### A trigger that failed in the outage is repeated

Only a trigger that visibly failed is repeated, as a team would rerun a failed
pipeline step. In the smoke runs that is Way C's `busrefresh`. Way D's trigger
succeeds even while Argo CD is down, so it is never repeated.

```mermaid
sequenceDiagram
    participant R as Runner
    participant K as Kubernetes
    participant D as Descriptor readyCheck
    participant T as Trigger, busrefresh
    Note over R: commit at 30 s, trigger fails, Config Server is down
    R->>K: infraUp at 120 s
    R->>K: wait for the rollout of the Way's tools
    R->>D: run readyCheck until it passes
    Note over D: Way C passes when RabbitMQ lists a consumer for every probe pod
    loop every 5 s, until success or 60 s have passed
        R->>T: repeat the trigger
    end
    Note over R: every attempt is stored on the commit's record, the run end does not move
```

No successful repeat makes the run INVALID. The core runs `readyCheck` as a
command from the descriptor and knows nothing about RabbitMQ.

### Default and hardened variants

A hardened variant is the same Way with the setting its tool documents for the
failure seen in the smoke runs. It is a separate descriptor that names its
default with `variantOf`, and its tool is a separate Deployment with its own pod
label. Protocol version 3 already runs only the tools of the Way under test, so
exactly one variant of a tool is up in a run.

```mermaid
flowchart TB
    subgraph run["One run of way-a-hardened"]
        rh["reloader-hardened<br/>replicas 1"]
    end
    subgraph held["Held at 0 in the same run"]
        r["reloader-reloader"]
        w["config-watcher"]
        wh["config-watcher-hardened"]
        cs["config-server, rabbitmq"]
        argo["argocd-redis, repo-server, controller"]
    end
    rh -- "restarts on a missed change" --> probe["probe-service, 3 pods"]
```

| Variant | Setting | Fixes | Runs in |
|---|---|---|---|
| `way-a-hardened` | Reloader `--reload-on-create=true` and `--sync-after-restart=true` | A change made while Reloader was down is applied when it starts | S3, S1 control |
| `way-b-hardened` | Watcher env `SPRING_CLOUD_KUBERNETES_DISCOVERY_INCLUDENOTREADYADDRESSES=true` | The fix after an invalid configuration also reaches pods that the gate made not ready | S2, S5, S1 control |
| `way-c-hardened` | Client `fail-fast`, `retry.enabled`, `retry.max-attempts` 100 | A pod that starts during the outage keeps trying until Config Server is back | S3, S1 control |
| Way D | none | The documented fixes, Git webhooks or a 30 s reconciliation, cannot reach kind or need a second Argo CD configuration | |

Each variant runs only in the scenarios where its setting acts. Elsewhere it
would behave like its default, and the decision model uses the default row
there. The S1 control campaign, 5 valid runs per approach, measures what a
setting costs in CPU, memory and components, because those metrics are
reported only in S1. It runs the three defaults next to the three hardened
variants, so both are compared on the same night
([decision](../docs/DECISIONS.md#2026-12-06-the-hardened-control-campaign-also-runs-the-three-default-ways)).

Which approaches run in which campaign:

| Campaign | Runs | Held at 0 |
|---|---|---|
| S1, S4 | `way-a` to `way-d` | the three hardened tools |
| S2, S5 | `way-a` to `way-d`, `way-b-hardened` | the other hardened tools |
| S3 | `way-a` to `way-d`, `way-a-hardened`, `way-c-hardened` | the hardened Watcher |
| S1 control | `way-a` to `way-c` and the three hardened variants | Way D's tools |

A campaign file therefore has two lists: the approaches that run, and the full
set of the protocol whose tools are held at 0. After a campaign only the
default tools are started again, so two Reloaders or two Watchers never act
together.

Known effects that go into the thesis text: the hardened Reloader restarts
probe-service once when it starts, even without a missed change, because it
adds its own environment variable to the pod template. A second Config Server
replica is not part of `way-c-hardened`, because S3 scales every replica to 0
and no scenario could show its effect.

## Design decisions

Each decision is recorded in full, with rejected alternatives, in
[docs/DECISIONS.md](../docs/DECISIONS.md). In short:

| Decision | Why |
|---|---|
| Measure client-side, from outside the cluster | One clock for every timestamp; no competition for CPU with the pods |
| `PodIdentity` is not `@RefreshScope` | `startedAt` must survive a refresh to tell a restart from a refresh |
| No `subPath` mounts in Way B | The kubelet never updates a `subPath` mount |
| kind with three workers | Per-node effects need several nodes; free and reproducible |
| Topology spread with `nodeTaintsPolicy: Honor` and `matchLabelKeys` | One replica per node, without stalled rollouts or skewed placement |
| NodePort, not `port-forward` | `port-forward` reaches only one pod and would hide the window |
| Fresh deployment at v1 before every run | Every approach starts every run from the same state |
| `T0` is the end of the commit, the trigger counts as delivery | The one moment every approach has; no approach gets its trigger for free |
| Fixed phase lengths in one protocol file | Failed requests and latency are counted over windows of the same length |
| Randomized blocks | Drift of the machine over a night is not confounded with the approach |
| Only the tools of the Way under test run (protocol version 3) | No tool of another Way can act on the workload or load the nodes, as in a real system where the other Ways are not installed |
| A run is INVALID only when the instrument failed | Bad behaviour of an approach is a result and stays in the data |
| Scenarios as files executed by the core | An approach cannot shape its own test |
| Readiness gate in probe-service behind `CONFIG_GATE_ENABLED` | An invalid configuration gets an effect that is the same for every approach |
| Way D with Argo CD and a Helm chart | The fourth approach is built the way a team with GitOps would build it |
| Argo CD without self-heal, on its own branch | It must not undo the gate setting of the runner or the Deployment of another approach |
| Way D's trigger is a refresh request | It stands for the webhook that GitHub cannot send to a local cluster |
| probe-service writes one row to PostgreSQL per request | The service under test uses a database while it answers, as the professor asked, and `timeoutMs` gets a real effect |
| S3 observed 600 s after `infraUp`, failed triggers repeated (protocol version 4) | Argo CD needs one full resync after an outage, and a team reruns a failed pipeline step |
| A hardened variant per Way where a documented setting fixes a smoke-run failure | The decision model needs what it costs to make a Way robust, not only its behaviour out of the box |
| Database settings through one Secret, outside the four delivery paths | The database is not the configuration under test, so it must not differ between the Ways |
| Every setting that differs between Ways names its source | Tool default, Kubernetes default, common practice, documented fix, or the tuning rule; [the table](../docs/DECISIONS.md#2026-12-06-every-setting-of-a-way-names-the-rule-that-produced-it) |
| The same 5 s `preStop` on all four Ways | S3 and S5 delete a pod in every Way; without it Ways B and C would drop requests only because of a pod setting |
| Descriptive analysis; a difference counts when its interval excludes 0 and \|Cliff's delta\| is at least 0.474 | Fixed before the full campaigns, so the reading cannot follow the results |

## Data flow of one observation

1. A client sends `GET /probe` to `localhost:30080`.
2. kind forwards the port into the control-plane node.
3. kube-proxy chooses one ready pod for the connection.
4. The pod inserts one row with its pod name and `configVersion` into PostgreSQL,
   with `timeoutMs` as the statement timeout. If that fails it answers 503.
5. The pod answers with its current `configVersion`, `pod`, `startedAt`, `servedAt`.
6. The client records its own receive time. Comparing versions across responses
   over time gives the inconsistency window.

kube-proxy balances connections rather than individual requests. A client that keeps one
connection open keeps reaching the same pod. The experiment runner must open a new
connection for each request.

## Known limitations

| Limitation | Effect | Handling |
|---|---|---|
| All kind nodes share one clock and kernel | Real clock offset between nodes is not reproduced | Primary metric is measured on the runner's clock; stated as a threat to validity |
| Nodes share the machine's CPUs | Heavy background load can distort results | No other heavy work during measurement campaigns |
| The runner, PostgreSQL, Loki and the delivery tools run on the same laptop as the cluster | A busy moment delays requests of the runner itself. In the S2 smoke campaign of 2026-11-28 one Way D attempt was INVALID for schedule lag | The schedule lag check makes such a run INVALID and the campaign repeats it. On Google the runner gets its own VM |
| Constants were measured on the MacBook | Way B's `refreshDelay` of 90 s comes from the slowest kubelet delay measured there; the settle time and the `preStop` delay too | Measured again on the work laptop before the full campaigns; what follows from the result is [fixed in advance](../docs/DECISIONS.md#2026-12-06-the-kubelet-delay-on-the-work-laptop-decides-refreshdelay-by-a-rule-fixed-now) |
| The tools of a Way start fresh at the start of each of its runs (protocol version 3) | In practice these tools run for days. A tool that has just started may react differently, and the Watcher sends one refresh when it starts | The 100 s settle time lies between the start and the first change. Not measured, see [journal entry 14](journal/14-only-the-tools-of-one-way.md#open-points) |
| The cluster is kind on one machine, not a managed cluster | A managed cluster differs: a managed database such as Cloud SQL, a LoadBalancer in place of a NodePort on localhost, Git webhooks that can reach Config Server and Argo CD | S1 on Google Kubernetes Engine after the kind campaigns, 5 valid runs per Way. Agreement means the same order of the Ways by median P1 and C1 ([decision](../docs/DECISIONS.md#2026-12-06-the-google-run-checks-the-order-of-the-ways-in-s1)) |
| A replica is only observed when a request reaches it | Measured window is a lower bound | Sampling bound derived and reported |
| Way C and Way D read from GitHub over the internet | Their commit and propagation times include network latency | Kept for realism. P3 and the `sourceCheck` duration are recorded per run |
| Argo CD runs with self-heal off | The correction of drift, a main reason for GitOps, is not part of the experiment | Stated |
| From 2026-11-21 to 2026-11-29 Argo CD and the tools of every other Way ran in the background of every run | Numbers from those smoke campaigns were measured with tools of other Ways on the same nodes | Protocol version 3 runs each Way with only its own tools; the smoke campaigns are run again on it |
| Each approach is measured in one configuration | Way B's 90 s is its `refreshDelay`, Way A's window depends on readiness time and surge settings | Results describe configurations, settings documented |
| All replicas share one PostgreSQL, and it is not in the readiness group | A pod without its database stays ready and answers 503. The runner reaches the database only when it empties the table before a run, so a database that is down then stops the campaign, and one that fails during a run shows only as 503 answers | Kept in protocol versions 2 and 3, so a database fault hits all four Ways in the same way, see the [decision](../docs/DECISIONS.md#2026-11-28-the-database-stays-out-of-the-readiness-group) |
| Smoke campaigns before 2026-11-28 ran image 0.2.0 on Spring Boot 3.3.4 without a database | Their numbers are not comparable with later ones | The image is in `fingerprint.json` of every campaign |
| S3 takes all delivery components of an approach down at once | For Way C the effects of Config Server and RabbitMQ are not separated, for Way D those of the three Argo CD components | Stated |

The full list is in the [plan](../docs/experiment-plan.md#scientific-limitations).
