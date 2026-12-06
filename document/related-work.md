# Related work: how configuration reaches replicas

A literature and documentation search on 2026-12-06 into how replicated Spring Boot
services on Kubernetes receive configuration changes, and what is known about
propagation time and consistency across replicas. It ran as a multi-agent search: 22
sources fetched, 25 claims checked by three independent verifiers each, 22 confirmed
and 3 refuted.

## Main result

No source gives a measured propagation time or a measured inconsistency window for
Spring Cloud Bus, Spring Cloud Kubernetes reload, the Configuration Watcher, kubelet
volume updates or Reloader. Every timing figure in their documentation is a setting
you choose (a 15 s polling period, a `refreshDelay` of 10000 ms in an example), not a
result. The documentation also does not describe failure modes such as lost refresh
events, partial refresh or broker outages.

The only measured propagation times come from Facebook (2014 to 2018). The best
evidence that the topic matters is Google's postmortem data: configuration pushes
triggered 31% of outages from 2010 to 2017.

The thesis measures the quantity that is missing: how long each approach takes and how
long replicas answer with different configuration versions.

## The three delivery approaches and the four Ways

| Approach | How it works | Way in this thesis |
|---|---|---|
| Push over a message bus | A refresh call is sent through RabbitMQ or Kafka to every pod; each pod reloads in place | Way C: Config Server, RabbitMQ, `busrefresh` |
| Kubernetes updates the file, Spring notices | The kubelet updates the mounted ConfigMap eventually; a watcher triggers a refresh | Way B: volume mount and the Configuration Watcher |
| Restart the pods | A change to the pod template starts a rolling update | Way A: environment variables and Reloader; Way D: Argo CD and Helm |

The Ways are described in [the architecture](architecture.md#the-four-configuration-paths).

### Push over a message bus (Way C)

`/actuator/busrefresh` (in Bus 2.x `/actuator/bus-refresh`) sends a
`RefreshRemoteApplicationEvent` to all instances. Each instance that processes it does
what a local `/actuator/refresh` does: it clears the RefreshScope cache, so scoped
beans are rebuilt on first use, and it rebinds `@ConfigurationProperties` beans.
([Bus reference](https://docs.spring.io/spring-cloud-bus/docs/current/reference/html/),
[Bus 2.1.x endpoints](https://cloud.spring.io/spring-cloud-bus/2.1.x/multi/multi__bus_endpoints.html))

The events travel over Spring Cloud Stream on RabbitMQ or Kafka. The docs give no
delivery, ordering or retry guarantee. Ack tracing (`spring.cloud.bus.trace.enabled`)
only shows receipt afterwards. A pod that is not connected to the broker misses the
event. If several instances share the same service ID, the event is not processed, so
replicas need unique IDs. This is the only documented case of a silent skip.

### Kubernetes updates the file (Way B)

The in-app reload of Spring Cloud Kubernetes has been deprecated since the 2020.0
release train but still ships. Event mode, the default, watches ConfigMaps through the
API. Polling mode re-reads every `spring.cloud.kubernetes.reload.period`, 15 s by
default. The strategies are `refresh` (default), `restart_context` and `shutdown`.
Secrets are not watched by default and need the `edit` role instead of `view`.
([Reload docs](https://docs.spring.io/spring-cloud-kubernetes/reference/property-source-config/propertysource-reload.html))

The Configuration Watcher waits a `refreshDelay` before it fires, because the kubelet
updates mounted ConfigMaps only eventually. The docs show 10000 ms as an example, give
no default, and leave the value to the user. In messaging mode it publishes a Bus
refresh event.
([Watcher docs](https://docs.spring.io/spring-cloud-kubernetes/reference/spring-cloud-kubernetes-configuration-watcher.html))

Kubernetes itself states that mounted files update eventually, that the application
only sees the change if it reads the file again, that environment variables never
change in a running Pod, and that `subPath` mounts are never updated.
([ConfigMap tutorial](https://kubernetes.io/docs/tutorials/configuration/updating-configuration-via-a-configmap))
This supports two existing choices: no `subPath` in Way B, and a `refreshDelay`
measured on the cluster (90 s, see [known limitations](architecture.md#known-limitations)).

### Restart the pods (Ways A and D)

Any change to `.spec.template` starts a rolling update, which is why config hash
annotations and Reloader work. During the rollout, pods with the old and the new
configuration serve together, bounded by `maxSurge` and `maxUnavailable`. Only the
`Recreate` strategy avoids the overlap, at the cost of downtime. Without a rollout,
pods created later (scale up, replacement) get the new environment values while the
existing ones keep the old values.
([Rolling update](https://kubernetes.io/docs/tasks/run-application/update-deployment-rolling/))

Reloader acts only on annotated workloads and always triggers a rolling upgrade, never
an in-place refresh. Its default strategy injects a dummy environment variable; the
annotations strategy is recommended for Argo CD and Flux because it avoids sync drift.
([Reloader](https://github.com/stakater/Reloader))

## Measured numbers from large systems

| System | Number | Conditions | Source |
|---|---|---|---|
| Facebook Configerator | About 14.5 s from commit to all servers: about 5 s git commit, 5 s tailer fetch, 4.5 s distribution | Week of 3 Nov 2014, hundreds of thousands of servers; rises with load, up to about 40 s; git is the bottleneck | Tang et al., SOSP 2015 ([PDF](https://web.eecs.utk.edu/~qcao1/cs560/papers/holistic.pdf)) |
| Facebook, ZooKeeper distribution | Tens of seconds | Large files (about 5 MB) updated often; one box with a 10 Gb/s NIC served about 2,000 clients | [Engineering blog, 2018](https://engineering.fb.com/2018/07/19/data-infrastructure/location-aware-distribution-configuring-servers-at-scale/), not peer reviewed |
| Facebook LAD | Under 5 s | A design target, not a measurement | Same blog post |
| Google | 31% of outages triggered by configuration pushes (binary pushes 37%) | Postmortems 2010 to 2017; counts triggers, not delivery faults; sampling not described | [SRE Workbook, appendix C](https://sre.google/workbook/postmortem-analysis) |

A practitioner study (Xiang et al. 2021, [arXiv](https://arxiv.org/pdf/2106.07321),
not peer reviewed) reports that inconsistent configurations, such as mismatched JVM and
Docker memory limits, cause failures that are hard to locate. It covers static
misconfiguration, not propagation.

## Variants left out of the thesis

| Variant | Why it is not a separate Way |
|---|---|
| Spring Cloud Kubernetes in-app reload (event or polling) | Deprecated since 2020.0; the official docs point to the Configuration Watcher, which is Way B |
| Spring Cloud Bus over Kafka | Same mechanism as Way C with a different broker |
| Config hash annotation in the pod template | Ends in the same rolling restart as Way A; Way D already covers a pipeline that changes the pod template |

## Claims refuted in the search

Do not cite these:

- That the kubelet volume delay is bounded by the sync period, with a 30 s example. The
  Kubernetes docs only say "eventually".
- That the Configuration Watcher in HTTP mode sends a POST to `/actuator/refresh` on
  each replica, one after the other. The HTTP mode behaviour is not confirmed by the
  docs.
- That a `RefreshEventListener` bean is always registered and is how a refresh event
  reaches the `ContextRefresher`.

## Open questions the experiments answer

- The end-to-end propagation time and replica skew of Bus, the Configuration Watcher
  and Reloader on a real cluster, and how much of it is kubelet volume delay.
- What happens when the broker or the API watch fails: whether missed events are
  repeated, and whether a replica can stay on old configuration without anyone
  noticing (scenario S3).

Not covered by the thesis: whether refresh scope re-creation during in-flight requests
can give one instance a mix of old and new values, and peer-reviewed measurements from
other large systems (Google, Netflix Archaius).
