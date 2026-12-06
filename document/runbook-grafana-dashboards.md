# Runbook: build and change Grafana dashboards

Use this runbook to read the five dashboards, to add a dropdown or a panel, and
to keep the change in the repository. It assumes Grafana, Loki and Alloy are installed as in
the [monitoring runbook](runbook-monitoring.md) and that results are loaded into
Loki with `tools/loki-load.sh`.

A recorded walkthrough of building one panel is in
[media/grafana-build-a-panel.gif](media/grafana-build-a-panel.gif). It has no
sound; every click has a label.

## Before you start

Open a terminal and keep it open while you work:

```bash
kubectl -n monitoring port-forward svc/grafana 3000:3000
```

Expected: `Forwarding from 127.0.0.1:3000 -> 3000`. Then open
`http://localhost:3000`.

| Message | Meaning | What to do |
|---|---|---|
| `address already in use` | Another tunnel already uses port 3000 | Use the open one, or stop it and start again |
| `error: lost connection to pod` | The Grafana pod was replaced | Run the command again |

Set the time picker to **Last 7 days**, or to a range that holds your runs.
Grafana only asks Loki about the chosen range, so a range without runs gives
empty dropdowns and "No data". At "Last 7 days" panels need a few seconds to
fill.

## Where the dashboards live

| Dashboard | Question it answers | Data | File | Opens at |
|---|---|---|---|---|
| Run detail | What happened in one run, second by second | Loki | `run-detail.json` | `/d/run-detail` |
| Way comparison | How the Ways differ on the metrics of `runs.csv` | Loki | `way-comparison.json` | `/d/way-comparison` |
| Logs | What the pods logged, one panel per component | Loki | `cluster-logs.json` | `/d/cluster-logs` |
| Service inside | HTTP, JVM and database pool of probe-service | Prometheus | `service-inside.json` | `/d/service-inside` |
| Cluster resources | CPU, memory and network of every pod | Prometheus | `cluster-resources.json` | `/d/cluster-resources` |
| Run results (older, replaced by Run detail) | | Loki | `run-results.json` | `/d/run-results` |

All files are in `deploy/monitoring/dashboards/`. The two Prometheus dashboards
only have data while Prometheus runs, see
[Prometheus, only while exploring](runbook-monitoring.md#prometheus-only-while-exploring).

Grafana reads these files from the ConfigMap `grafana-dashboards`. A dashboard
from a file cannot be saved in the UI; Grafana says it is provisioned. You
change it in the UI, export the JSON, and write it to the file (see
[Keep a change](#keep-a-change)). Grafana has no disk of its own, so anything
saved only in the UI is lost when the pod restarts.

## Add a dropdown (a variable)

A variable is a dropdown at the top of a dashboard. A panel query uses it as
`$name`, and Grafana replaces it with the chosen value before it asks Loki.

1. Click **Edit** at the top right.
2. Click the small **+** right of the existing dropdowns, then **Variable**,
   then **Query**.
3. In the pane on the right, fill in:

   | Field | Example for the Run dropdown |
   |---|---|
   | Name | `run_id` |
   | Label | `Run` |
   | Refresh | On time range change |
   | Allow custom values | off |

4. Click **Open variable editor** and fill in:

   | Field | Example |
   |---|---|
   | Query type | Label values |
   | Label | `run_id` |
   | Stream selector | `{job="runner", campaign="$campaign", scenario="$scenario", approach="$approach"}` |
   | Sort | Alphabetical (asc) |

5. Click **Run query**. The preview lists the values; check them.
6. Click **Apply**.

The stream selector decides which streams count. Every `$name` in it makes this
dropdown depend on an earlier one: choose another campaign and the lists after
it change. The four dropdowns of Run detail are built this way:

| Dropdown | Label listed | Stream selector |
|---|---|---|
| Campaign | `campaign` | `{job="runner"}` |
| Scenario | `scenario` | `{job="runner", campaign="$campaign"}` |
| Way | `approach` | `{job="runner", campaign="$campaign", scenario="$scenario"}` |
| Run | `run_id` | `{job="runner", campaign="$campaign", scenario="$scenario", approach="$approach"}` |

## Add a panel

The GIF shows these steps.

1. Click **Edit**, then **Add**, then **Visualization** (in a new dashboard:
   the **Panel** box in the Add pane).
2. Type the title in the pane on the right, then click **Configure
   visualization**.
3. In the query editor, Loki is the data source. Switch from **Builder** to
   **Code**.
4. Type the LogQL query and click **Run query**.
5. Choose the visualization on the right, for example **Time series**.
6. Click the search icon at the top of the options pane and search an option by
   name: `unit`, `color scheme`, `min interval`.
7. Click **Back**.

The queries of Run detail, to copy:

| Panel | Query | Visualization |
|---|---|---|
| Version answered by each pod | `max by (pod) (max_over_time({job="runner", kind="request", run_id="$run_id"} \| json \| ok="true" \| regexp "\"configVersion\":\"v(?P<versionNumber>[0-9]+)\"" \| unwrap versionNumber [$__interval]))` | State timeline |
| Answers per second by version | `sum by (configVersion) (rate({job="runner", kind="request", run_id="$run_id"} \| json \| ok="true" [$__interval]))` | Time series |
| Latency, p99 | `quantile_over_time(0.99, {job="runner", kind="request", run_id="$run_id"} \| json \| ok="true" \| unwrap latencyMs [$__interval]) by (run_id)` | Time series, unit ms |
| Failed requests per second | `sum(rate({job="runner", kind="request", run_id="$run_id"} \| json \| ok="false" [$__interval])) or vector(0)` | Time series, unit req/s |
| Steps of the run | `{job="runner", kind="step", run_id="$run_id"} \| json` | Logs |
| Metrics of the run | `{job="runner", kind="metrics", run_id="$run_id"}` with the transformation **Extract fields** (source Line, format JSON) | Stat or Table |

In the table, `\|` stands for `|`. Type a plain `|` in Grafana.

### How to read a LogQL query

```
sum by (configVersion) (rate({job="runner", kind="request", run_id="$run_id"} | json | ok="true" [$__interval]))
                              └──────────── stream selector ─────────────┘   └─ parse ┘ └ filter ┘
```

| Part | What it does |
|---|---|
| `{job="runner", kind="request", ...}` | Picks streams by label. Fast, because labels are indexed |
| `\| json` | Reads the JSON of each line, so `pod`, `configVersion`, `ok` and `latencyMs` can be used |
| `\| ok="true"` | Keeps answered requests only |
| `rate(... [$__interval])` | Lines per second in each time bucket |
| `unwrap latencyMs` | Uses a number from the line as the value, for `quantile_over_time` and `max_over_time` |
| `sum by (configVersion)` | One line per version |

Set **Min interval** to `1s` (Query options, above the query) on every panel
that counts requests. Without it, Grafana may pick buckets shorter than a
second, and a pod with no answer in a bucket leaves a gap.

### Colors

| What | Color |
|---|---|
| v1, the old version | grey `#8e8e8e` |
| v2, the new version | blue |
| v3 and later | purple, green, orange |
| Failed requests | red |
| Latency p50, p99, max | green, orange, red |

Set them with **Color scheme > Single color**, or for one series with an
override: **Add field override > Fields with name**, then **Color scheme**.

## Look at a run

1. Open `http://localhost:3000/d/run-detail` at **Last 7 days**.
2. Choose Campaign and Scenario.
3. In the table at the top, click a run id. The dashboard jumps to that run's
   own time range, and the panels show it second by second.
4. To choose another campaign, click **All runs of the last 7 days**. The
   dropdowns only list what lies in the current time range.

The orange dashed lines are the scenario steps. The switch **Scenario steps**
hides them. A censored metric is a lower bound: the stat shows the number, and
the table below shows `<name>_censored: true`.

## Compare the Ways

1. Open `http://localhost:3000/d/way-comparison` at **Last 7 days**.
2. Choose Campaign and Scenario.
3. Choose the metrics in **Metrics**. Every metric gets its own row: on the left
   the smallest run, the median and the largest run of each Way, on the right
   how many runs have a value and how many are censored.

| Scenario | Metrics to choose |
|---|---|
| S1 | P1, C1, A1, F1, O1, O2, F4 |
| S2, S5 | E1, E2, E3_outage, R1 |
| S3 | U1 to U5 |
| S4 | Q1 to Q7 |

The bars use this query, with `min_over_time` and `max_over_time` for the other
two:

```
quantile_over_time(0.5, {job="runner", kind="metrics", campaign="$campaign", scenario="$scenario"} | json | __error__="" | unwrap $metric | __error__="" [$__range]) by (approach)
```

`[$__range]` takes the whole time range as one window, so the query gives one
number per Way. A censored run counts with its bound, so a median over censored
runs is a lower bound. With an even number of runs Loki takes the mean of the two
middle runs; the numbers of the thesis come from `summary.csv`. The table
**Every run of this scenario** at the bottom links each run id to Run detail.

## Read the logs

`http://localhost:3000/d/cluster-logs` shows one log panel per component that
logged in the time range. A component that wrote nothing gets no panel. Choose
**Lines > Warnings and errors** to see only lines with warn, error, exception or
fail, or type a regular expression into **Search text**. The table on the right
says which container belongs to which Way.

## Look inside the service and the cluster

Switch Prometheus on first. Then start a run or a load by hand and open
`/d/service-inside` or `/d/cluster-resources` at **Last 30 minutes**. Both
refresh every 10 s and show the scenario steps of the runner as orange lines.

| Dashboard | Panels |
|---|---|
| Service inside | Requests per second, mean and slowest latency per pod, responses by status, uptime (falls to 0 at a restart), heap, non-heap, CPU, GC pauses, threads, log events by level, HikariCP connections in use, waiting and mean wait, Spring Cloud Bus messages (Way C, collapsed) |
| Cluster resources | CPU per kind node, CPU and memory per namespace, CPU and memory per pod, CPU throttling, memory as a share of the limit, network per pod, a table of CPU and memory per pod now |

PromQL works like LogQL on numbers that already exist:
`rate(http_server_requests_seconds_count[$__rate_interval])` turns a counter
into requests per second, and `sum by (pod)` adds the series up per pod.

## Keep a change

A change in the UI must end in the file, or it is lost.

1. In the changed dashboard, click **Export > Export as code**, keep the
   format JSON and copy it.
2. Replace the content of the file in `deploy/monitoring/dashboards/` with it.
   Keep the `uid`, because the links use it.
3. Load all files into the cluster:

   ```bash
   kubectl create configmap grafana-dashboards -n monitoring --from-file=deploy/monitoring/dashboards/ --dry-run=client -o yaml | kubectl apply -f -
   ```

   Expected: `configmap/grafana-dashboards configured`.
4. Wait about one minute and reload the page. Kubernetes needs up to a minute
   to pass the ConfigMap to the pod, and Grafana reads the folder every 30 s.

A new dashboard gets its own file with a fixed `uid`, for example
`deploy/monitoring/dashboards/way-comparison.json` with
`"uid": "way-comparison"`. The same command loads it.

## Take a figure for the thesis

Use **Export > Export as image** on the dashboard, or the panel menu
**Share > Share as image** for one panel. Use the light theme
(profile > Preferences, or `&theme=light` in the address) and save it as
`document/figures/grafana/<scenario>-<way>-<panel>.png`. Keep the address of
the view with the file: it holds the run and the time range.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| A dropdown is empty | No runs in the time range | Set Last 7 days, or load the campaign with `tools/loki-load.sh` |
| "No data" right after opening | Loki is still searching | Wait a few seconds |
| Stat and table of metrics are empty | The campaign was loaded before the metrics existed in the export | Run `tools/loki-load.sh <folder>` again; it adds only the metrics |
| "Cannot save provisioned dashboard" | The dashboard comes from a file | Export and write to the file, see [Keep a change](#keep-a-change) |
| A change in the file does not show | The ConfigMap was not applied, or Grafana has not read it yet | Run the command in step 3 and wait a minute |
| Service inside or Cluster resources show "No data" | Prometheus is off, or started after the chosen time range | Switch it on, see [Prometheus, only while exploring](runbook-monitoring.md#prometheus-only-while-exploring), and choose Last 30 minutes |
| Way comparison shows bars of 0 or "No data" for a metric | The metric does not belong to this scenario | Choose the metrics of the scenario, see [Compare the Ways](#compare-the-ways) |
| Logs shows fewer panels than components | Only components that logged in the time range get a panel | Widen the time range |
| The page keeps loading | Grafana is short of memory | Check `kubectl -n monitoring get pods`; the limit is 1 GiB in `deploy/monitoring/grafana.yaml` |
