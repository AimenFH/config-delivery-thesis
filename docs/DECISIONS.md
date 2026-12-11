# Design Decisions

One entry per decision, written the day it is made. Four lines each:
**Problem** / **Rejected** / **Chosen** / **Cost**.

These entries become chapters 5 and 6 of the thesis. Do not write them later —
the reasoning is only cheap to record while it is fresh.

---

## 2026-09-16 — Measure client-side, not inside the pods

**Problem.** The inconsistency window is measured in seconds or less. Replicas run
on different nodes whose clocks are only loosely synchronised.

**Rejected.** Timestamps taken inside each pod, synchronised via NTP. The residual
offset between nodes can be of the same order as — or larger than — the window being
measured, and the error is not observable from the data itself.

**Chosen.** All authoritative timestamps are taken by the experiment runner, which
runs outside the cluster and therefore has a single clock. Each response carries its
config version and pod name; the runner records the receive time.

**Cost.** A replica is only observed when a request happens to reach it. With N
replicas and rate r, each replica is sampled r/N times per second, so the measured
window is a lower bound on the true one. This bound is derived and reported rather
than ignored. Pod-side `servedAt` is retained as a secondary cross-check.

---

## 2026-09-16 — The runner is external to the cluster

**Problem.** A load generator running inside the cluster competes for CPU and
network with the pods it measures.

**Rejected.** Running the generator as a pod, which would have been simpler to
deploy and would have avoided ingress setup.

**Chosen.** The runner is an ordinary Java process outside the cluster.

**Cost.** The measurement path now includes the hop into the cluster. This adds a
constant offset to latency figures, which is acceptable because the primary metric
is a *difference* between two timestamps on the same clock, not an absolute latency.

---

## 2026-09-16 — PodIdentity is deliberately not @RefreshScope

**Problem.** `startedAt` must identify when the *process* started, so that a replica
created during a configuration change can be distinguished from one that already
existed (the scale-out scenario).

**Rejected.** Making everything `@RefreshScope` for consistency.

**Chosen.** `PodIdentity` is a plain singleton. Only configuration-carrying beans
are refresh-scoped.

**Cost.** None for the measurement. It is also the first concrete example of a bean
that a refresh does not touch — material for the intra-JVM refresh discussion.

---

## 2026-09-16 — No subPath mounts in Way B

**Problem.** A `subPath` volume mount is never updated by the kubelet.

**Rejected.** Mounting individual keys with `subPath`, which produces cleaner paths
inside the container.

**Chosen.** Mount the whole ConfigMap directory and read it with
`spring.config.import: configtree:`.

**Cost.** Slightly less tidy file layout. In exchange, the reload path works at all.
The `subPath` behaviour is documented in the thesis as a production trap rather than
being silently avoided.

---

## 2026-10-11 — Local kind cluster with three worker nodes

**Problem.** Several effects under study only exist when replicas run on different
nodes: kubelet sync skew in Way B, per-node file updates, and how traffic is spread
across nodes. A single-node cluster cannot show them. A cloud cluster costs money
for every hour of a campaign of 180 runs.

**Rejected.** Single-node clusters (minikube, Docker Desktop Kubernetes), which hide
all per-node effects. A managed cloud cluster (AKS, EKS, GKE), which is realistic but
expensive, slower to reset and harder for others to reproduce.

**Chosen.** kind (Kubernetes in Docker), Kubernetes v1.37.0, one control-plane node
and three worker nodes, defined in `deploy/kind/kind-cluster.yaml`. The cluster can
be deleted and recreated in about a minute, so every run can start from the same
state. Anyone with Docker can reproduce the setup.

**Cost.** All nodes are containers on one machine. They share one kernel, one clock
and the same CPUs, and there is no real network latency between them. Clock offset
between nodes is therefore not reproduced. This is acceptable because the primary
metric is measured on the runner's single clock, but it limits how far absolute
numbers transfer to production clusters. Recorded as a threat to validity.

---

## 2026-10-11 — One replica per node, enforced by topology spread constraints

**Problem.** The scheduler may place several replicas on the same node. Per-node
effects then disappear from the data, and results differ between runs depending on
where pods happened to land.

**Rejected.** Leaving placement to the scheduler (non-deterministic placement).
Pod anti-affinity, which achieves the same result with a more verbose rule that
breaks when there are more replicas than nodes.

**Chosen.** `topologySpreadConstraints` on `kubernetes.io/hostname` with
`maxSkew: 1` and `whenUnsatisfiable: DoNotSchedule`, plus two settings that were
found to be necessary during the first manual tests:

- `nodeTaintsPolicy: Honor`. Without it, the constraint also counts the
  control-plane node, which can never run application pods because of its taint.
  During the first `rollout restart` the surge pod would have created a skew of
  2 against the empty control-plane node, so every worker was rejected. The pod
  stayed `Pending` with "3 node(s) didn't match pod topology spread constraints",
  and the rollout stalled indefinitely. Because of `maxUnavailable: 0` the old
  pods kept serving `v1`. There was no error in the responses and no alert, only
  stale configuration.
- `matchLabelKeys: [pod-template-hash]`. Without it, the constraint counts the pods
  of all versions, including old pods that are about to be stopped. During a
  rollout, new pods were therefore placed according to a distribution that was
  about to disappear. In one observed rollout, two new pods ended up on
  `thesis-worker3` and none on `thesis-worker2`. With the template hash as a key,
  only pods of the same revision are counted.

**Cost.** Two non-obvious settings that a reader must understand. When there are
more replicas than worker nodes, some nodes will host two replicas, which has to be
taken into account in the scale-out scenario. Both failure modes are documented in
the thesis as production traps: the first is an example of a configuration rollout
that fails safely but silently.

---

## 2026-10-11 — Service exposed as NodePort to the external runner

**Problem.** The runner lives outside the cluster (see "The runner is external to
the cluster") and needs a stable entry point. That entry point must spread requests
across all replicas, because a replica that receives no requests cannot be observed.

**Rejected.**
- `kubectl port-forward`: it forwards every request to one single pod chosen when
  the tunnel opens. The runner would only ever see one replica, and the
  inconsistency window would be invisible by construction. The tunnel also breaks
  when that pod is replaced, which happens in every Way A rollout.
- Ingress controller: an extra component with its own latency, buffering and
  connection handling, which adds a variable to the measurement.
- Service of type `LoadBalancer`: needs an external load balancer implementation,
  which kind does not provide without extra tools.

**Chosen.** A `NodePort` Service on port 30080, mapped to the host through
`extraPortMappings` in the kind configuration. kube-proxy spreads connections across
all ready pods behind the Service.

**Cost.** kube-proxy balances connections, not individual requests. A client that
reuses one HTTP connection (keep-alive) keeps reaching the same pod. The runner must
therefore open a new connection per request, or use a sufficiently large connection
pool, and must check that every pod received a fair share of requests in each run.
Opening a new connection per request also adds a constant connection set-up cost to
the measured latency.

---

## 2026-10-15 — Way B ConfigMap keys are full property names

**Problem.** `configtree:` turns every file in the mounted folder into a property
and uses the file name as the property name. With Way A's keys (`value`,
`configVersion`, `timeoutMs`), Spring would see properties called `value` and
`configVersion`, while the service reads `demo.value` and `demo.configVersion`.
Every replica would fall back to `UNSET` and `v0`.

**Rejected.** Sharing one ConfigMap between Way A and Way B. Way A's environment
variable names are translated by Spring's relaxed binding, but file names are not.
Nested folders (`demo/value`), which would also map to `demo.value` but need an
`items` list in the volume definition for every key.

**Chosen.** Way B has its own ConfigMap whose keys are the full property names:
`demo.value`, `demo.configVersion`, `demo.timeoutMs`.

**Cost.** The two approaches use different ConfigMap files with different keys for
the same configuration, and every scenario script has to patch the right key.

---

## 2026-10-17 — Way A activation automated with Stakater Reloader

**Problem.** A ConfigMap change never reaches running pods in Way A, because
environment variables are only read at process start. Without a trigger, the new
configuration waits until someone restarts the pods. In Way B a controller
triggers activation, so a manual restart in Way A would make the comparison unfair.

**Rejected.** A manual `kubectl rollout restart`, which measures human reaction
time. A Helm checksum annotation or a Kustomize `configMapGenerator` hash, which
are common but tie the trigger to the deployment tool instead of to the ConfigMap
change itself. A fourth variant "Way A plus Reloader" next to plain Way A.

**Chosen.** Stakater Reloader v1.4.22, with the annotation
`configmap.reloader.stakater.com/reload: "demo-config"` on the Way A Deployment.
Reloader watches the ConfigMap and starts a rolling restart on change. The
proposal defines Variant A as activation through a rolling restart, which this
still is, so no fourth variant is needed. The manifest is stored in the repository
instead of being applied from a URL.

**Cost.** One more component in the cluster, with a ClusterRole that can read and
update Deployments in every namespace. Its own reaction time becomes part of Way
A's measured window.

---

## 2026-10-17 — Way B activation by the Spring Cloud Kubernetes Configuration Watcher

**Problem.** In Way B the kubelet rewrites the mounted files, but Spring does not
notice. Something has to call `/actuator/refresh` on every replica.

**Rejected.** The reload feature inside the application (Spring Cloud Kubernetes
reload), which is deprecated. A script that calls the refresh endpoint after every
change, which is a manual trigger with extra steps. A self-written watcher, which
would be hard to justify against the official tool.

**Chosen.** The official Configuration Watcher, version 3.1.6, matching Spring
Cloud 2023.0.x. The ConfigMap carries the label `spring.cloud.kubernetes.config:
"true"` and the annotation `spring.cloud.kubernetes.configmap.apps:
"probe-service"`, because by default the Watcher refreshes the application named
after the ConfigMap. It finds the pods through the Service and calls
`/actuator/refresh` on each.

**Cost.** Every published Watcher image is built for amd64 only. On this arm64
machine it runs under emulation, loaded into kind with `kind load docker-image`.
It started in 13.4 s, but its timing may differ from a native run, and this has to
be stated next to every Way B result.

---

## 2026-10-17 — Watcher refreshDelay of 90 seconds, provisional

**Problem.** If the Watcher calls refresh before the kubelet has rewritten the
files on a node, that replica re-reads the old files and stays on the old version
until the next change. The kubelet updates mounted ConfigMaps on its own sync
cycle, which differs per node.

**Rejected.** A delay of zero, which produces stale replicas. Lowering the kubelet
`syncFrequency` in the kind configuration, which would make Way B faster but
depends on cluster settings that managed Kubernetes services usually do not expose.
It stays a candidate for a separate parameter variation.

**Chosen.** `SPRING_CLOUD_KUBERNETES_CONFIGURATION_WATCHER_REFRESHDELAY=90000` as a
careful first value. In the first test the Watcher detected the change at
20:44:03.7 and all replicas answered `v2` at 20:45:34.

**Cost.** The delay dominates Way B's activation time, which made Way B slower than
Way A in the first test. The value will be replaced by the slowest measured kubelet
delay plus a margin, and this entry updated.

**Update 2026-11-06.** I measured the kubelet delay with
`tools/kubelet-delay.sh`, which patches the ConfigMap and reads the mounted file
in every pod every 0.5 s until it changes. Ten changes on three pods gave 30
values between 9.2 s and 77.6 s, with a median of 31.8 s. The slowest pod per
change took between 29.4 s and 77.6 s. The data is in `results/kubelet-delay.txt`.
The slowest value plus a margin of 10 s is 88 s, which saves 2 s against 90 s and
leaves a smaller margin. The value stays at 90 s, now 12.4 s above the slowest
measurement instead of a guess. Thirty values do not prove an upper bound, so a
pod still on the old version at the end of a Way B run is the first thing to
check against this delay.

---

## 2026-10-18 — Activation triggers run in a separate platform namespace

**Problem.** Every experiment run starts by deleting and recreating the `thesis`
namespace. The Watcher lived in `thesis`, so it started cold in every Way B run,
while Reloader in `default` stayed warm for Way A. Comparing a warm trigger with a
cold one would partly measure JVM startup instead of configuration propagation.

**Rejected.** Keeping the Watcher in `thesis` and waiting for it before each change,
which still compares a fresh JVM with a long-running process. Leaving Reloader in
`default` and the Watcher elsewhere, which treats the two triggers differently.

**Chosen.** Both triggers run in a namespace `platform` that is installed once and
never reset. The Watcher keeps watching only `thesis` through
`SPRING_CLOUD_KUBERNETES_RELOAD_NAMESPACES_0`. Its permissions moved from a Role to
a ClusterRole, so deleting `thesis` does not remove them.

**Cost.** The ClusterRole lets the Watcher read ConfigMaps and Secrets in every
namespace. That is acceptable on an isolated lab cluster. In production,
per-namespace Roles would be the least-privilege choice.

---

## 2026-10-24 — The runner opens a new connection for every request

**Problem.** kube-proxy chooses a pod when a connection is opened, not for each
request. The JDK HTTP client keeps connections open and reuses them.

**Rejected.** The client's default connection reuse. In a 10 s test at 30 req/s
without `Connection: close`, 300 of 301 requests reached the same pod and the third
replica was never observed.

**Chosen.** Every request carries `Connection: close` over HTTP/1.1, so the server
closes the connection after answering and the next request opens a new one. The
JDK only allows this header with the system property
`jdk.httpclient.allowRestrictedHeaders=connection`.

**Cost.** A TCP connection set-up for every request, which is included in the
latency figures. This is acceptable because the primary metric is the difference
between two receive times on the runner's clock.

---

## 2026-10-24 — Runner coverage check and a rate of 50 requests per second

**Problem.** Even with a new connection per request, the pod is chosen at random.
A pod can go unobserved for a while although the overall shares look even, and a
version switch on that pod is then detected late.

**Rejected.** Checking only the share of requests per pod. At 20 req/s the shares
were 29.5, 36.3 and 34.3 %, yet one pod went unobserved for 1 251 ms. A share
check would also reject valid Way A runs, where old pods disappear halfway through.

**Chosen.** For each pod, the longest gap between two of its observations must stay
below 1 000 ms, and every expected replica must be observed. Otherwise the run is
marked invalid and the runner exits with code 2. The default rate is 50 req/s,
where the longest gaps in two 30 s runs were 397 ms and 460 ms.

**Cost.** More load on the probe service, although p99 latency stayed below 15 ms.
The gap also sets the timing resolution of every window measurement: at 50 req/s a
version switch is detected about half a second late at most.

---

## 2026-10-25 — Raw data as NDJSON per run, with times relative to the run start

**Problem.** Every result in the thesis has to be traceable to the observations
behind it, and the analysis must be repeatable without running the experiment
again. Until stage 2 the runner printed a summary and discarded the observations.

**Rejected.** One JSON array per run, which becomes unreadable as a whole if the run
is interrupted before the closing bracket. CSV, which has no clean representation
for missing values and loses types. Absolute epoch timestamps in every line, which
Jackson writes as `1.792878637013595E12` and which every analysis would first have
to convert.

**Chosen.** Two files per run in `results/raw/`, named `<run id>.ndjson` and
`<run id>.meta.json`. The NDJSON file holds one observation per line. Its times are
milliseconds since the run started, on the runner's clock. The meta file holds the
absolute start time (`runStartedAt`, UTC), all settings and the coverage verdict.
Invalid runs are written as well, marked `"valid": false` with their reasons.
`results/raw/` is not committed.

**Cost.** Raw data lives only on the local machine and needs a separate backup. Two
files belong together and must not be separated. Absolute times have to be
reconstructed by adding `runStartedAtEpochMillis`.

---

## 2026-11-03 — The runner applies the change itself, after a warm-up

**Problem.** The window can only be measured against the moment of the change, and
that moment has to be on the runner's clock. The first seconds of every run also
show the runner's own JVM warming up, which must not overlap with the change.

**Rejected.** Applying the change by hand in a second terminal, whose time is not on
the runner's clock and which cannot be repeated exactly. Passing the command as one
string and splitting it on spaces, which breaks the quoted JSON of a `kubectl patch`.

**Chosen.** The runner probes for `--warmup` seconds (default 5) and then runs the
command given after a bare `--` as a child process, while the load continues. It
records `startedAt` and `finishedAt` of that process on its clock. A command with a
non-zero exit code makes the run invalid. Without `--` the run has no change, which
gives baseline runs.

**Cost.** `finishedAt` includes starting `kubectl` and its round trip to the API
server, so the moment of the change is only known to within
`finishedAt - startedAt`. The warm-up timer starts after the runner has set itself
up, so the change fires about 200 ms later than `--warmup` says. The recorded times
are the real ones.

---

## 2026-11-03 — Inconsistency window: last old answer minus first new answer

**Problem.** The thesis needs one definition of the window that works for both a
refresh in place (Way B) and a rolling restart that replaces pods (Way A), and that
says how precise each number is.

**Rejected.** Averaging per-pod switch times, which hides the overlap the thesis is
about. Measuring from the change to the last old answer, which mixes the delivery
delay with the inconsistency itself. Using `sentAt` for some boundaries and
`receivedAt` for others, which makes the numbers harder to explain for a gain
smaller than the p99 latency.

**Chosen.** All boundaries use `receivedAt`. The old version is the only version
seen before the change, the new version the first other version after it.

| Quantity | Definition |
|---|---|
| Window | `max(0, last old - first new)`: how long both versions were served |
| Window, upper bound | Window plus the unobserved time before the first new answer on its pod and after the last old answer on its pod |
| Propagation | `first new - change finishedAt` |
| Convergence | `max(last old, first new) - change finishedAt` |

A pod that has no earlier or later observation, because it is new or was removed,
counts with `--max-gap-ms` as its unobserved time. A run is invalid if the warm-up
shows more than one version, if the new version never appears, if a pod still
serving at the end of the run (observed within the last `--max-gap-ms`) answers with
the old version, or if a pod answers with the old version on a request sent after it
had already answered with the new one. All failed requests after the change are
counted, up to the end of the run. A first Way A run showed the last burst of
failures 2 s after the last old answer, outside any limit tied to convergence.

**Cost.** The measured window is a lower bound. The upper bound for new and removed
pods rests on the assumption that the coverage rule holds for them too.

---

## 2026-11-06 — Way A pods wait 5 seconds before shutting down

**Problem.** During a Way A rollout, about a third of the requests sent in the
0.7 s after an old pod was told to stop got no answer and timed out after 2 s:
41 and 33 failed requests in two runs. kube-proxy still routed new connections
to the pod while it was already shutting down.

**Rejected.** Measuring Way A without a shutdown delay as the main
configuration. The failures come from how pods are removed, not from how the
configuration is delivered, and a production deployment would not accept them.
Increasing the runner's timeout, which only hides the failures.

**Chosen.** A `preStop` sleep of 5 s on the Way A container, using the built-in
sleep action. Two runs with it had no failed requests. The runs without it stay
in the journal as a variant.

**Cost.** Each old pod now answers for 0.6 to 1.0 s after its replacement
appears, with the old version, so the window grows by up to about 1 s per
handover (14.9 s and 16.9 s against 13.9 s). Each pod also takes 5 s longer to
stop.

---

## 2026-11-07 — Coverage stays strict for the whole run; campaigns repeat invalid runs

**Problem.** In a smoke campaign, one new Way A pod stopped answering for 1.3 s at
72 s into the run, about 45 s after all pods had switched. Its answers were slow,
not lost. The coverage rule marked the run invalid although the gap came after
convergence and could not hide a version switch. With a fixed number of runs per
Way, every invalid run also leaves the campaign one result short.

**Rejected.** Checking coverage only up to convergence plus 1 s. It would have kept
that run, but it makes the rule depend on the detector's result and is harder to
explain. Accepting fewer valid runs than planned, which makes the sample size differ
between Ways by chance.

**Chosen.** The coverage rule stays as it is: a gap over `--max-gap-ms` anywhere in
the run makes it invalid. A campaign repeats runs until each Way has `repetitions`
valid runs, with at most `maxAttempts` attempts per Way (15 and 20 for scenario 1).
Invalid runs stay on disk and are counted in the summary.

**Cost.** Longer campaigns, by one run of up to about 3 minutes per rejected
attempt. If invalid runs cluster in one Way, the rejection rate itself is a
result and has to be reported.

---

## 2026-11-15: Fresh deployment at v1 before every run

**Problem.** Scenario 1 chained versions on a long-lived deployment. Way A pods
were replaced in every run, while Way B and Way C pods aged over the campaign, so
the approaches started each run from different states.

**Rejected.** Keeping the deployment and chaining versions (`v<epoch+n>`), which
is faster but lets pod age differ between approaches. Resetting only the
configuration source and keeping the pods, which still leaves old JVMs in Way B
and Way C.

**Chosen.** Before every run the Deployment is deleted, the source is reset to
v1 and the manifests are applied again. The change is always v1 to v2. The source
is reset before the workload is deployed, so no trigger fires on a fresh
Deployment.

**Cost.** About 2.7 minutes per run for reset, rollout and the 100 s settle time.

---

## 2026-11-15: Way C keeps reading from the Git repository on GitHub

**Problem.** Way C's Config Server reads from a remote repository on GitHub.
Every Way C number therefore contains internet latency that Way A and Way B do
not have.

**Rejected.** A Git server inside the cluster or a local file backend. Both
remove the latency, but a Config Server is normally run against a remote Git
host, so the result would describe a setup nobody uses.

**Chosen.** The remote stays, permanently. The network latency is part of Way
C's result and is recorded as a limitation. An approach descriptor may name an
optional `sourceCheck` command. The runner times it before every run and stores
the duration in the meta file. Way C uses `git ls-remote`. The core does not
know which approach uses the field. P3 is reported next to P1.

**Cost.** Way C's propagation and commit times vary with the connection and
with GitHub. Runs with a slow remote are visible in the data and are not
excluded.

---

## 2026-11-15: T0 is the end of commit, the trigger counts as delivery time

**Problem.** Scenario 1 counted propagation from the end of the whole change
command. In run r01 that command took 164 ms for Way A, 116 ms for Way B and
4 082 ms for Way C, because the Way C script also pushed to GitHub and called
`busrefresh`. Way C's trigger time was excluded, while the reaction times of
Reloader and the Watcher were included.

**Rejected.** `T0` at the start of the commit, which adds the commit duration
to every propagation time. `T0` at the end of the trigger, which keeps the
unfair treatment of scenario 1.

**Chosen.** The change is split into `commit` and `trigger`. `t_cs` is the
start of `commit`, `T0` is its end with exit code 0. Everything after `T0`,
whether a controller or a trigger call, is delivery time.

**Cost.** Way C's figures grow by the duration of the `busrefresh` call
compared with scenario 1. `T0` is only known to within the commit duration,
which is reported per run as P3.

---

## 2026-11-15: Fixed phase lengths and repetitions for every approach

**Problem.** `campaigns/scenario-1.json` set duration, settle and pause per
Way (90, 30 and 150 s of observation), and the warm-up was 5 s with no baseline.
Failed requests and latency were counted over windows of different length, and
performance impact had nothing to be compared with.

**Rejected.** Per-approach durations sized to each approach's propagation
time. An observation shorter than 150 s, which would cut off Way B at 90.2 s.

**Chosen.** Observation 150 s, baseline 60 s, warm-up 30 s, settle 100 s. S1
needs 20 valid runs per approach, S2 and S3 need 10. A campaign has at most 25
blocks. The values live in the protocol file only.

**Cost.** A run takes about 6.7 minutes for every approach, also for Way C,
which converges in seconds. The S1 campaign takes about 6.7 hours.

---

## 2026-11-15: Resource data from the kubelet endpoint, no metrics-server

**Problem.** Criterion 5 needs CPU and memory of the delivery components and
of the workload. The runner has no resource data so far.

**Rejected.** Installing metrics-server, which adds a component to the cluster
and only gives sampled rates. `kubectl top`, which depends on metrics-server.

**Chosen.** The kubelet endpoint `/metrics/resource`, read with
`kubectl get --raw /api/v1/nodes/<node>/proxy/metrics/resource` every 5 s. It
gives cumulative CPU seconds and the working set per container. If the endpoint
does not work on the kind cluster, criterion 5 is reported from the declared
facts only and the build stops for a new decision.

**Cost.** One `kubectl` call per node every 5 s during a run. The runner has to
parse the Prometheus text format itself.

---

## 2026-11-15: No pass or fail thresholds on the metrics

**Problem.** A threshold such as "at most 0.1 % failed requests" would turn the
profile of an approach into a verdict.

**Rejected.** Thresholds per metric, which have no source other than my own
judgement at this stage.

**Chosen.** Protocol version 1 reports the metrics and the outcome flags. It
computes no verdict and no total score. The decision model in the thesis weighs
the criteria.

**Cost.** The results do not say by themselves whether an approach is
acceptable.

---

## 2026-11-15: A coverage gap inside the observation sets a flag

**Problem.** The entry of 2026-11-07 made a run invalid when a pod went
unobserved for more than 1 000 ms anywhere in the run. A gap after the change
may be the approach making a pod unresponsive. Excluding such runs removes bad
behaviour from the data.

**Rejected.** Keeping the strict rule for the whole run. Dropping the coverage
rule completely, which would also accept a baseline in which a pod was not
observed.

**Chosen.** A coverage gap over 1 000 ms in the baseline `B`, or fewer than 3
pods seen in `B`, still makes the run invalid. A gap inside the observation
interval `H` sets the flag `LOW_RESOLUTION` and the run stays valid. Its timing
metrics get the wider upper bound, its availability and latency figures count in
full. This replaces that part of the entry of 2026-11-07. Repeating invalid runs
stays.

**Cost.** Timing metrics of flagged runs are less precise, and the flag has to
be reported per approach.

---

## 2026-11-15: Three scenarios on the same core

**Problem.** A valid change alone does not show what an approach does with a
bad configuration or when its delivery components are down.

**Rejected.** A separate runner per scenario. Scenario steps written into the
approach descriptors, which would let an approach shape its own test.

**Chosen.** A scenario is a file with timed steps that are the same for every
approach, executed by the core. S1 valid change: commit v2 at 0 s, 20 valid
runs. S2 invalid configuration: commit v2 with `timeoutMs` `abc` at 0 s, commit
v3 with `timeoutMs` 1000 at 120 s, 10 valid runs. S3 infrastructure outage:
`infraDown` at 0 s, commit v2 at 30 s, `deletePod` at 60 s, `infraUp` at 120 s,
10 valid runs. Offsets count from the end of the baseline, and the observation
lasts 150 s after the last step.

**Cost.** One S2 or S3 run takes about 8.7 minutes. All three campaigns need
about 15 hours. The 120 s before the fix in S2 are a fixed detection time and
are not a result. S3 takes all delivery components of an approach down at once.

---

## 2026-11-15: Readiness gate in probe-service behind CONFIG_GATE_ENABLED

**Problem.** An invalid `timeoutMs` changes nothing in the service today.
`/probe` answers 200 and the pod stays ready, so S2 would repeat the
propagation numbers of S1.

**Rejected.** A gate in CI, in an admission controller or in the Config Server,
which sits at a different place for each approach. S2 with the gate both on and
off, which doubles the campaign for a variant that shows nothing new.

**Chosen.** A health indicator with the rules of `/config-health`, part of the
readiness group only when `CONFIG_GATE_ENABLED` is `true`. The image becomes
`probe-service:0.2.0` and is used in all three scenarios. The core sets the
variable on the Deployment after `deploy`, for every approach alike. S1 and S3
run with the gate off, S2 runs with the gate on only.

**Cost.** probe-service changes once, so the scenario 1 data is pilot data and
is not compared with the new results. The results of S2 hold for a readiness
gate, other gate positions are not measured.

---

## 2026-11-15: A commit carries configVersion and timeoutMs in one atomic change

**Problem.** S2 needs a commit that changes the version and an invalid
`timeoutMs` together. If an approach wrote the two values in two steps, a pod
could run a mix of both.

**Rejected.** Two commit commands per change. A free-form payload, which would
let scenarios differ per approach.

**Chosen.** A payload is a `configVersion` and a `timeoutMs`. Every adapter
applies both in one atomic change: Way A and Way B patch both keys of their
ConfigMap in one `kubectl patch`, Way C edits both values and makes one Git
commit. Every payload has its own version, so the version in an answer tells
which payload the pod runs.

**Cost.** Every descriptor needs the placeholders `{version}` and
`{timeoutMs}`, and `tools/way-c-change.sh` is split into a commit script and a
trigger command.

---

## 2026-11-15: The block order seed is in the campaign file, the bootstrap seed in the protocol file

**Problem.** The plan names two seeds. The block order "comes from a seed
stored in the campaign file", and the bootstrap interval uses 10 000 resamples
with "seed stored", without saying where.

**Rejected.** One seed for both, which would tie the statistics of a campaign
to its run order. The bootstrap seed in the campaign file, which would let two
campaigns of the same protocol version compute their intervals differently.

**Chosen.** `seed` in the campaign file is used only by `BlockPlan.draw`.
`bootstrapSeed` and `bootstrapResamples` are fields of the protocol file. The
campaign folder keeps a copy of both files in `campaign.json`, so
`--evaluate` reads the bootstrap seed from there. For every row of
`summary.csv` the stored seed is combined with the approach name and the column
name (`Statistics.seed`).

**Cost.** Changing the bootstrap seed means changing the protocol file, which
is a new protocol version.

---

## 2026-11-15: The baseline ends at the start of the first step of a scenario

**Problem.** The plan defines the baseline `B` as `[t_cs − 60 s, t_cs)`. In S3
the first step is `infraDown` at 0 s and the commit follows at 30 s. With `t_cs`
as the end of `B`, the first 30 s of the outage would count as baseline.

**Rejected.** `B` ending at `t_cs` in every scenario. A baseline at a fixed
90 s on the clock, which ignores that a step starts a few milliseconds late.

**Chosen.** `B` ends at the measured start time of the first step
(`RunRecord.reference()`), and `H` starts there. In S1 and S2 the first step is
the commit, so this is `t_cs`, as the plan says. In S3 it is the start of
`infraDown`. `t_cs` and `T0` still come from the first commit in every
scenario.

**Cost.** In S3 the baseline and `t_cs` are 30 s apart, which has to be said
wherever S3 numbers are explained.

---

## 2026-11-15: The scenario decides which metrics are reported

**Problem.** The plan lists the five criteria for S1, E1 to R1 for S2 and U1 to
U5 for S3, and says the metric functions take an interval so that S2 and S3 can
reuse them. It does not say whether an S2 or S3 run also reports P1 to O5.

**Rejected.** All 27 metrics in every scenario. P1 and C1 assume one change
from v1 to v2, which S2 (three versions) and S3 (outage first) do not have, so
the columns would hold numbers with another meaning.

**Chosen.** `Scenario.reportedMetrics()` reads the structure of the scenario
file. A scenario with an `infraDown` step reports U1 to U5. Otherwise a scenario
with invalid versions reports E1 to E4 and R1. Otherwise it reports P1 to O5.
`NOT_CONVERGED` is set only where P1 is reported, so an S2 or S3 run never
carries it. `FAILED_REQUESTS` looks at `H` where A1 is reported and at the whole
run after the baseline elsewhere. `REGRESSION` and `LOW_RESOLUTION` look at the
whole run after the baseline in every scenario.

**Cost.** `runs.csv` has different columns per scenario. The S2 and S3 smoke
results have no latency or resource columns, although the raw data for them is
on disk.

---

## 2026-11-15: Every block contains every approach

**Problem.** The plan says a block contains one run of every approach and that
blocks continue until every approach has its valid runs. If one approach needs
more blocks than the others, it is open whether the others still run in those
blocks.

**Rejected.** Leaving out approaches that already reached their number. The
later blocks would then no longer be complete blocks, and the approach that
needed them would run under other conditions than before.

**Chosen.** Every block runs every approach. The campaign checks the target
only before a new block starts. An approach can therefore end with more valid
runs than `validRuns`, and all of them enter the statistics.

**Cost.** Up to one extra run per approach and extra block, about 6.7
minutes each in S1 and 8.7 minutes in S2 and S3. The number of runs per approach can differ, so `n` is reported in
every row of `summary.csv`.

---

## 2026-11-15: A failed core step stops the campaign

**Problem.** The plan's failure table says what happens when `commit` or
`trigger` fail (the run is INVALID) and when reset or deploy fail (the campaign
stops). It does not name a failing `infraDown`, `infraUp` or `deletePod`.

**Rejected.** Marking such a run INVALID and repeating it. These steps are done
by the core with `kubectl`, the same way for every approach. If one fails, the
cluster is in an unknown state and the next run would start from it.

**Chosen.** `StepExecutor` throws `CampaignStopped` when a step other than
`commit` ends with an exit code that is not 0. The load is stopped, the
infrastructure is scaled back, and the campaign ends with exit code 1. A failed
`commit` or `trigger` stays a property of the run and makes it INVALID.

**Cost.** One failing `kubectl` call ends a campaign of several hours. The run
in which the step failed is not written to disk, because it has no complete
timeline.

---

## 2026-11-15: Rollouts and the restore wait at most steadyTimeoutSeconds

**Problem.** The plan gives one time limit, 120 s, for the steady check in step
5. It gives none for the rollout after deploy, for the pods going away, or for
the infrastructure coming back after S3.

**Rejected.** `kubectl` defaults, which can wait for a very long time on a
rollout that never finishes. A second constant in the protocol file, which the
plan does not have.

**Chosen.** `kubectl rollout status` and `kubectl wait --for=delete` are called
with `--timeout=120s`, taken from `steadyTimeoutSeconds`. This covers the
rollout after deploy, the rollout after the gate variable is set, the pods of
the deleted Deployment, and the rollout of every scaled infrastructure
Deployment in the restore. A timeout stops the campaign.

**Cost.** The name of the constant now covers more than the steady check.
`kubectl delete deployment --wait=true` itself has no timeout.

---

## 2026-11-15: The delivery components of every approach must be up before every run

**Problem.** The plan says all delivery components of all approaches keep
running in `platform` during every run, so the background load is the same for
everyone. `InvariantCheck` as described reads only the workload Deployment and
the Service. After a failed S3 restore a component could stay at 0 replicas
without anyone noticing.

**Rejected.** Checking only the components of the approach that runs next.
Trusting the restore of the run before.

**Chosen.** Together with the invariants, the campaign reads every Deployment
named under `infrastructure` in any descriptor. Each needs at least 1 desired
replica and all desired replicas ready. Otherwise the campaign stops before the
load starts.

**Cost.** A few more `kubectl get` calls per run. A component that is slow to
become ready stops the campaign instead of delaying it.

---

## 2026-11-15: Instrument limits and fixed workload fields live in the protocol file

**Problem.** The plan's constants table does not hold every number the code
needs: the schedule lag limit of 100 ms, the 1 % limit for unsent requests, the
15 s resource sampling gap, the steady state numbers, and the fixed fields that
`InvariantCheck` compares. The table also names valid runs and blocks, which
differ between a smoke campaign and a full one.

**Rejected.** Constants in the Java code, which a reader of the protocol file
would not see. Valid runs in the protocol file, which would need a second
protocol for a smoke campaign.

**Chosen.** The protocol file holds the instrument limits
(`scheduleLagLimitMillis`, `unsentLimitRatio`, `resourceGapLimitSeconds`,
`coverageLimitMillis`, the four `steady*` fields, `retriesPerBlock`) and a
`workload` block with image, container name, requests and limits, readiness
probe, topology spread and Service fields. `validRuns` and `maxBlocks` are in
the campaign file. The protocol's `maxBlocks` of 25 is the upper limit, and a
campaign file that asks for more is rejected.

**Cost.** Two files have to be read to know a campaign. Both are copied into
`campaign.json` of the campaign folder.

---

## 2026-11-15: "Still served at the end", the length of A2 and short buckets

**Problem.** Three formulas of the plan leave a detail open. "v1 is still
served at the end of `H`" does not say how long the end is. A2 is a run of
failed requests "as a time span". A3 and F3 use buckets of 2 s and 1 s, and an
interval need not be a multiple of them.

**Rejected.** The single last answer as "the end", which depends on one random
request. Receive times for the span of A2, which would add the 2 s timeout to
every outage. A shorter last bucket, in which fewer pods answer only because
fewer requests fall into it.

**Chosen.** A version is still served when a successful answer with it was
intended in the last `coverageLimitMillis` (1 000 ms) of the interval. O4 uses
the same last second for "pods answering at the end of `H`". A2 is the number
of consecutive failed scheduled requests times the period of 20 ms. Buckets
start at the start of the interval, and a last bucket shorter than the bucket
length is left out.

**Cost.** An outage of n failed requests is reported as n times 20 ms, which
is a lower bound of its real length. Up to 2 s at the end of an interval are
not covered by A3.

---

## 2026-11-15: Raw data is saved before the campaign stops

**Problem.** Two errors can happen after a run has been measured completely:
the evaluator throws, or the infrastructure does not come back after an S3 run.
The plan says to stop and "keep what exists", but at that moment the run exists
only in memory.

**Rejected.** Stopping at once, which loses up to 360 s of measured data that
could show what went wrong.

**Chosen.** If the evaluation throws, the run is saved with the verdict
INVALID and the reason "the evaluation failed", then the campaign stops with
exit code 1. If the restore fails after the timeline was completed, the run is
evaluated and saved first, then the campaign stops. `runs.csv` and
`summary.csv` are written in both cases.

**Cost.** A folder can hold a run whose INVALID verdict comes from an error in
the evaluator. The reason says so, and `--evaluate` judges the run again.

---

## 2026-11-15: Smoke results are copied to results/aggregated

**Problem.** `results/raw/` is not committed, and one smoke campaign is 14 to
24 MB on disk. Without any committed file the numbers in the journal cannot be
checked from the repository.

**Rejected.** Committing the raw folders. Committing nothing.

**Chosen.** For each smoke campaign the small files are copied by hand to
`results/aggregated/<campaign id>/`: `runs.csv`, `summary.csv`,
`campaign.json`, `fingerprint.json`, the `approaches/` folder and the
`<run id>.meta.json` files. The observations, the resource samples and the
cluster files stay in `results/raw/` only. The runner does not make this copy.

**Cost.** The committed files cannot be re-evaluated, because `--evaluate`
needs the raw files beside them. The copy can be forgotten after a campaign.

---

## 2026-11-19: The unconfigured version is accepted after the baseline and sets a flag

**Problem.** probe-service answers `v0` when no external configuration reaches
it, because `demo.configVersion` defaults to `v0` in its `application.yml`. The
failure table of the plan makes a run INVALID when an answer carries a version
that no payload declares. A pod that starts without configuration during a run
is behaviour of the approach, and the rule would exclude such a run and repeat
it.

**Rejected.** Keeping the rule. Adding `v0` to the declared versions of every
scenario, which would also accept `v0` in the baseline and give it a place in
the version order that C3 uses. Changing probe-service so that it cannot start
without configuration, which would hide the case for every approach.

**Chosen.** The protocol file names the version: `unconfiguredVersion` is `v0`.
An answer with this version after the baseline leaves the run VALID and sets
the flag `UNCONFIGURED`. In the baseline `B` it still makes the run INVALID.
Every other version that no payload declares makes the run INVALID as before. A
campaign folder saved before this change has no `unconfiguredVersion` in its
`campaign.json` and is evaluated with the old rule.

**Cost.** P1, C1 and U4 follow v1 and v2 only. A pod that stays on `v0` does
not delay convergence in these metrics, so a run with the flag has to be read
together with U2 and the raw data. C3 does not count a pod that falls back from
v1 or v2 to `v0`. No approach produced `v0` in the smoke campaigns, so the rule
has only run in unit tests.

---

## 2026-11-19: P2 and C1 are censored when the change has not finished at the end of H

**Problem.** When v2 never appeared, P1 was censored at the length of `H` and
P2 and C1 were empty. `summary.csv` leaves empty values out, so the same run
counted for P1 and was missing for P2 and C1. When v2 appeared and v1 was still
served at the end of `H`, C1 was written as an exact number although the window
was still open.

**Rejected.** Leaving both empty. Writing C1 as 0 when v2 never appeared: no
mixed state was observed in such a run, and a 0 would rank a run without
delivery as the most consistent one.

**Chosen.** P2 follows the rule of P1. When v2 never appeared, P2 is the length
of `H` and censored. C1 is censored in every run in which P1 is censored. Its
value is the window seen so far, `t_last_old − t_first_new`, or 0 when v2 never
appeared, which `runs.csv` shows as `>0`. `C1_max` is empty for a censored C1,
because an open window has no upper bound. A censored value enters the
statistics as larger than every number, as for P1.

**Cost.** A run that never delivers counts as the worst case for C1, although
its replicas never disagreed. The median of C1 is censored when half of the
runs of an approach are. This changes the definitions of P2 and C1 in the plan
of 2026-11-15.

---

## 2026-11-19: A failed trigger during an outage sets a flag, and a trigger gets 15 seconds

**Problem.** In S3 the trigger of Way C is `kubectl exec` into the Config
Server pod, which the scenario has scaled to 0. The command failed after 60.0 s
with exit code 1. The failure table makes a run with a failed trigger INVALID,
so all three Way C attempts of the S3 smoke campaign were INVALID and the
campaign ended with exit code 2. The step executor waits for a step to finish,
so the 60 s also moved `deletePod` from 150 s to about 182 s, for Way C only.

**Rejected.** Keeping the rule, which leaves S3 without a result for Way C.
Removing the trigger from Way C in S3, which would measure a different approach
in one scenario. Adding `--pod-running-timeout` to the trigger command of
Way C, which puts a duration into a descriptor, where the plan allows none.
Running the trigger in the background, which lets it overlap with `deletePod`
and `infraUp`.

**Chosen.** The verdict rule and the trigger call both change. A failed trigger
makes the run INVALID only while the delivery components are up. If the commit
lies between `infraDown` and `infraUp`, the run stays VALID and gets the flag
`TRIGGER_FAILED`. A failed `commit` makes the run INVALID in every case. Every
trigger gets at most `triggerTimeoutSeconds`, 15 s in the protocol file. After
that the runner stops the command and records exit code 124. The `busrefresh`
calls of the S1 smoke campaign took about 2.4 s. The slowest commit of that
campaign, 5.1 s, plus 15 s still ends before the next step of S3, which is 30 s
after the commit.

**Cost.** A trigger that fails during the outage for a reason of the instrument
is counted as behaviour of the approach. A trigger slower than 15 s outside an
outage makes the run INVALID. The three Way C runs of 2026-11-15 evaluate as
VALID now. They ran without the timeout, so their `deletePod` is 32 to 35 s
late and they cannot be compared with new runs. On the cluster the timeout has
run once, in the Way C run of the S3 smoke campaign of 2026-11-19.

---

## 2026-11-20: Loki runs in its own namespace on the control-plane node

**Problem.** To find the cause of the Way B deadlock I had to switch on debug
logging by hand and save the Watcher's log to a file. The pods of a run are
deleted before the next run, and their logs go with them. I want the logs of
every run kept and searchable, without changing what the runner measures.

**Rejected.** Putting Loki into `platform`, which holds the delivery components
that the approaches are compared on. Installing it with a Helm chart: Helm is
not installed, the repository uses plain manifests, and a chart hides the
objects I want to understand. The distributed mode of Loki, which needs object
storage and several pods. Starting Loki only for a diagnosis, which keeps no
logs of campaign runs and makes the cluster of a diagnosis differ from the
cluster of a campaign.

**Chosen.** A namespace `monitoring` with the manifests in `deploy/monitoring/`.
Loki 3.7.10 runs as one process in a StatefulSet with a 5 Gi volume and stores
on the local filesystem, without authentication and with usage reporting off. A
`nodeSelector` and a toleration place it on the control-plane node, away from
the three workers that run the probe pods. It stays up during campaigns.

**Cost.** The control-plane node also runs the API server and etcd, which every
approach uses, so Loki's load is not free of effect on the measurement. I have
not compared a smoke campaign with and without it yet. The logs live on one
volume of one kind node and are gone when the cluster is deleted. No retention
is set, so the volume can fill up.

---

## 2026-11-20: Alloy reads pod logs through the Kubernetes API, with rights in two namespaces

**Problem.** Loki stores what it is sent and collects nothing itself. Something
has to read the logs of the pods in `thesis` and `platform`, add labels that
say where a line comes from, and send it on. The pods of a run are on the three
workers, which should carry as little extra load as possible.

**Rejected.** Promtail, which Grafana Labs replaced with Alloy. A DaemonSet
that reads the log files on every node, which puts a collector on each worker
and needs a mount of the node's file system. A ClusterRole, which would let the
collector read the logs of every namespace.

**Chosen.** One Alloy pod, version 1.22.0, on the control-plane node. Its
component `loki.source.kubernetes` reads the logs through the API server. Two
Roles give its ServiceAccount `get`, `list` and `watch` on pods and their logs
in `thesis` and in `platform`, and nowhere else. Every line gets the labels
`namespace`, `app`, `pod`, `container` and `node`.

**Cost.** Every log line passes through the API server and the kubelet of its
node, which the approaches use too. The read positions are kept in an
`emptyDir`. When the Alloy pod is replaced it reads the logs of the running
containers from their start and sends them again. A container that ends before
Alloy has seen it leaves no log in Loki. The label `pod` makes new streams in
every run, because every run has new pod names.

---

## 2026-11-20: Grafana is built from files and has no login

**Problem.** I want to read logs and results in a browser. A data source or a
dashboard that is clicked together in the browser lives in the database of the
Grafana pod and is gone with the pod.

**Rejected.** An admin password in a Secret, which is one more secret to keep
for a page that only a port-forward can reach. A volume for Grafana's database,
which would be a second copy of the dashboards that can differ from the files
in git. A NodePort Service: the kind cluster maps only port 30080 to the
machine, and another port needs a new cluster.

**Chosen.** Grafana 13.3.1 runs as one pod on the control-plane node. The Loki
data source and the two dashboards come from ConfigMaps in
`deploy/monitoring/grafana.yaml` and `deploy/monitoring/grafana-dashboards.yaml`.
Anonymous access has the role Admin and the login form is off. Grafana is
reached with `kubectl port-forward`. Usage reporting and update checks are off.

**Cost.** Everyone who can reach the port is an administrator. That is
acceptable only as long as no Service exposes Grafana outside the cluster. A
change made in the browser is lost at the next restart, so a dashboard has to
be changed in its file. The dashboards are JSON inside a YAML file, which is
hard to read and to compare between versions.

---

## 2026-11-20: The results of a campaign are loaded into Loki after it has ended

**Problem.** The raw results are NDJSON files with one line per request. I
want to see which version each pod answered over time, next to the pod logs of
the same minutes, without a second data store.

**Rejected.** Prometheus, which would have to collect in the cluster during a
run, while the results are complete in files afterwards. Letting the runner
send to Loki during a run, which adds work to the measuring process and makes a
run depend on Loki. The labels `pod` and `configVersion` on every request,
which multiplies the streams of a run. The two values stay in the line and are
read with `| json` in the query.

**Chosen.** The runner has the mode `--loki <campaign dir>` in the class
`LokiExport`. `tools/loki-load.sh` opens a port-forward to Loki, starts that
mode and closes the port-forward. A run becomes three streams with the label
`kind`: `request`, `step` and `run`. The other labels are `job="runner"`,
`campaign`, `scenario`, `approach` and `run_id`. Every line carries the wall
clock time of its event, the start of the run plus the offset the runner
measured. Before a run is loaded the exporter asks Loki for it and skips it if
it is there. Loki needs three settings for this: `reject_old_samples: false`,
higher ingestion limits, and `query_store_max_look_back_period: -1` in the
ingester.

**Cost.** Loading is a step by hand after a campaign. The question to Loki is
the only protection against loading a run twice, and Loki does store a run
twice: that happened once, before the third setting was in. The results exist
in two places. The files stay the source of `runs.csv` and `summary.csv`, and
Loki is only for looking. The times of the results come from the clock of the
machine and the times of the pod logs from the nodes. In kind both are the same
machine.

---

## 2026-11-21: Way D delivers through Argo CD and a Helm chart in Git

**Problem.** The three approaches so far change a ConfigMap or call a refresh
endpoint. Many teams do neither by hand. They commit to Git and a GitOps
controller makes the cluster follow. I want a fourth approach that is built the
way such a team would build it, so that its numbers say something about that
practice.

**Rejected.** Plain manifests in Git without Helm, which works. I chose Helm
because I want the setup close to what a team would run. A ConfigMap in Git with
Reloader for the
restart, which is Way A with another source and would measure Reloader a second
time. It stays the fallback in case the Helm design breaks a fixed field. The
full Argo CD install with API server, web page, Dex and notifications, which
adds four components that no step of a run uses. A namespace `argocd`, because
the delivery components of every approach live in `platform`.

**Chosen.** Argo CD 3.5.8 with three components in `platform`: application
controller, repo server and Redis. `deploy/platform/argocd/kustomization.yaml`
takes them from the official repository and is applied with
`kubectl apply --server-side -k`. The Helm chart of probe-service is on the
branch `way-d` of the configuration repository, in the folder `probe-service`.
A copy is in `deploy/way-d-gitops/chart/`. The chart renders the ConfigMap
`demo-config-gitops`, the Deployment and the Service. The Deployment is the one
of Way A with the same fixed fields, without the Reloader annotation, and with
the annotation `checksum/config` on the pod template. That annotation is the
hash of the rendered ConfigMap, so a new value in `values.yaml` changes the pod
template and Kubernetes starts a rolling restart. A configuration change is one
commit that edits `values.yaml`.

**Cost.** The application controller runs as a Deployment. The official install
uses a StatefulSet. I changed it because the runner scales and reads
Deployments only. The chart exists in two places, the configuration repository
and this repository, and nothing checks that they are the same. Argo CD has
cluster-wide read rights. After the sync the delivery is a rolling restart, so
Way D shares the inconsistency window of Way A and differs only in the time
before the restart starts and in the components it needs. Every Way D number
contains a round trip to GitHub, as for Way C. No pilot runs were made for a
tuning rule. The values are the defaults of Argo CD and the rollout settings of
Way A.

---

## 2026-11-21: Argo CD syncs without self-heal and reads its own branch

**Problem.** There is one test system for all approaches. Argo CD keeps running
while Way A, B and C are measured, and their runs delete and create the same
Deployment `probe-service` that Argo CD manages for Way D. The runner also sets
`CONFIG_GATE_ENABLED` on that Deployment with `kubectl set env`, for every
approach in the same way. Argo CD must not undo either.

**Rejected.** `selfHeal: true`, which makes Argo CD correct every difference
it sees. It would put the Deployment of the chart back during a run of another
approach. Removing
the Application after every Way D run, which needs a step in the core that only
one approach uses. A second Deployment name for Way D, because the protocol
fixes the name for all approaches. The branch `main` for the chart, because
every Way C commit would then be a new revision for Argo CD.

**Chosen.** The Application has `automated` sync with `selfHeal: false` and
`prune: false`. Argo CD then acts once per new commit and leaves later changes
in the cluster alone. It reads the branch `way-d`, which only Way D commits to.
The AppProject `thesis` allows one repository, the namespace `thesis` and the
kinds ConfigMap, Service and Deployment. I checked both conditions by hand on
2026-11-21. After a sync of a new commit the Deployment still had
`CONFIG_GATE_ENABLED=false`, and Argo CD showed `Synced` with the variable on.
With Way A deployed, Argo CD showed `OutOfSync` for four minutes and after one
forced refresh, started no sync, and the Way A pods were the same at the end.

**Cost.** Correcting drift is one of the reasons to use GitOps, and it is off
here, so the experiment says nothing about it. Argo CD shows `OutOfSync`
whenever another approach is deployed, which looks like an error and is none.
Argo CD compares the cluster with Git every few minutes during every run of
every approach. The period is the default of Argo CD, I did not set it. This
load is the same for all, but the numbers of the campaigns before 2026-11-21
were measured without it. The three Argo CD containers have no CPU or memory
requests. `kubectl apply` of Way A
now answers `service/probe-service configured`. Type, ports and selector are
unchanged, and I have not confirmed which field differs.

---

## 2026-11-21: Way D's trigger is a refresh annotation and its reset creates the Application again

**Problem.** Argo CD looks at Git every few minutes. In practice a
webhook from GitHub tells it about a commit at once. GitHub cannot reach a kind
cluster on my machine, and the install has no API server that could receive a
webhook. The second problem is the start of a run. The runner deletes the
Deployment and expects the approach to bring three replicas at v1 back. Without
self-heal Argo CD does not create a deleted Deployment again when the commit is
the same as before.

**Rejected.** For the trigger: waiting for the poll, which would measure a
timer of some minutes that a team with a webhook does not have. A
reconciliation period of a few seconds, which no one runs and which loads the
cluster. The Argo CD API server behind a tunnel, a new component and a service
on the internet only for this. For the reset: writing a sync operation into the
Application, which can meet a sync that Argo CD has just started by itself.

**Chosen.** The `trigger` of the descriptor is
`kubectl -n platform annotate application way-d argocd.argoproj.io/refresh=normal --overwrite`.
It does what the webhook does: it tells the controller to look at Git now.
`operatorActionsPerChange` is 2, commit and trigger, as for Way C. The `reset`
is `tools/way-d-reset.sh`. It pushes v1 with `tools/way-d-commit.sh`, deletes
the Application, applies `deploy/way-d-gitops/application.yaml` again and waits
until the Application is `Synced` at the pushed commit, the Deployment exists
and the ConfigMap holds v1. A new Application has no sync history, so Argo CD
syncs it once. The Application has no finalizer, so deleting it leaves the
objects in `thesis`. The `manifests` entry `deploy/way-d-gitops` applies the
same Application file, which changes nothing after the reset.

**Cost.** With a webhook a change is one operator action. Here it counts two.
The trigger writes to the Kubernetes API and succeeds while Argo CD is scaled
to 0, so in S3 I expect no `TRIGGER_FAILED` and a delivery after `infraUp`.
That is not tested. The reset holds logic that the core has for no other
approach, and it needs GitHub, so a run cannot start when GitHub is not
reachable. The sync history of the Application is lost at every run. The first
creation of the pods is done by Argo CD inside `reset`, not by the `deploy`
step of the runner. Way D was added to `protocol/protocol-v1.json` while
`protocolVersion` is still 1. Whether the number changes is open, see journal
entries 08 and 10.

---

## 2026-11-21: S4 commits two valid changes 10 seconds apart

**Problem.** S1 changes the configuration once and waits. In operation changes
also follow each other closely: a correction right after a change, or a
generator that writes a new version every few minutes. Public incident reports
show what can go wrong then. In the
[Cloudflare outage of 18 November 2025](https://blog.cloudflare.com/18-november-2025-outage/)
a file that was generated every five minutes was sometimes good and sometimes
bad, and the network failed and recovered in turn. In the AWS DynamoDB outage
of October 2025 two workers applied DNS plans of different age at the same
time and the endpoint ended with an empty record. I know that one from the
[InfoQ summary](https://www.infoq.com/news/2025/11/aws-dynamodb-outage-postmortem)
and have not read the [AWS report](https://aws.amazon.com/message/101925)
itself. No scenario so far shows whether an approach ends on the last version
when a second change arrives while the first is still on its way, or which
versions the replicas serve in between.

**Rejected.** A gap shorter than the fastest delivery, so that the second
commit lands inside the first delivery for every approach. Way C converged in
a median of 1.6 s in the pilot runs and its commit alone took about 4 s, so no
fixed gap does that. A gap per approach, which would let an approach shape its
own test. Three or more commits, which make a run longer before one pair has
been looked at. P1 and C1 of S1, which compare v1 with one new version and
have no place for a third. A new protocol version: S4 adds a scenario file and
changes no constant, step or metric of S1 to S3, and the plan names further
scenario files on the same core as the way to cover more cases.

**Chosen.** `scenarios/s4-rapid-changes.json`: commit v2 at 0 s, commit v3 at
10 s, both with `timeoutMs` 1000, gate off, load for 150 s after the second
commit, 10 valid runs. The gap is the same operator behaviour for every
approach. Whether the second commit meets a delivery in progress is a property
of the approach and is read from the data. 10 s lies inside Way A's rollout
(median 28.2 s in the pilot runs) and inside Way B's 90 s `refreshDelay`. A
scenario with more than one commit, no invalid version and no `infraDown`
reports seven metrics over the time after the baseline:

| Id | Metric | Definition | Unit |
|---|---|---|---|
| Q1, primary | Final convergence time | From `T0` of the last commit to the last answer that does not carry the last version. Censored with the flag `NOT_CONVERGED` if such an answer arrives in the last 10 s of the run | ms |
| Q2, primary | Mixed-version time | Total time in which more than one version was served, computed as U3 | ms |
| Q3 | Most versions at once | Highest number of versions served at the same time | count |
| Q4 | Intermediate version exposure | Distinct pods that answered with v2, and the number of those answers | count |
| Q5 | Pod regressions | C3 over the three versions | count |
| Q6 | Failed-request ratio | A1 over the whole run after the baseline | ratio |
| Q7 | Commit gap | `T0` of the last commit minus `T0` of the first | ms |

Q7 is there because the steps run one after the other. A commit and trigger
that take longer than 10 s push the second commit back, and Q7 shows by how
much. The code is in `SuccessiveChanges`, and Q2 and Q3 share one sweep in
`InfrastructureOutage`.

**Cost.** One run takes about 6.8 minutes (250 s measured). Four approaches
and 10 blocks need about 4.5 hours. For Way C the two changes most likely
arrive one after the other, so S4 may say little about it that two S1 runs do
not. Failed requests do not delay Q1 as they delay R1. They are counted in Q6
only. One gap is measured, and another gap may give another order of the
approaches. The metric ids grow from 27 to 34, and `NOT_CONVERGED` has a
second meaning in S4. The scenario has unit tests and has not run on the
cluster yet.

---

## 2026-11-21: Each approach is tested as teams run it, with nothing built for it

**Problem.** The incident reports of 2025 end with the same fixes: staged
rollout with health checks, and automatic rollback. None of the four
approaches rolls back by itself. Ways A and D stage a change, because they
restart pods one at a time (`maxSurge: 1`, `maxUnavailable: 0`) and the
readiness gate stops the rollout at the first bad pod. Ways B and C refresh
all replicas within seconds. I had to decide whether every approach gets
staging and rollback before I compare them, and what a fair comparison is if
they do not.

**Rejected.** A script for Ways B and C that refreshes one pod, checks it and
then continues or reverts. The numbers would describe my script, which no team
runs. Argo Rollouts for Way D only, which would let D win S2 through a tool
the others did not get. Argo Rollouts for all four: it replaces the Deployment
of Ways A and D and offers nothing for a refresh in place, so Ways B and C
would still need code of my own. A rollback command per approach in the
descriptor, which would let each approach take its own shortest path and make
R1 hard to compare.

**Chosen.** One rule decides what belongs in the test. An approach is measured
in the configuration that teams commonly run, tuned by the same rule as
before. What the mechanism does by itself is a result. What I would have to
build for it is not part of the test. The staging of Ways A and D counts,
because it comes from the rolling update, and its absence in Ways B and C is a
finding. Rollback is the same for every approach: a commit of good values at
the source, issued by the core at the same offset. In S2 that is the v3 commit
after 120 s. It stands for a `git revert` by an operator, and R1 is the
rollback time. What each approach would need for an automatic rollback is
discussed approach by approach in the thesis text and is not measured. If Argo
Rollouts is added later, it is a fifth approach with its own descriptor and
its own control campaign.

**Cost.** The thesis has no measured result for automatic rollback, which is
what the large operators built after their outages. The 120 s of detection
time stay a protocol constant, so the gain from faster detection is not shown.
"Commonly run" rests on tool documentation and on adoption figures such as the
[CNCF end user survey of 2025](https://cncf.io/announcements/2025/07/24/cncf-end-user-survey-finds-argo-cd-as-majority-adopted-gitops-solution-for-kubernetes).
I found no data on how teams roll back. The pods of Ways A and D read
ConfigMaps with fixed names (`demo-config`, `demo-config-gitops`), so going
back to the old pods would not bring the old values back. That point belongs
in the text on rollback. Three inequalities remain and are only stated: Ways C
and D read from GitHub, the Watcher image of Way B runs emulated, and the 10 s
gap of S4 falls inside the delivery of some approaches and after it for
others.

---

## 2026-11-21: S5 deletes a ready pod while the invalid configuration waits at the source

**Problem.** In S2 a rolling restart stops at the first pod that does not
become ready, and the old pods keep serving. In the smoke run Way A exposed 0
replicas and kept 3 serving. That looks safe, but the invalid value is still
in the source. Incident reports describe the same state. At
[Azure Front Door on 29 October 2025](https://techcommunity.microsoft.com/blog/azurenetworkingblog/-/4479416)
the bad configuration overwrote the last known good snapshot, and loading the
configuration again took about 4.5 hours. In the
[Cloudflare outage of 20 February 2026](https://blog.cloudflare.com/cloudflare-outage-february-20-2026/)
there was no snapshot to go back to, and about 300 prefixes were restored by
hand. The pods of Ways A and D read ConfigMaps with fixed names, so a pod that
starts in this state reads the invalid value. S2 has no pod start between the
bad commit and the fix and cannot show this.

**Rejected.** `deletePod` as in S3. It deletes the first pod by name, ready or
not. During a stopped rollout of Way A or Way D there are four pods, three old
and ready and one new and unready, and the name order of two ReplicaSets
follows their hashes. The step would sometimes delete the pod that serves
nothing. Changing `deletePod` itself: in S3 all pods are ready, so its runs
would not change, but the step belongs to the frozen S3. A scale-out step in
place of a deletion, which needs a replica count other than the fixed 3. A new
set of metrics: E1 to E4 and R1 already hold what the scenario asks, and with
the same metrics S5 can be compared with S2 directly.

**Chosen.** `scenarios/s5-bad-config-restart.json` has the steps of S2 with
one step between them: commit v2 with `timeoutMs` `abc` at 0 s,
`deleteReadyPod` at 60 s, commit v3 with `timeoutMs` 1000 at 120 s, gate on,
10 valid runs. The new step `deleteReadyPod` deletes the first pod by name
among the pods that are ready and not being deleted. If no pod is ready, it
deletes the first by name, as `deletePod` does. The rule is the same for every
approach. S5 reports the metrics of S2. The number to read is E4, the lowest
number of serving replicas, next to the E4 of S2.

**Cost.** One run takes about 8.7 minutes. Four approaches and 10 blocks need
about 5.8 hours. I expect a difference to S2 only for Ways A and D: 2 serving
replicas where S2 had 3. In Ways B and C the replicas become unready by the
refresh anyway, so S5 will mostly repeat S2 for them. That is an expectation
and not a result. The core has a fifth step. The readiness of a pod is read
from the Kubernetes API when the step starts and can have changed by the time
the pod is deleted. E4 counts answering pods in buckets of 2 s, so a short dip
can be missed. The scenario has unit tests and has not run on the cluster yet.

---

## 2026-11-23: probe-service writes one row to PostgreSQL per request

**Problem.** My professor asked for a database. On 2026-11-22 he confirmed by
email what he means: the service under test accesses the database while it
processes requests ("Der zu testende Dienst greift bei der Verarbeitung von
Anfragen auf die Datenbank zu"). He did not say which database, and not
whether the service reads or writes. Until now `/probe` touched nothing
outside the pod.

**Rejected.** The database as a configuration source. That would be a fifth
delivery approach, and the email describes a database that the service uses
while it answers requests. Keycloak, which I considered and
turned down; reason not recorded. An in-memory database inside each pod: the
tests and the cluster use the PostgreSQL 17.2 image only, and no in-memory
database appears in the code; reason not recorded. Reads per request: the
code only writes, and `findByPod` is used by the tests; reason not recorded.

**Chosen.** One PostgreSQL 17.2 in its own namespace `data`, as a StatefulSet
with one replica and a 1 Gi volume, on the control-plane node like Loki
(`deploy/data/`). Flyway creates the table `probe_request` (`id`,
`received_at`, `pod`, `config_version`) when the service starts. Every
`GET /probe` inserts one row with the pod name and the configuration version
of the answer, inside a transaction that first sets the PostgreSQL
`statement_timeout` to the effective `demo.timeoutMs`. That value is
`timeoutMs` when it lies in [100, 30000], and 1000 when it is out of range or
not a number. A database error or a timeout answers 503 with
`{"error":"database"}`. A connection from the pool is awaited for at most
1000 ms. The image is `probe-service:0.3.0`.

**Cost.** `demo.timeoutMs` now changes what a request does, where before it
was only checked. An invalid value such as `abc` still writes the row with
1000 ms, so S2 and S5 behave as before for `/probe`. Each request is slower by
one round trip and one insert, and all replicas share one database, so
latency numbers of 0.3.0 should not be mixed with those of 0.2.0. The database is
not in the readiness group (`readinessState,configGate`), so a pod whose
database is down stays ready and answers 503. Flyway runs when a pod starts,
so I expect a pod that cannot reach the database not to start at all; not
verified. The table grows with every request and is never emptied. The
`postgres` StatefulSet is not in the `infrastructure` list of any descriptor,
so the runner does not check it before a run. The placement on the
control-plane node adds load next to the API server and etcd, as Loki does.

---

## 2026-11-23: probe-service and config-server move to Spring Boot 4.2

**Problem.** The database commit pinned Testcontainers 1.21.4 and Flyway
10.22.0 on top of Spring Boot 3.3.4. Seven minutes later both services moved
to Spring Boot 4.2.0 and Spring Cloud 2026.0.0, and the two pins were removed.
Why the pins were needed and why the upgrade came then: reason not recorded.

**Rejected.** Staying on Spring Boot 3.3.4 with the two pinned versions, which
is the state of commit `0f924ff`; reason not recorded.

**Chosen.** Spring Boot 4.2.0 and Spring Cloud 2026.0.0 for `probe-service`
and `config-server`. The code follows the new names: `spring-boot-starter-webmvc`,
`spring-boot-starter-flyway`, `spring-boot-starter-jdbc-test`, the health
classes in `org.springframework.boot.health.contributor`, Jackson 3
(`tools.jackson`, `asString()`) and Testcontainers 2
(`testcontainers-postgresql`, `org.testcontainers.postgresql`). The Config
Server image is `config-server:0.2.0`.

**Cost.** Both services changed their framework in the middle of the
experiment. Every smoke campaign before 2026-11-23 ran on Spring Boot 3.3.4,
so differences in start time, refresh or bus behaviour between old and new
runs can come from the upgrade and not from the database. Way C changes most,
because both of its Spring parts moved. I have no record of a run on the
cluster with Spring Boot 4 before the S1 smoke campaign of 2026-11-28.

---

## 2026-11-23: Every Way gets the database settings from one Secret through environment variables

**Problem.** The pods of all four Ways need the address, user and password of
the database. The four Ways deliver configuration in four different ways, and
the database settings are not the configuration under test.

**Rejected.** Delivering the database settings through each Way's own channel
(ConfigMap, mounted files, Config Server, Helm values); reason not recorded.
Relying on the
defaults in `application.yml` alone (`DB_URL`, `DB_USER`, `DB_PASSWORD` default
to the cluster address and `thesis`); reason not recorded. Reading the Secret
`postgres-credentials` of the namespace `data` directly: a pod can only refer
to a Secret in its own namespace.

**Chosen.** A Secret `probe-db` in `thesis` (`deploy/probe-db-secret.yaml`)
holds `username` and `password`. The four Deployments (Ways A, B and C, and the
template of the Helm chart of Way D) set `DB_URL` as a plain value and
`DB_USER` and `DB_PASSWORD` from `secretKeyRef`, in the same way for every Way.
For Way D the Secret is not part of the chart. The AppProject only allows
ConfigMaps, Services and Deployments, so Argo CD could not create it anyway.

**Cost.** The user and password are written twice, in `postgres-credentials`
and in `probe-db`, and both are in Git as plain `stringData` (`thesis` /
`thesis`). That is acceptable for a test cluster and not for production. A
change of the password needs both Secrets and a restart of the pods. The Secret
`probe-db` has to be applied by hand before any Way. No descriptor, script or
runbook applies it or `deploy/data/` yet. The Way D chart is in Git twice and
both copies have to carry the variables.

---

## 2026-11-28: The protocol file names image 0.3.0 and keeps protocol version 1 for the smoke runs

**Problem.** The database commits of 2026-11-23 moved every Way to
`probe-service:0.3.0`. `protocol/protocol-v1.json` still said `probe-service:0.2.0`.
`InvariantCheck` compares the two as text, so the first campaign with the database
stopped before its first run on 2026-11-28:
`image is probe-service:0.3.0, the protocol says probe-service:0.2.0`.
The check did its job. The protocol file was not updated when the image changed.

**Rejected.** Pointing the manifests back to 0.2.0: that image has no database,
and the database is what the professor asked for. Giving the database image the
tag 0.2.0: two different images would carry one name, and the fingerprint of old
and new campaigns could no longer be told apart by the tag. Raising
`protocolVersion` to 2 today: the gate mode that keeps the last good values is
still undecided and needs another image, so a version 2 today would be followed
by a version 3 before any full campaign.

**Chosen.** `workload.image` in the protocol file is `probe-service:0.3.0`.
`protocolVersion` stays 1 until the freeze planned for December, when the image,
the four approaches, the five scenarios and the gate decision become version 2
together. The same tag changed in the test fixtures of the runner
(`ProtocolTest`, `FingerprintTest`, `InvariantCheckTest` and the two files in
`src/test/resources/invariants/`).

**Cost.** Smoke campaigns from 2026-11-28 on carry `protocolVersion` 1 and a
different image than the campaigns of 15 to 21 November. Their numbers must not
be put in one table without saying so. The image is in `fingerprint.json` of
every campaign, so the two groups can be told apart. No full campaign may run
before version 2 is frozen.

---

## 2026-11-28: The runner empties the probe_request table before every run

**Problem.** Every `GET /probe` inserts one row into `probe_request`, and nothing
deleted rows. One run sends about 12,000 requests, so the planned full campaigns of
about 31 hours would leave about 5.6 million rows on a 1 GiB volume. Later runs
would also insert into a bigger table than earlier runs, and the order of the runs
would then be one more difference between them.

**Rejected.** A step in each approach descriptor: the table has nothing to do with
how a Way delivers configuration, and four copies of the same step could drift
apart. Emptying the table once per campaign: the runs inside a campaign would still
see different table sizes. `delete from probe_request`: it leaves dead rows behind
until vacuum runs, so the file on disk does not shrink. Emptying the table right
before the load, after the steady check: the probe-service pods are up then, and a
broken table would only show up during the measurement. Names written into the
Java code: the protocol file is where the runner keeps every fixed name of the
workload, and it is copied into `campaign.json` of every campaign.

**Chosen.** A core step in `Campaign.runOnce`, the same for all four Ways, right
after the old pods are gone and before the reset of the approach.
`ClusterControl.emptyTable` runs
`kubectl -n data exec postgres-0 -c postgres -- psql -U thesis -d probe -v ON_ERROR_STOP=1 -c "<sql>"`
with the steady timeout of the protocol (120 s) as its limit. The SQL is
`do $$ begin if to_regclass('probe_request') is not null then truncate table probe_request; end if; end $$`:
Flyway creates the table only when probe-service starts for the first time, so on
a new cluster the table does not exist before the first run, and a plain
`truncate` would stop that run. At that point no
probe-service pod exists, so no insert waits for the lock that `truncate` takes,
and the steady check that follows writes new rows and so shows that the table
works again. Like the other core steps, a non-zero exit code stops the campaign
with exit code 1. Namespace, pod, container, user, database and table are in a new
object `database` in `protocol/protocol-v1.json`. `protocolVersion` stays 1, as in
the entry before this one; the freeze as version 2 in December takes the new
fields with it.

**Cost.** One more `kubectl exec` per run, well under a second. The table is not
exactly empty when the load starts: the steady check writes 120 or more rows first,
about the same number in every run. A wrong table name in the protocol file would
be skipped without an error, because the step cannot tell it from a table Flyway
has not created yet; `ProtocolTest` pins the name. A jar built before this change cannot read the
protocol file any more, because the runner rejects unknown fields; the jar has to
be built again. The runner now needs PostgreSQL even for a Way that would work
without it, which is true for every Way since 0.3.0 anyway. The rows of a run are
lost when the next run starts; nothing in the evaluation reads them.

---

## 2026-11-28: probe-service tests load Mockito as a Java agent at JVM start

**Problem.** Every `mvn test` of probe-service printed three warnings: Mockito was
"self-attaching to enable the inline-mock-maker", the JDK said that dynamically
loaded agents will be disallowed in a future release, and the JVM said that class
data sharing works only for boot loader classes. No test uses Mockito directly;
Spring Boot's test support starts it. On a later JDK the self-attach would stop
working and the tests would fail.

**Rejected.** Leaving it: the warning is a dated failure. Switching Mockito to the
subclass mock maker: it cannot mock final classes, and it changes Mockito's
behaviour for a problem that is only about how it is loaded. Turning the JDK
warning off with `-XX:+EnableDynamicAgentLoading`: it hides the message and keeps
the mechanism the JDK is removing.

**Chosen.** The way Mockito's documentation describes: in
`services/probe-service/pom.xml` the `maven-dependency-plugin` goal `properties`
gives the path of the `mockito-core` jar as `${org.mockito:mockito-core:jar}`,
and `maven-surefire-plugin` starts the test JVM with
`-Xshare:off -javaagent:${org.mockito:mockito-core:jar}`. `-Xshare:off` turns off
class data sharing in the test JVM only, which removes the third warning. The
`@{argLine}` prefix that some guides show is left out, because no other plugin
here sets `argLine`, and with nothing to fill it the test JVM does not start.

**Cost.** Two plugin blocks in the pom. Without class data sharing the test JVM
might start a little slower; the whole build took 12.1 s against 12.4 s before.
If a coverage plugin such as JaCoCo is added later, its `argLine` has to be joined
with this one by hand. 29 tests, 0 failures, no warnings.

---

## 2026-11-28: Protocol version 2 is frozen for the full campaigns

**Problem.** Version 1 was frozen on 2026-11-15 with three approaches, three
scenarios and `probe-service:0.2.0`. Since then Way D, S4, S5, the database, image
0.3.0 and the step that empties `probe_request` came in, and `protocolVersion`
stayed 1 each time (entries of 2026-11-21 and 2026-11-28). The number 1 now stands
for two different setups, and the full campaigns S1 to S5 would have carried it
too. The entry on image 0.3.0 planned the freeze for December, after the two open
gate questions.

**Rejected.** Raising the number inside `protocol/protocol-v1.json`: the S2 to S5
smoke campaigns of today read that file while I write this, and their results name
it. Waiting for December: the two gate questions are decided today (next two
entries), and neither needs a new image, so nothing is left that would force a
version 3 before the campaigns. Moving the smoke campaigns to version 2 as well:
they are in use and belong to the history of version 1. A runner rule that a full
campaign needs version 2 or later: the runner can tell a full campaign from a smoke
campaign only by its name, so I pin the file references in tests instead.

**Chosen.** A new file `protocol/protocol-v2.json` with the content of version 1
and `protocolVersion` 2: four approaches, image `probe-service:0.3.0`, and the
`database` object (namespace `data`, pod `postgres-0`, container `postgres`, user
`thesis`, database `probe`, table `probe_request`). `campaigns/s1.json` to
`campaigns/s5.json` point to it. The smoke campaigns stay on version 1.
`Protocol.read` now refuses a file named `protocol-v<N>.json` whose
`protocolVersion` is not N, so a copied file cannot keep the old number.
`ProtocolTest` pins that version 2 equals version 1 apart from the number, and
`CampaignConfigTest` pins version 2 for the full campaigns and version 1 for the
smoke campaigns. The gate modes and the readiness group are not fields of the
protocol file. They are part of the image 0.3.0 (`ConfigRules`, `application.yml`),
and the image tag is a field that `InvariantCheck` compares with every Deployment.
Each scenario file sets the gate on or off.

**Cost.** The constants of version 2 are the ones measured on this MacBook. Open
point 4 of [journal entry 11](../document/journal/11-scenarios-from-incident-reports.md#open-points)
says the kubelet delay, the settle time, the `preStop` delay of Way A and the pilot
blocks have to be measured again on the work laptop. If one of them changes, that
is version 3 with its own entry. Smoke results (version 1) and full results
(version 2) carry different numbers although the files differ only in that number.
A jar built before today reads `protocol-v2.json` without error, because the file
has no new field, but it does not run the file name check; the jar has to be built
again.

---

## 2026-11-28: Protocol version 2 keeps the readiness gate that makes a pod unready

**Problem.** Open point 2 of
[journal entry 11](../document/journal/11-scenarios-from-incident-reports.md#open-points)
asked for a second gate mode in probe-service: when a new configuration is
invalid, the pod keeps its last good values and stays ready. Cloudflare, Azure and
Google moved to this after their outages. It would also end the Way B deadlock of
[journal entry 07](../document/journal/07-way-b-gate-deadlock.md), because the pods
would stay ready and receive the refresh with the fix. The mode needs new code and
a new image, so it had to be decided before the freeze.

**Rejected.** Keeping the last good values in place of today's gate in S2 and S5:
it needs image 0.4.0 and new S2 and S5 smoke runs, and it is behaviour I would
build into the service. By the rule of 2026-11-21 each approach is measured as
teams run it, and no Way brings this mode with it. Measuring both modes: S2 and S5 would run twice, about 11.6 hours
more, for a mode that none of the four Ways ships with.

**Chosen.** The two modes of probe-service 0.3.0. With `CONFIG_GATE_ENABLED`
`false` (S1, S3, S4) an invalid value is taken over and the pod stays ready. With
`true` (S2, S5) the pod reports not ready while `ConfigRules` finds a violation, so
the Service stops routing to it and a rolling update stops at that pod. The image
stays 0.3.0. Keeping the last good values goes into the thesis text, as part of
what each Way would need for an automatic rollback.

**Cost.** The thesis has no measurement of a service that keeps its last good
configuration, which is what the operators in the incident reports built. The Way B
deadlock stays in S2 and S5 and is reported as a finding.

---

## 2026-11-28: The database stays out of the readiness group

**Problem.** Since 0.3.0 every `GET /probe` writes to PostgreSQL. The readiness
group is `readinessState,configGate`, so a pod whose database is down stays ready
and answers 503 (open point 3 of
[journal entry 12](../document/journal/12-database-behind-the-probe-service.md#open-points)).
I had to decide before the freeze whether that is right for the experiment.

**Rejected.** Adding the database health indicator of Spring Boot to the readiness
group. During a database outage all three pods of every Way would become not ready
at once and the Service would have no endpoints. In Way B the Watcher would then
send no refresh to any pod, the deadlock of journal entry 07 for a cause that has
nothing to do with configuration delivery. The readiness of a pod would no longer
tell a configuration fault from a database fault. It would also need a new image.

**Chosen.** The readiness group stays as it is in 0.3.0. A database fault shows as
503 answers from ready pods, in the same way for all four Ways.

**Cost.** During a database fault a pod is ready and still fails every request, so
readiness and answers disagree. No scenario takes the database down, so this
matters only for an accidental fault, which the evaluation would see as failed
requests in every Way at the same time. The runner still does not check the
database before a run (open point 2 of journal entry 12).

---

## 2026-11-28: Every run starts by deleting the Argo CD Application of Way D

**Problem.** The S3 smoke campaign `results/raw/20261128-225756_s3-smoke` stopped
before its second run with `Campaign stopped: the state is not steady after 120 s`.
Its first run was Way D. S3 scales the Argo CD controller, repo server and Redis
to 0 at 90 s, the commit of v2 (`c065af7`) comes at 120 s and `infraUp` at 210 s.
The controller came back at 22:04:40 UTC, its first comparison ended in sync status
`Unknown` and the next one, at 22:07:04, in `OutOfSync`. The run ended at 22:07:10
with v1 on all 18001 answers. The Application `platform/way-d` stayed in the
cluster with automated sync. At 22:09:09, during the preparation of the Way B run,
its automated sync applied `c065af7` and replaced the Way B Deployment
`thesis/probe-service` with the Way D one (tracking id
`way-d:apps/Deployment:thesis/probe-service`, values from `demo-config-gitops`,
v2). The steady check then saw v2 and new pod names. `selfHeal: false` keeps Argo
CD away from the other Ways only as long as no new revision is waiting. Any Way D
run that ends before Argo CD has applied its last commit leaves such a revision
behind. Today only S3 does that, because only S3 stops Argo CD.

**Rejected.**
- Keep Way D running until Argo CD has synced. The observation window is the same
  150 s for every Way. A longer window for one Way would change what U4 and the
  other metrics mean for it, and in S3 the late sync is the result being measured.
- A core step that waits until Argo CD reports `Synced` before the next run. The
  core would need to know Argo CD, and the wait would let the pending revision
  roll out first, so the next run would start after an extra rollout that the
  other Ways do not get. If the sync never comes, the campaign waits with no
  bound that the protocol defines.
- Checks or cleanup in the reset of Way A, B and C. Three Ways would each carry
  code for a fourth one, and a new Way would have to know about all others.
- Turning off automated sync and syncing from the `trigger`. That changes how
  Way D delivers, the thing under test, and adds an operator action per change
  to `declared`.
- Patching `syncPolicy` to suspend automated sync at the end of a Way D run. It
  does the same as deleting the Application, needs a second command in the reset
  to turn it back on, and runs only if the Way D run reaches its end. A campaign
  that stops inside a Way D run would leave the next campaign with the same
  problem.

**Chosen.** The approach descriptor gets an optional `release` command. At the
start of every run, before the Deployment is deleted, the core runs the `release`
of every approach that has one, in the order of the protocol file. A failed
`release` stops the campaign. Way D's `release` is `kubectl -n platform delete
application way-d --ignore-not-found --wait=true`. The Application has no
finalizer, so its resources stay and the next step of the core deletes the
Deployment as for every Way. The `reset` of Way D applies the Application again,
so a Way D run starts as before. Way A, B and C have no `release`. Every run of
every Way now starts from the same state: no delivery component of another Way
can act on `thesis/probe-service`, and this also holds for the first run of a
campaign after one that stopped.

**Cost.** One `kubectl delete` of about a second in the preparation of every run,
outside the measured window. The descriptor schema has one field more, the
`DeliveryAdapter` one method more, and the copies under `results/raw/.../approaches/`
show `"release" : null` for Way A, B and C. The jar built before this change reads
descriptors with `FAIL_ON_UNKNOWN_PROPERTIES` and refuses a `release` field. The
line therefore went into `approaches/way-d/approach.json` only after the smoke
campaigns S4 and S5 had ended, on 29 November, together with a rebuild of the jar. The new jar reads the descriptors without the line. S3 has to be
run again in full. The runs of S1, S2, S4 and S5 are not affected, because Argo CD
synced inside their Way D runs.

## 2026-11-29: Protocol version 3 runs every Way with only its own tools

**Problem.** Up to protocol version 2 the tools of all four Ways run during every
run: Reloader, the Configuration Watcher, Config Server, RabbitMQ and the three
parts of Argo CD. A run of Way A therefore had Argo CD, RabbitMQ and the others
in the cluster, and one of them could act on `thesis/probe-service`. That happened
once: in the S3 smoke campaign of 28 November a late Argo CD sync replaced the
Way B Deployment (see the entry of 2026-11-28 on the `release` step). The tools of
the other Ways also use CPU and memory on the same nodes during every run. In a
real system a team picks one Way and the tools of the others are not installed.

**Rejected.**
- One namespace per Way. It keeps the Ways from touching each other's Deployment,
  but the tools still run. A late Argo CD sync would then roll out in its own
  namespace while another Way is being measured on the same nodes.
- Running all scenarios of one Way first, then the next Way. It avoids starting
  and stopping tools per run, but the Way would then be tied to the time of day:
  heat, other programs on the laptop and a growing Loki fill up over the 31 hours
  would fall on one Way. The random block order exists to spread exactly that over
  all Ways.
- Uninstalling and installing the tools per run. Scaling to 0 removes every pod
  and so every effect on the cluster, keeps the Deployments for the fingerprint
  and is much faster than a Helm install.

**Chosen.** The protocol file gets the optional field `infrastructureScope`. It is
`all` or missing in versions 1 and 2, which keeps their behaviour, and `run` in
the new `protocol/protocol-v3.json`, which is otherwise equal to version 2. With
`run` the campaign does three things:

1. At the start it reads the replica count of every tool Deployment of every
   approach, keeps it (at least 1) and scales every tool up to it, before the
   fingerprint. A tool left at 0 by a stopped campaign is started again.
2. In every run, after the `release` step and before the Deployment of the
   service is deleted, it scales the tools of every other approach to 0 and
   those of the approach under test to their kept count, each followed by
   `kubectl rollout status`. For a tool scaled to 0 it then waits with
   `kubectl wait --for=delete pod` on the selector of its Deployment until no pod
   is left, also none that is still shutting down. A fixed pause was rejected: it
   either waits longer than needed or too short, and it never reports a pod that
   hangs. The settle time of 100 s follows as before.
3. The invariant check before the load requires the tools of the approach under
   test to be up and ready, and every tool of another approach at 0 desired and
   0 existing replicas. Otherwise the campaign stops.

After the last run, and also after a stopped campaign, every tool is scaled back
to its kept count, so the Ways can be used by hand. The `release` step of Way D
stays. It deletes the Application before Argo CD is started again for a Way D run,
so no old pending sync can start. All campaign files, full and smoke, point to
version 3. The results of the old smoke campaigns keep their own copy of the
protocol in `campaign.json`.

**Cost.** Every run starts with up to seven `kubectl scale` and `rollout status`
calls, outside the measured window. Starting Config Server, RabbitMQ or Argo CD
takes up to about a minute, so a campaign gets longer by up to a minute per run.
The tools of a Way are freshly started at the beginning of each of its runs; the
settle time of 100 s lies between the start and the first change. The results of
version 3 are not directly comparable with the smoke results of versions 1 and 2,
so all five smoke campaigns are run again. The protocol schema has one field more
and the runner 12 more tests (571). A first S1 smoke campaign on version 3,
`results/raw/20261129-105248_s1-smoke`, was stopped by hand after one VALID Way D
run, before the wait for deleted pods was added.

---

## 2026-11-29: Every Way is measured in a default and a hardened profile

**Problem.** The smoke campaigns show failures that teams in practice fix with
settings their tools already offer. Reloader misses a change made while it is
down (Way A, S3). The Watcher sends no refresh to pods that the readiness gate
made unready, so Way B does not recover in S2 and S5. The Way C trigger fails
during the outage and nobody repeats it (S3). Argo CD did not apply the commit
within 150 s after it came back (Way D, S3): its log shows a refresh 1 s after
the start, while the repo-server was not ready yet, then "Skipping auto-sync:
application status is Unknown", and the next try only after its resync period
of 2 minutes plus up to 1 minute of jitter. The entry of 2026-11-21
measures each Way as teams commonly run it, with nothing built for it. That
answers what a Way does out of the box, but not what it costs to make it
robust, which a team choosing a Way also needs to know.

**Rejected.**
- Only the default profile, with the fixes discussed in the text. The decision
  model would have no measured value for a Way that has been hardened.
- Only a hardened profile. The numbers would then describe my choice of fixes
  more than the mechanisms. Some fixes, such as validating the configuration in
  CI before the merge, stop the invalid commit for every Way, and S2 and S5
  would no longer measure anything.
- Hardened runs in all five scenarios, or in S2, S3 and S5 for every hardened
  Way. A fix acts only in the scenario where its failure happens. Elsewhere the
  hardened Way behaves like the default one, and the runs would cost about 17
  hours to measure the same thing twice.
- Two Config Server replicas for Way C. S3 scales every replica to 0, so no
  scenario can show what a second replica does.
- A hardened Way D. The documented setting, a reconciliation period of 30 s,
  needs a second Argo CD configuration, and Git webhooks, the usual fix, cannot
  reach a kind cluster. Way D's slow catch-up after the outage is its result.
- Repeating every trigger sent during the outage, for Way D too. Way D's trigger
  does not fail when Argo CD is down, so in practice nobody would repeat it.
- Patching the one tool Deployment of a Way before each run instead of separate
  hardened Deployments. Every run would start with an extra rollout of the
  tool, and a campaign that stops halfway would leave the tool in a profile
  nobody can see.

**Chosen.** Two profiles per Way. The default profile stays as it is and gives
the main result. The hardened profile is the same Way with the fixes for the
failures seen in the smoke runs. A fix belongs in it only if the tool itself
documents it, if it is configuration or an official component and no code of
my own, and if it is listed in `declared` with its cost in components,
operator actions and RBAC. Each hardened Way runs only in the scenarios where
its fix acts, plus a short S1 control campaign that measures what the fix costs
in CPU, memory and components:

| Hardened Way | Fix | Source | Runs in |
|---|---|---|---|
| `way-a-hardened` | Reloader with `--reload-on-create=true` and `--sync-after-restart=true` | Reloader v1.4.22 chart README and source | S3, S1 control |
| `way-b-hardened` | Watcher env `SPRING_CLOUD_KUBERNETES_DISCOVERY_INCLUDENOTREADYADDRESSES=true` | Spring Cloud Kubernetes 3.1.x discovery property, its use by the Watcher shown in the source | S2, S5, S1 control |
| `way-c-hardened` | Client `spring.cloud.config.fail-fast=true`, `retry.enabled=true`, `retry.max-attempts=100` | Spring Cloud Config client 5.1.0, the version probe-service resolves; no extra library | S3, S1 control |

A hardened tool is its own Deployment with its own name and pod label, so the
per-run isolation of protocol version 3 keeps exactly one variant up. A hardened
descriptor names its default with `variantOf`. Where a hardened Way has no row
for a scenario, the decision model uses the default row, because the fix does
not act there. Fixes that act before delivery, such as CI validation, are
discussed in the text and not measured. The measurement fixes for S3 are
separate and apply to both profiles; they are part of protocol version 4.

**Cost.** About 11 hours more campaign time on top of about 31 hours. Each
hardened Way needs its own descriptor and a smoke campaign. The hardened
Reloader restarts probe-service once when it starts, even without a missed
change, because it adds its own environment variable to the pod template. The
benefit of a second Config Server replica, surviving the loss of one, is not
tested by any scenario. The design was reviewed on 29 November for the code
structure and for Kubernetes before it was built. My professor has not agreed
to the change of method yet. I build the hardened profile first and ask him in
the meeting, so it may still be dropped.

**Update 2026-11-29.** Built test first and checked on the cluster without a
campaign, see [journal entry 17](../document/journal/17-hardened-variants-built.md).
Each fix did what its source says: the hardened Reloader applied a change made
while no Reloader ran 1 s after it started, the hardened Watcher brought three
pods that the gate had made not ready to v3 with no restart, and the hardened
client waited 61 s for Config Server with no restart and was ready 30 s after it
returned. The S1 control campaign files are `campaigns/s1-hardened-control.json`
and its smoke file. The two hardened tools have `replicas: 0` in their
manifests and must be applied before every campaign of protocol version 4.

---

## 2026-11-29: Protocol version 4 observes S3 for 420 s after infraUp and repeats a trigger that failed in the outage

**Problem.** Two results of the S3 smoke campaigns come from the instrument,
not from the Ways. The run ends 150 s after `infraUp`. Argo CD's controller
log of the rerun on 29 November shows a refresh 1 s after `infraUp`, a
comparison that fails because the repo-server is not ready yet, the line
"Skipping auto-sync: application status is Unknown", and the next try only
after its resync period of 2 minutes plus up to 1 minute of jitter. So Way D
was flagged `LOST_UPDATE` although it would have caught up. Way C's
`busrefresh` fails while Config Server is down, nobody repeats it, and two
pods stay on v1. A team would see the failed pipeline step and run it again.
The runner also does not check the database before the load (journal 12,
open point 2).

**Rejected.**
- 240 s or 300 s after `infraUp`. The worst case for Argo CD, with the start of
  its three parts, a resync after 180 s, rendering and a rollout of three pods,
  is about 300 s and leaves no margin.
- An override keyed by the scenario name in the protocol file. A wrong name
  would silently give 150 s.
- A longer observation for Way D only, already rejected on 28 November: it
  would change what U4 means for one Way.
- Repeated triggers as a new scenario step. The step executor stops the
  campaign on the first failed step and takes the run end from the last
  record, so every repeat would move the end of the run.
- Repeating every trigger sent during the outage. Way D's trigger succeeds
  while Argo CD is down, so in practice nobody would repeat it.
- Repeating as soon as the tools report ready. Config Server can answer
  before the probe pods have their queues in RabbitMQ again, and the refresh
  then reaches no pod without any error.

**Chosen.** Protocol version 4 is version 3 plus these optional fields, which
keep the behaviour of versions 1 to 3 when missing:

1. `observationSecondsAfterInfraUp`: 420. A run with an `infraUp` step ends 420 s
   after that step; every other run ends `observationSeconds`, 150 s, after its
   last step. Phase H stays 150 s.
2. `repeatFailedTriggers` with `intervalSeconds` 5 and `deadlineSeconds` 60.
   After `infraUp`, the runner waits for the rollout
   of the Way's tools and for the optional `readyCheck` command of its
   descriptor, then repeats every trigger that failed during the outage until
   it succeeds or the deadline in wall time has passed. The attempts are kept as
   a list on the record of the commit. The run end does not move, and the wait
   is not part of the `infraUp` record, so U4 keeps its meaning. A trigger that
   failed during the outage and has no successful repeat makes the run INVALID;
   `TRIGGER_FAILED` stays a flag.
3. Before the load, the invariant check requires the condition `Ready` on the
   pod `postgres-0`. This check of the instrument runs under every protocol
   version, because it changes no measurement.

Way C's descriptor gets a `readyCheck` that passes when RabbitMQ lists a
consumer for every probe pod. The core runs it as a command and knows nothing
about RabbitMQ. Version 4 also lists the three hardened descriptors of the
entry before this one. Its constants are checked on the work laptop and
corrected inside version 4 before it is frozen.

**Cost.** An S3 run grows from 360 s to 630 s, about 2.5 hours more for the full
campaigns. Smoke results of versions 1 to 3 are not comparable for S3. The
evaluator and the step executor get new rules with their own tests.

**Update 2026-11-29.** Built test first, see
[journal entry 16](../document/journal/16-protocol-version-4-built.md). The
runner has 606 tests. Re-evaluating the smoke folders of 28 and 29 November with
the new jar gives byte-identical `runs.csv` and `summary.csv`, so versions 1 to
3 behave as before. The three hardened descriptors are not in version 4 yet.

**Update 2026-12-06.** The S3 smoke campaign of 5 December measured Way D's
catch-up at 400.5 s after `infraUp`, above the worst case of about 300 s assumed
above and 20 s before the end of the run. A Way D run that catches up a little
later would be flagged `LOST_UPDATE` although nothing was lost. Following the
rule of the [entry of 2026-12-06](#2026-12-06-every-way-runs-the-way-a-real-team-would-run-it-under-one-rule-for-all),
the run watches Argo CD's real resync for longer instead of tuning it:
`observationSecondsAfterInfraUp` is 600 for every Way, a correction inside
version 4 before it is frozen. An S3 run grows from 630 s to 810 s, about 3
minutes more per run and about 3 hours more for the full S3 campaign. The value
is fixed from now on: a run that catches up after 600 s is reported censored and
discussed in the text, and the window is not raised again after seeing campaign
data.

---

## 2026-11-29: O1 and O2 count a pod for a tool only when at most two name parts follow the tool name

**Problem.** O1 and O2 sum the CPU and memory of the pods of an approach's tools.
The resource samples carry only namespace and pod name, so a pod belongs to a
tool when its name starts with the tool name and a dash. With the hardened
variants, `config-watcher-hardened-7c9d8f6b5-qwert` starts with `config-watcher-`,
so the default Watcher would be charged for the hardened one if both had pods
at the same time.

**Rejected.**
- Matching by the labels of the Deployment selector. The kubelet samples have no
  labels, and reading every pod's labels in every sample adds API calls inside
  the measured window.
- Relying on the isolation of protocol version 3 alone, which holds every other
  tool at 0. It is true today, but the metric would still be wrong for any
  campaign or folder in which two such tools ran together.

**Chosen.** After `<tool>-` at most two dash-separated parts may follow: the
replica set hash and the pod suffix of a Deployment (`config-watcher-5b57946567-dwdxs`),
or the ordinal of a StatefulSet (`rabbitmq-0`). `config-watcher-hardened-…` has
three and is not counted for `config-watcher`.

**Cost.** A tool whose own pods had a name with more parts would no longer be
counted; no tool of the four Ways has one. Re-evaluating the five smoke
campaigns of 28 and 29 November gives byte-identical `runs.csv` and
`summary.csv`.

---

## 2026-12-06: Every Way runs the way a real team would run it, under one rule for all

**Problem.** The thesis has to be fair to the four Ways and still describe how
they behave in practice. The two aims were met entry by entry: the trigger
repeat of 29 November, the hardened profile, the refusal of a longer window for
Way D only. No entry states the rule behind them, so a new change could not be
checked against it, and the smoke run of 5 December brought three new
proposals at once.

**Rejected.**
- Tuning every tool for speed, for example a shorter Argo CD resync or a lower
  kubelet `syncFrequency`. It would measure settings that teams rarely use and
  that managed clusters often do not expose.
- Correcting a number for one Way after the fact. The proposal to report Way B's
  P1 minus its `refreshDelay` is the case that came up: the 90 s are a real cost,
  because without them a replica reads files the kubelet has not rewritten yet
  (up to 77.6 s measured, entry of 2026-10-17), and Ways A and D also have built
  in waits that nobody would subtract.
- Changing a metric after seeing which Way it favours.

**Chosen.** Every change to the setup is checked against three tests, and every
metric against one more:

1. Real settings: a Way runs with its tool's documented defaults (default
   profile) or with the documented fix for a failure seen in the smoke runs
   (hardened profile).
2. Real actions: the runner does only what an operator would do and could see,
   for example repeat a pipeline step that failed visibly.
3. One rule for all: the behaviour of the Ways may differ, the rule that
   produces it may not.
4. A metric is never changed after its data has been seen. A new metric is only
   added, announced before the full campaigns, and the existing one stays
   primary.

The thesis explains where the time goes for every Way with P1 and P2, and
presents Way B's delay as a cost tied to the kubelet measurement.

**Cost.** Some Ways look slow because their defaults are careful. The text has
to say which part of a number is a setting and which is the mechanism, without
correcting the number.

---

## 2026-12-06: F4 counts slow requests against one threshold per campaign

**Problem.** F1 compares each run with the p99 of its own baseline. In the S1
smoke campaign of 5 December the first Way D run had a quiet baseline, p99
10.9 ms against 13 to 15 ms in the other seven runs, and F1 counted 1150 slow
requests; the second Way D run had 46. One quiet minute decides the value.

**Rejected.**
- Replacing F1. It is a primary metric of the plan, and changing it after seeing
  this data breaks rule 4 of the entry before.
- A threshold per Way, pooled over that Way's runs. A Way with a slower baseline
  would get a more lenient bar.
- A fixed number such as 100 ms, closer to a real latency target, but the value
  would need a justification the data does not give.
- Pooling the baselines of the S1 campaign and the S1 hardened control. That
  needs an evaluation across folders, which the runner does not have.

**Chosen.** A secondary metric F4, excess slow requests at a shared threshold.
The threshold is the median `F2_p99_B` of the valid runs of the campaign, one
number for every Way, as a service has one latency target. F4 is the number of
successful requests in `H` slower than it, minus 1 % of the successful requests
in `H`, the rule of F1. Invalid runs get a value but do not shape the threshold.
F4 is computed when a campaign folder is evaluated, because one run cannot know
the threshold; in the line printed after each run it is empty. It compares Ways
inside one campaign only. A comparison across campaigns, such as hardened
against default, uses F1, whose threshold comes from the run itself. F1 stays
primary and unchanged. S1 reports F4; no other scenario reports F1.

**Cost.** `runs.csv` of an S1 campaign has one more column, between `F3` and `O1`,
and `summary.csv` one more `metric` row per approach. Re-evaluating the smoke
campaigns of 5 December changed no existing cell; the first Way D run has F4 73.
The value of a run depends on the other runs of its folder, so it changes if a
run is added. Built test first, 631 tests pass.

---

## 2026-12-06: One script runs all campaigns, retries a stopped campaign once and never adds blocks

**Problem.** The full campaigns take about two days. The six smoke campaigns of
5 December ran overnight from a loop written for that night, outside the
repository. The rules it followed, what it retried and what it copied, were
nowhere in Git.

**Rejected.**
- Starting each campaign by hand. A campaign that ends at night would leave the
  machine idle until morning.
- Retrying a campaign that ends with exit code 2. It means the blocks are used up
  with too few valid runs; running it again would add blocks after seeing the
  result.
- A push message to a phone. It needs an outside service that would receive the
  run status.

**Chosen.** `tools/run-campaigns.sh` runs the six full campaigns in the order S1,
S2, S3, S4, S5, S1 hardened control, or the six smoke campaigns with `--smoke`, or
the campaigns named on the command line. Exit code 0, 2 or any other: log, macOS
notification, next campaign. Exit code 1, the campaign stopped early: one more
attempt, then the next campaign. The folder of every attempt is kept, as the
results rules ask. After each attempt the small files go to
`results/aggregated/`. The log is `results/raw/run-campaigns-<time>.log`.

**Cost.** A stopped campaign that is retried leaves two folders, and the thesis
reports both. A runner failure on the first campaign is not retried and the
script goes on, so a wrong jar fails every campaign quickly; the start of the log
shows it. Tested with a stand-in for `java` on all four exit code paths.

---

## 2026-12-06: Every setting of a Way names the rule that produced it

**Problem.** The plan of 15 November tunes each Way to "the fastest setting that
gave no stale replica and no failed request in pilot runs". The entry of 6
December says a Way runs with its tool's documented defaults or with a
documented fix. A method review on 6 December found that both rules are in use
and nothing says which one produced which value. Way B's 90 s `refreshDelay` is
the clearest case: the Configuration Watcher documentation shows 10000 ms as an
example and gives no default, so 90 s cannot be a default.

**Rejected.**
- Dropping the tuning rule. Some tools leave a value to the user, and a value
  has to come from somewhere.
- Replacing 90 s with the 10 s of the documentation example. The kubelet delay
  measured on 6 November reached 77.6 s, so 10 s would leave replicas on the old
  version, which no team would accept.

**Chosen.** Each setting that differs between Ways comes from one of five
sources, and the table below is the complete list. A new setting is only added
with a row here.

| Setting | Way | Value | Source |
|---|---|---|---|
| `maxSurge`, `maxUnavailable` | A, D | 1, 0 | Kubernetes default for 3 replicas: 25 % rounds up to 1 and down to 0. Written out for clarity |
| Rollout strategy | B, C | not set | Kubernetes default; a change restarts no pod |
| `preStop` sleep | A, B, C, D | 5 s | Common practice against kube-proxy routing to a stopping pod, tuned in the pilot (entry of 2026-11-06). Same for all since 2026-12-06 |
| Reloader flags | A | none | Tool default |
| Reloader `--reload-on-create`, `--sync-after-restart` | A hardened | true | Documented fix |
| `refreshDelay` | B, B hardened | 90 s | Tuning rule, because the tool leaves the value to the user: slowest measured kubelet delay plus a margin (entry of 2026-10-17) |
| Watcher `INCLUDENOTREADYADDRESSES` | B hardened | true | Documented fix |
| Bus, Config Server and client settings | C | none | Tool defaults |
| `fail-fast`, `retry.enabled` | C hardened | true | Documented fix |
| `retry.max-attempts` | C hardened | 100 | Documented property; the value is my choice, large enough to outlast the 120 s outage of S3 (the default is 6) |
| Argo CD auto sync, no self-heal, no prune | D | | Common GitOps setup, self-heal off for the runner (entries of 2026-11-21) |
| Argo CD resync period | D | 120 s plus jitter | Tool default |

**Cost.** Two values, 90 s and the 100 retries, are my choices and the thesis
has to say so next to every result they shape. The table must be kept up to
date by hand.

---

## 2026-12-06: Ways B and C get the same 5 s preStop as Ways A and D

**Problem.** The `preStop` sleep of 5 s was added to Way A on 6 November because
kube-proxy still sent new connections to a pod that was shutting down: 41 and 33
failed requests in two runs without it. Way D got it from the same template.
Ways B and C never got it, because a change restarts none of their pods. But S3
deletes a pod with `deletePod` and S5 with `deleteReadyPod`, in every Way. In
those scenarios Ways B and C could show failed requests that Ways A and D avoid
only because of the sleep, which breaks test 3 of the rule of 6 December (one
rule for all). The method review of 6 December found this.

**Rejected.**
- Leaving it as is and stating it. U5 and E3 would then partly measure a pod
  setting, not the delivery path.
- Removing the sleep from Ways A and D. The failures of 6 November would come
  back in every rolling restart, and no production team runs that way.
- Moving `preStop` into the fixed fields of the protocol. That is the clean
  place, but it needs a new protocol version and changes to `InvariantCheck`
  for a value that is now the same in all four manifests anyway.

**Chosen.** The same `lifecycle.preStop.sleep.seconds: 5` in
`deploy/way-b-volume`, `deploy/way-c-configserver` and `deploy/way-c-hardened`.
The smoke campaigns of 5 December ran Ways B and C without it, so their S3 and
S5 numbers for B and C are not comparable with the full campaigns.

**Cost.** A deleted pod of Way B or C now takes 5 s longer to go away. The S3
and S5 smoke campaigns would need to run again to show the effect; the full
campaigns run with the new manifests anyway.

---

## 2026-12-06: S2 to S5 keep 10 valid runs, fixed before the campaigns

**Problem.** The plan says: "If they vary between runs, raise the number to 20."
That decides the number of runs after seeing the results, without saying what
"vary" means. It is optional stopping, and it also contradicts the entry of 6
December that `tools/run-campaigns.sh` never adds blocks after a result.

**Rejected.**
- Defining "vary" exactly and keeping the rule. It still lets the data decide
  how much data there is.
- 20 runs for every scenario now. About 15 hours more machine time, for
  scenarios whose main results are counts and flags.

**Chosen.** S1 has 20 valid runs, S2 to S5 have 10, the S1 hardened control has
5 per approach. These numbers are in the campaign files and do not change after
a campaign has started. If the counts and flags of S2 to S5 differ between runs,
the thesis reports that spread with 10 runs and says the result is less certain.

**Cost.** If S2 to S5 turn out to spread more than expected, their intervals are
wide and the thesis says so instead of adding runs.

---

## 2026-12-06: The analysis estimates differences and counts one only when it is large

**Problem.** S1 has seven primary columns (P1, C1, C1_max, A1, F1, O1, O2) and
four Ways, so six pairs and 42 intervals with a Cliff's delta each. Nothing says
when a difference counts. At 95 % each, about two intervals will exclude zero by
chance alone, and the decision model has no defined input.

**Rejected.**
- Hypothesis tests with p-values and a Holm correction. The plan never had
  tests, the runs are few, and a p-value says nothing about how large a
  difference is, which is what a team choosing a Way needs.
- Leaving the reading to the text. The rule would then be chosen after the
  results are known.

**Chosen.**
- The analysis is descriptive: medians, intervals, effect sizes. No p-values.
- A difference between two Ways on a primary metric counts when its bootstrap
  interval excludes 0 and |Cliff's delta| is at least 0.474, the threshold for a
  large effect in the scale of Romano et al. (2006). Otherwise the text says
  "no clear difference".
- In S2 to S5 the main results are counts and flags (E1, `NOT_RECOVERED`,
  `LOST_UPDATE`). They are reported as "x of 10 runs" without a statistic.
- The decision model takes as input only the differences that count by this
  rule, plus the declared facts O5.

**Cost.** A real but medium difference is reported as "no clear difference".
The threshold of 0.474 is a convention, not a property of the data. My professor
has not agreed to it yet; if he wants another threshold, it must be changed
before the full campaigns.

---

## 2026-12-06: The hardened control campaign also runs the three default Ways

**Problem.** `campaigns/s1-hardened-control.json` ran only the three hardened
variants, 5 runs each. Their CPU, memory and F1 were to be compared with the
default Ways from the separate S1 campaign of another night. The plan, under
"Adding a new approach", step 5, asks that a campaign with a new approach also
runs an approach measured before, so a drift of the machine can be seen.

**Rejected.**
- Keeping it and comparing only the declared facts O5. The control campaign
  exists to measure the cost of a fix, so that would drop its purpose.
- Pooling across campaign folders. The runner has no evaluation across folders.

**Chosen.** The control campaign and its smoke campaign run `way-a`, `way-b`,
`way-c`, `way-a-hardened`, `way-b-hardened` and `way-c-hardened` in randomized
blocks. Hardened and default are compared inside the same campaign, on the same
night. Protocol version 3 already runs only the tools of the Way under test, so
the two Reloaders or two Watchers never act together.

**Cost.** The control campaign doubles from 15 to 30 valid runs, about 3.5 hours
instead of 1.7.

---

## 2026-12-06: F5 measures the noise of F1 inside the baseline

**Problem.** F1 counts slow requests in `H` above the p99 of the run's baseline
and subtracts 1 % as expected noise. No measurement says how large F1 is when
nothing changes, so nobody can tell whether an F1 of 50 is an effect or noise.
The F4 entry of 6 December showed how much one quiet baseline can move F1.

**Rejected.**
- A null scenario with no commit. It costs a campaign and would need a new
  scenario file.
- Changing F1. Rule 4 of 6 December forbids changing a metric after its data
  has been seen.

**Chosen.** A secondary metric F5, baseline noise, reported in S1 next to F1.
The baseline `B` (60 s) is split in two halves. The threshold is the p99 of the
first half; F5 counts the successful requests of the second half slower than it,
minus 1 % of them, the rule of F1. Nothing changes during the baseline, so F5 is
the value F1 takes without a change. The spread of F5 over a campaign is the
noise floor against which F1 is read. Built test first.

**Cost.** Each half has about 1500 requests instead of about 3000, so F5 is
noisier than F1 would be at the same length. `runs.csv` of S1 gets one column
after F4. Re-evaluating the smoke campaigns of 5 December changed no existing
cell. F5 in the S1 smoke campaign ranged from -15 to 22 over 8 runs, so the F1
of 1150 of the first Way D run is far above noise and the F1 values of 22 to 91
of the other runs are close to it.

---

## 2026-12-06: summary.csv adds an exact interval of the median

**Problem.** The plan computes a 95 % bootstrap interval of the median for every
metric. With 10 runs, as in S2 to S5, a bootstrap of the median can take only a
few distinct values and its real coverage is often below 95 %. Censored values
enter a resample as larger than every number, which is not explained anywhere.

**Rejected.**
- Replacing the bootstrap. It is the method of the plan, the difference
  intervals between Ways need it, and rule 4 of 6 December forbids changing it
  after the smoke data.
- More resamples. They make the bootstrap smoother, not more correct at n = 10.

**Chosen.** Three new columns in `summary.csv` for every `metric` and
`sensitivity` row: `exact_low`, `exact_high` and `exact_level`. The interval is
from the k-th smallest to the k-th largest value, with k the largest number for
which the binomial tail keeps the level at 95 % or more. It needs no assumption
about the distribution. For 10 runs it is the 2nd to the 9th value at 97.9 %,
for 20 runs the 6th to the 15th at 95.9 %, and below 6 runs there is none. A
censored value only makes the upper end censored if it is that order statistic.
The thesis reports the exact interval for n = 10 and both for n = 20.

**Cost.** Three more columns in every `summary.csv`. Re-evaluating the smoke
campaigns changed no existing cell; with 1 or 2 runs the new columns are empty.

---

## 2026-12-06: The kubelet delay on the work laptop decides refreshDelay by a rule fixed now

**Problem.** Way B's 90 s `refreshDelay`, the settle time of 100 s and Way A's
`preStop` were measured on the MacBook. The full campaigns run on the work
laptop. If the kubelet there is slower than 77.6 s, the slowest value measured
on the MacBook, Way B leaves replicas on the old version. Changing the value
after seeing that in campaign data would break rule 4 of 6 December.

**Rejected.**
- Keeping 90 s whatever the laptop does. Way B would then partly measure a
  wrong setting.
- Deciding after the measurement. The value would then be chosen with the
  results in view.

**Chosen.** Before L2 I run `tools/kubelet-delay.sh` on the work laptop with the
same 10 changes on 3 pods as on 6 November. If the slowest value is 80 s or less,
`refreshDelay` stays 90 s. If it is higher, `refreshDelay` becomes the slowest
value plus 10 s, rounded up to the next 10 s, the settle time becomes
`refreshDelay` plus 10 s, and both changes go into a new protocol version before
any full campaign. The measurement is saved next to `results/kubelet-delay.txt`.

**Cost.** One hour on the work laptop. A higher value makes Way B slower and
every run longer.

---

## 2026-12-06: The Google run checks the order of the Ways in S1

**Problem.** The plan calls one run on Google Kubernetes Engine after the kind
campaigns a replication, but does not say what it measures or what result would
confirm or contradict kind. One run cannot replicate a distribution.

**Rejected.**
- All five scenarios on Google. Too much cost and time for a check.
- Calling it a replication without a criterion. A reader could not tell whether
  it agreed.

**Chosen.** On Google the S1 campaign runs with the same protocol and 5 valid
runs per Way. It counts as agreement if the order of the four Ways by median P1
and by median C1 is the same as on kind. Absolute numbers are expected to differ
and are reported, not compared. The text calls it a check of external validity,
not a replication.

**Cost.** Five runs give wide intervals, so two Ways close together on kind may
swap places by chance. The text has to say that only clear differences on kind
are expected to keep their order.

---

## 2026-12-06: The Loki export also sends the metrics of every run from runs.csv

**Problem.** The Grafana dashboards should show P1, C1, A1, F1 and the other
metrics of a run, and compare the Ways on them. Loki had the requests, the steps
and a run line with the time range, but no metric value. The values existed only
in `runs.csv` and `summary.csv` on my Mac.

**Rejected.**
- Recomputing the metrics in LogQL from the request lines. The numbers could
  differ from the runner's definitions, and the thesis tables would then disagree
  with the dashboards.
- A Grafana plugin that reads the CSV files. The files are on the Mac, not in
  the cluster, and it adds a plugin to learn and keep.
- Running `--evaluate` during the export. It rewrites `runs.csv` and
  `summary.csv` with today's code, so the export would change the results of an
  old campaign.

**Chosen.** `--loki` reads `runs.csv` as it is and sends one line per run in a
fourth stream, `kind="metrics"`, with the same other labels. The line has every
non empty cell of the row, numbers as numbers. A censored value such as
`>149945.3` becomes the number with `<column>_censored: true`, and the word
`censored` becomes `null` with the same mark. The exporter asks Loki for the
metrics stream of a run on its own, so a run loaded before can get its metrics
later. A campaign without `runs.csv` is loaded without metrics and says so.

**Cost.** Loki holds a copy of `runs.csv`. If a campaign is evaluated again, the
copy in Loki is old, and the exporter does not notice because it only checks
that a metrics line exists. Before a campaign is evaluated again, its streams in
Loki have to be deleted first. The tables and figures of the thesis still come
from `runs.csv` and `summary.csv`, not from Loki.

---

## 2026-12-06: Every Grafana dashboard is its own JSON file

**Problem.** The two dashboards were written inline as JSON inside
`deploy/monitoring/grafana-dashboards.yaml`. Five dashboards of several hundred
lines each would make that file hard to read and to diff. Grafana has no volume,
so a dashboard saved only in the UI is lost when the pod restarts, and I build
the dashboards in the UI to learn.

**Rejected.**
- Keeping the JSON inline in the YAML. Every export from the UI would have to be
  indented by hand into a YAML block.
- A volume for Grafana. Dashboards saved in the UI would survive, but they would
  not be in Git, and a new cluster would start without them.
- The Grafana operator or a sidecar that collects ConfigMaps. One more component
  to learn for five files.

**Chosen.** One file per dashboard in `deploy/monitoring/dashboards/<uid>.json`,
exactly as Grafana exports it. `kubectl create configmap grafana-dashboards
--from-file=deploy/monitoring/dashboards/` builds the ConfigMap from the folder.
`grafana-dashboards.yaml` keeps only the provider, with `allowUiUpdates: false`,
so the file stays the one source.

**Cost.** `kubectl apply -f deploy/monitoring/` no longer creates the dashboards;
the install needs the second command, written in the
[monitoring runbook](../document/runbook-monitoring.md#1-install). A change in
the UI must be exported and written to the file before it counts, see the
[dashboards runbook](../document/runbook-grafana-dashboards.md#keep-a-change).

---

## 2026-12-06: Prometheus runs only while exploring, from plain files, with no custom metric

**Problem.** Two dashboards should show what Loki cannot: the JVM, the HTTP
latency per pod and the database pool inside probe-service, and the CPU and
memory of every pod. These numbers are only available as metrics. Collecting
them adds load to the measured pods, and the measured setup of 5 December has no
Prometheus.

**Rejected.**
- kube-prometheus-stack with Helm. It brings the operator, Alertmanager, node
  exporter and kube-state-metrics, far more than two dashboards need, and a Helm
  release to learn and keep.
- Running Prometheus in the campaigns as well. It would scrape the measured pods
  every 5 s and change F1 and O1 compared with the smoke runs.
- A custom application metric such as the served configuration version. Loki
  already has it from the runner, and it would change the image, which is part
  of the fingerprint of every run.

**Chosen.** One Deployment with a ConfigMap, a ServiceAccount and read rights on
nodes and pods, in `deploy/monitoring/prometheus/`. It scrapes the existing
`/actuator/prometheus` of probe-service every 5 s and the cAdvisor of each
kubelet every 10 s, keeping eight cAdvisor metrics. No volume, three days of
retention. `kubectl apply -f deploy/monitoring/` does not read subfolders, so
the normal install does not start it, and the checks before a campaign require that it is absent.

**Cost.** The two Prometheus dashboards show nothing about the measured
campaigns; they only show runs I start by hand while Prometheus runs. Their
numbers are not comparable with O1 to O3, which the runner takes from
`kubectl top`. Grafana keeps a Prometheus data source that answers with errors
while Prometheus is off.

---

## 2026-12-11: GitHub Actions runs the tests on every push, one project per job

**Problem.** The tests only run when I remember to run them on my laptop, which
has Java 27 while the images run Java 21. A change can break a test or use a
newer Java feature without anyone noticing until a campaign fails.

**Rejected.**
- A root `pom.xml` that builds all projects in one go. The three projects have
  separate parents and versions, and changing that touches the build of every
  image, which is part of the fingerprint of every run.
- Building and pushing images to a registry. Images reach the cluster with
  `kind load`, so a registry adds secrets and a token with write rights for
  nothing the experiments use.
- Action references by tag such as `@v7`. A tag can be moved to other code by
  whoever controls the action's repository.

**Chosen.** `.github/workflows/tests.yml`, built in parts. Part 1 is one job
for `tools/experiment-runner`: Temurin 21 to match the `eclipse-temurin:21-jre`
images, the Maven cache, and `mvn -B verify`. The token is read only
(`permissions: contents: read`), each action is pinned to a commit SHA with the
version as a trailing comment, and the job stops after 15 minutes. The version
comments break the no-comments rule on purpose: without them a SHA cannot be
read, and Dependabot uses them to propose updates. Part 2 adds a second job
for `services/probe-service`. Its tests start `postgres:17.2` through
Testcontainers, using the Docker that every `ubuntu-latest` runner already has,
so CI needs no database service of its own. The two jobs are written out one
after the other rather than as a matrix, because their steps differ (Docker,
timeout) and two plain jobs are easier to read than a matrix with exceptions.
`config-server` gets no job yet, because it has no tests. Part 3 uploads two
artifacts per job with `actions/upload-artifact`: the Surefire reports, also
when the tests fail (`if: !cancelled()`), because a failed run is exactly when
I need them; and the jar, only when the build passed, so that part 4 can build
the Docker image from the jar that was tested. Both are kept for 7 days
instead of the default 90, since a newer run replaces them within days.
Part 4 adds two jobs that build the Docker images without pushing them.
`probe-service-image` waits for the probe-service job (`needs:`) and builds
from the jar that job uploaded, so the image holds exactly the tested code.
`config-server-image` builds its own jar, because config-server has no test job
to take one from. Both use plain `docker build`, the same command as in
`document/README.md`, instead of `docker/build-push-action` with a Buildx layer
cache: the Dockerfiles have two layers, the base image and the jar, and the jar
changes on every commit, so a layer cache would only save the base image pull
while adding two more third-party actions to pin and trust. Images are tagged
with the commit SHA, which only exists on the runner and is thrown away with it.
Part 5 adds `way-a-smoke`: it follows the quick start in `document/README.md`
on the runner (kind cluster from `deploy/kind/kind-cluster.yaml`, PostgreSQL,
Way A) and checks that `/probe` answers with `configVersion` v1. kind and
kubectl come preinstalled on `ubuntu-latest`, so no setup action is needed. The
image tag is read from `deploy/way-a-envvar/deployment.yaml` rather than
written into the workflow, so a version change only has to be made in the
manifest. Only Way A is deployed: it needs nothing beyond PostgreSQL, while B,
C and D bring Reloader, RabbitMQ, the config server or Argo CD and would make
the job slow and fragile. The smoke test proves that the manifests and the
image start together; it measures nothing, and runner timings are not
comparable with the campaigns. It runs only when I start the workflow by hand
(`if: github.event_name == 'workflow_dispatch'`), once before a campaign,
rather than on every push: a kind cluster on a shared runner can time out for
reasons that have nothing to do with the code, and a red cross on a push should
always mean the code or the image is broken.

**Cost.** Each push uses runner minutes. The cache only helps after the first
run on a given set of `pom.xml` files. The probe-service job pulls the
Postgres image on every run, which adds some seconds. Because the kind smoke
test is manual, a push that breaks the manifests stays green until I press the
button. When it runs, it adds about three minutes and builds the probe-service
image a second time, because a job cannot hand a loaded image to another job without a large
artifact. Pinned SHAs do not update by themselves,
so they go stale until Dependabot or I update them. CI proves the code builds
and passes its tests, not that a Way behaves correctly in the cluster.

---

<!-- Template for new entries:

## YYYY-MM-DD — <decision in one line>

**Problem.**

**Rejected.**

**Chosen.**

**Cost.**

-->
