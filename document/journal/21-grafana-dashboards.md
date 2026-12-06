# 21: Grafana dashboards, built step by step

*6 December 2026, before the open items of the [final plan](15-final-plan-and-design-review.md#the-plan)*

## Summary

I want a better view of the results, to understand them now and to take figures
for the thesis later. The plan is five dashboards, built one panel at a time in
the Grafana UI so that I learn each query. Step 0 loaded the smoke campaigns of
5 December into Loki. It also showed that the run summary in Loki carries no
metric values. The exporter now sends them too, so dashboard 2 and the stat
tiles of dashboard 1 can show the same numbers as `runs.csv`.
[Previous entry](20-method-review-fixes.md).

## The plan

| # | Dashboard | Data | Question it answers |
|---|---|---|---|
| 1 | Run detail | Loki | What happened in one run, second by second |
| 2 | Way comparison | Loki | How the Ways differ in P1, C1, A1, F1, O1 |
| 5 | Logs | Loki | Debugging, the current `cluster-logs` cleaned up |
| 3 | Service inside | Prometheus | JVM, HTTP latency per pod, database pool |
| 4 | Cluster resources | Prometheus | CPU and memory per pod and namespace |

The order is 1, 2, 5, then the open items of the final plan, then Prometheus with
3 and 4. Prometheus runs only while I explore and is off in the final campaigns,
so the measured setup stays the one of 5 December. Each dashboard will be its own
file in `deploy/monitoring/dashboards/`, exported after every step, because
Grafana has no volume and loses what is saved only in the UI.

## Step 0: the smoke results in Loki

```bash
bash tools/loki-load.sh results/raw/20261205-013732_s2-smoke
```

The same call ran for all six campaigns of 5 December. S1 and the hardened
control printed `Already in Loki`: they had been loaded before, so the
[failures log](../failures.md) was wrong to say that no campaign of that night was
in Loki. S2 to S5 were loaded now.

What Loki holds afterwards, counted with
`sum by (scenario) (count_over_time({job="runner", kind="run", campaign=~"20261205.*"}[1d]))`:

| Scenario | Runs | Request lines |
|---|---|---|
| s1-valid-change | 11 | 132009 |
| s2-invalid-config | 5 | 90005 |
| s3-infra-outage | 6 | 189006 |
| s4-rapid-changes | 4 | 50003 |
| s5-bad-config-restart | 5 | 90003 |

## Finding: the run line has no metrics

The `kind="run"` line holds the run id, campaign, scenario, Way, block, attempt,
number of requests and the time range. It holds no P1, C1, A1, F1 or O1. Those
values exist only in `runs.csv` and `summary.csv`. Dashboard 2 and the stat tiles
of dashboard 1 need them in Loki.

I chose to extend the exporter
([decision](../../docs/DECISIONS.md#2026-12-06-the-loki-export-also-sends-the-metrics-of-every-run-from-runscsv)).
`--loki` now reads `runs.csv` as it is and sends one line per run with the label
`kind="metrics"`. Seven tests were written first. Six failed against empty
stubs; the seventh, that nothing is sent when the metrics are already in Loki,
passed against the stub, which sends nothing at all, and only counts next to the
test that a missing line is sent. The full suite of 647 tests passes. All 31 runs of 5 December got their
metrics line. To check it, I compared P1 from Loki with `runs.csv` for the eight
S1 runs:

```
max by (run_id) (max_over_time({job="runner", kind="metrics", campaign="20261205-003811_s1-smoke"} | json | unwrap P1 [1d]))
```

All eight values were equal to the last digit, for example 38249.79083300001 ms
for Way D in block 1. A second load printed `metrics already in Loki` and sent
nothing.

This does not touch a measurement. The exporter runs after a campaign, reads the
files and writes only to Loki in the namespace `monitoring`, which is outside
what is measured.

## Grafana ran out of memory

When I opened Grafana to build dashboard 1, the page kept loading. The pod was
not ready and `/api/health` answered `"database": "failing"` after 5 s. The pod
used 511.6 MiB of its 512 MiB limit. Grafana 13 keeps 520 MB of plugins in
`/var/lib/grafana/plugins`, and at the limit the kernel kept dropping their
cached pages and reading them again: 6595 s of CPU in the kernel against 491 s
in Grafana itself, and 18.8 TB read by the kind node. The memory limit in
`deploy/monitoring/grafana.yaml` is now 1 GiB, and the new pod is healthy. The
monitoring namespace is not measured, so this changes no result.

## Dashboard 1: Run detail

The dashboard is in `deploy/monitoring/dashboards/run-detail.json` and opens at
`http://localhost:3000/d/run-detail`. I built the four dropdowns in the UI:
campaign, then scenario, Way and run, each one listing only the values that fit
the ones before it. The panels came after, in this order from top to bottom:

| Row | Panels |
|---|---|
| Run | Table of the runs of the scenario, a link on each run id; stat tiles of P1, C1, A1, F1, O1, O2, E1, E2, R1 and the others; verdict and flags |
| Versions | Version answered by each pod; answers per second by version |
| Health | Latency p50, p99 and maximum; failed requests per second |
| Details | Steps of the run; every metric of the run as a table |
| Pod logs (collapsed) | The logs of `thesis` and `platform` in the same minutes |

The dashboards moved out of `grafana-dashboards.yaml` into one JSON file each
([decision](../../docs/DECISIONS.md#2026-12-06-every-grafana-dashboard-is-its-own-json-file)).
How to add a dropdown or a panel and keep the change is in the
[dashboards runbook](../runbook-grafana-dashboards.md), with a recorded
walkthrough of one panel in [media/grafana-build-a-panel.gif](../media/grafana-build-a-panel.gif).

Three things went wrong on the way:

- The link on the run id used the campaign and scenario of the row. I had
  removed those columns from the table, so the link lost them. Hiding the
  columns instead of removing them fixed it.
- In a short run Grafana chose buckets under one second. A pod that answered no
  request in a bucket left a black stripe in the timeline, and the rate chart
  had spikes. A minimum interval of 1 s on every panel that counts requests
  removed both.
- R1 of a censored run showed as 2.5 min with no sign that it is only a lower
  bound. A stat tile cannot add the `>`, so the title of the tiles says that a
  censored value is a lower bound, and the table below shows `R1_censored: true`.

I checked the dashboard on three runs. S1 Way C showed P1 4.9 s and a clean
switch from v1 to v2 in the timeline. S2 Way B showed E1 3, E2 303, R1 censored
and failures at about 50 per second. The hardened control showed P1 40.2 s,
C1 26.9 s, A1 0, F1 7, O1 0.9 and O2 57.3 MiB, all equal to `runs.csv`.

One limit stays: after a click on a run the time range is that run's minutes,
so the dropdowns and the table only list runs inside them. The link
"All runs of the last 7 days" at the top goes back.

## Dashboards 2 to 5, built at once

I asked for the remaining four dashboards in one go instead of one panel at a
time. Claude wrote them as JSON with a small script that is not kept; the files
in `deploy/monitoring/dashboards/` are the source from now on, and a change goes
through the UI and Export, as in the [dashboards runbook](../runbook-grafana-dashboards.md#keep-a-change).
Prometheus came earlier than planned: the plan put it after the open items of the
final plan. It does not touch the campaigns, because it is off for them.

| Dashboard | What it shows | Checked on |
|---|---|---|
| Way comparison | Per Way the smallest run, the median and the largest run of each chosen metric, the censored runs, the verdicts, and every run as a table | S1 smoke: medians of P1 4.8 s for Way C, 36.0 s for A, 38.0 s for D and 90.6 s for B. S2 smoke: R1 censored once, for Way B |
| Logs | The old `cluster-logs`, cleaned: dropdowns for namespace and component, one log panel per component, a filter for warnings and errors, the scenario steps | The last hour, with Argo CD as the only component that logged |
| Service inside | HTTP, JVM and HikariCP of probe-service from `/actuator/prometheus` | The three idle pods: heap, threads and CPU filled, no HTTP load |
| Cluster resources | CPU, memory, throttling and network per node, namespace and pod, from cAdvisor | All namespaces; Grafana at 645 MiB of its 1 GiB limit is the largest pod |

Prometheus is in `deploy/monitoring/prometheus/`
([decision](../../docs/DECISIONS.md#2026-12-06-prometheus-runs-only-while-exploring-from-plain-files-with-no-custom-metric)).
probe-service already had `micrometer-registry-prometheus` and exposed
`/actuator/prometheus`, so no image changed. After the install all seven targets
were up: three pods and four kind nodes. The checks before a campaign in the
[runbook of experiment 1](../runbook-experiment-1.md#6-nothing-else-is-measuring)
now require that Prometheus is absent.

Four things needed a second try:

- The old Logs dashboard selected components by the label `app`. Argo CD has no
  such label, so Way D was missing. The new one uses `container`, which every
  pod has.
- `count_over_time` does not take `unwrap`, so the count of runs with a value
  failed. It now keeps the lines where the metric is not empty.
- The verdict table did not turn into one row per Way, because a Loki instant
  query names its value column `Value #A`, not `Value`.
- cAdvisor reports the network of every interface of a pod, most of them tunnels
  with 0 bytes. The network panels keep `eth0`.

Grafana had to restart to read the new data source, which ended the
port-forward in my terminal. The first page load after a restart took about
20 s.
