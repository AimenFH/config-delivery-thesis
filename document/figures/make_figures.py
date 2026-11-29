import pathlib

out = pathlib.Path(__file__).resolve().parent
style = """<style>
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;fill:#3d3d3a}
.th{font-size:14px;font-weight:500;fill:#2c2c2a}
.ts{font-size:12px;fill:#5f5e5a}
.arr{stroke:#73726c;stroke-width:1.5;fill:none}
.dash{stroke:#888780;stroke-width:0.8;fill:none;stroke-dasharray:4 3}
.frame{fill:none;stroke:#b4b2a9;stroke-width:0.8;stroke-dasharray:5 4}
.purple rect,rect.purple{fill:#EEEDFE;stroke:#534AB7;stroke-width:0.5}
.purple .th{fill:#3C3489}.purple .ts{fill:#534AB7}
.teal rect,rect.teal{fill:#E1F5EE;stroke:#0F6E56;stroke-width:0.5}
.teal .th{fill:#085041}.teal .ts{fill:#0F6E56}
.gray rect,rect.gray{fill:#F1EFE8;stroke:#5F5E5A;stroke-width:0.5}
.gray .th{fill:#444441}.gray .ts{fill:#5F5E5A}
.green rect{fill:#EAF3DE;stroke:#3B6D11;stroke-width:0.5}
.green .th{fill:#27500A}.green .ts{fill:#3B6D11}
.red rect{fill:#FCEBEB;stroke:#A32D2D;stroke-width:0.5}
.red .th{fill:#791F1F}.red .ts{fill:#A32D2D}
</style>
<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="#73726c" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
"""


def box(cls, x, y, w, h, title, *subs, rx=8):
    cx = x + w / 2
    parts = [f'<g class="{cls}"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"/>']
    lines = [("th", title)] + [("ts", s) for s in subs] if title else [("ts", s) for s in subs]
    step = 20
    first = y + h / 2 - step * (len(lines) - 1) / 2
    for i, (c, t) in enumerate(lines):
        parts.append(f'<text class="{c}" x="{cx}" y="{first + i * step}" text-anchor="middle" dominant-baseline="central">{t}</text>')
    parts.append("</g>")
    return "".join(parts)


def arrow(x1, y1, x2, y2):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" class="arr" marker-end="url(#arrow)"/>'


def svg(name, h, title, body):
    text = (f'<svg xmlns="http://www.w3.org/2000/svg" width="680" height="{h}" viewBox="0 0 680 {h}" role="img">'
            f'<title>{title}</title>{style}<rect width="680" height="{h}" fill="#ffffff"/>{body}</svg>\n')
    (out / name).write_text(text)


b = []
b.append(box("gray", 40, 30, 200, 56, "Experiment runner", "on the laptop, 50 req/s"))
b.append(box("gray", 440, 30, 200, 56, "GitHub config repo", "source for Way C and D"))
b.append('<rect x="40" y="120" width="600" height="330" rx="20" class="frame"/>')
b.append('<text class="th" x="160" y="146">kind cluster: 1 control plane, 3 workers</text>')
b.append(box("purple", 60, 166, 250, 124, "Namespace thesis", "3 probe-service replicas", "one per worker node", "ConfigMap demo-config", rx=12))
b.append(box("teal", 370, 166, 250, 124, "Namespace platform", "A: Reloader, B: Watcher", "C: Config Server, RabbitMQ", "D: Argo CD", rx=12))
b.append(box("gray", 60, 320, 250, 100, "Namespace data", "PostgreSQL 17.2", "one row per GET /probe", rx=12))
b.append(box("gray", 370, 320, 250, 100, "Namespace monitoring", "Loki, Alloy, Grafana", "logs only, not measured", rx=12))
b += [arrow(140, 86, 140, 164), arrow(540, 86, 540, 164), arrow(368, 228, 312, 228), arrow(185, 290, 185, 318)]
svg("01-system-overview.svg", 470, "System overview", "".join(b))

b = []
left = [("purple", "GET /probe", "runner, through the Service"),
        ("purple", "ProbeController", "RefreshScope, holds value and version"),
        ("purple", "ConfigRules.effectiveTimeoutMs()", "bad value falls back to 1000 ms"),
        ("purple", "ProbeRequestRepository.save()", "set statement_timeout, insert row"),
        ("gray", "PostgreSQL", "table probe_request"),
        ("purple", "Answer", "200 ProbeResponse, or 503 database")]
right = [("teal", "Kubelet", "readiness probe every 2 s"),
         ("teal", "/actuator/health/readiness", "group: readinessState, configGate"),
         ("teal", "ConfigGateHealthIndicator", "exists only if the gate is on"),
         ("teal", "ConfigRules.violations()", "empty list means UP"),
         ("teal", "Pod ready or not ready", "Service sends traffic or skips it")]
for i, (c, t, s) in enumerate(left):
    y = 30 + i * 86
    b.append(box(c, 40, y, 275, 56, t, s))
    if i:
        b.append(arrow(177, y - 30, 177, y - 2))
for i, (c, t, s) in enumerate(right):
    y = 30 + i * 86
    b.append(box(c, 365, y, 275, 56, t, s))
    if i:
        b.append(arrow(502, y - 30, 502, y - 2))
b.append('<line x1="365" y1="316" x2="317" y2="232" class="dash"/>')
b.append('<rect x="40" y="546" width="14" height="14" rx="3" class="purple"/><text class="ts" x="62" y="553" dominant-baseline="central">request path</text>')
b.append('<rect x="170" y="546" width="14" height="14" rx="3" class="teal"/><text class="ts" x="192" y="553" dominant-baseline="central">readiness path</text>')
b.append('<line x1="320" y1="553" x2="350" y2="553" class="dash"/><text class="ts" x="358" y="553" dominant-baseline="central">same ConfigRules bean</text>')
svg("02-inside-one-pod.svg", 580, "Inside one probe-service pod", "".join(b))

b = []
for y, label in [(115, "Source"), (185, "Into pod"), (255, "Activation"), (325, "Result")]:
    b.append(f'<text class="ts" x="40" y="{y}" dominant-baseline="central">{label}</text>')
ways = [("purple", "Way A", [("ConfigMap",), ("Env vars", "read once"), ("Reloader", "restarts pods"), ("New pods", "new startedAt")]),
        ("teal", "Way B", [("ConfigMap",), ("Files", "re-read"), ("Watcher", "refresh, 90 s"), ("Same pods", "same startedAt")]),
        ("teal", "Way C", [("Git repo", "on GitHub"), ("HTTP fetch", "Config Server"), ("busrefresh", "via RabbitMQ"), ("Same pods", "same startedAt")]),
        ("purple", "Way D", [("Git repo", "Helm values"), ("Env vars", "read once"), ("Argo CD sync", "restarts pods"), ("New pods", "new startedAt")])]
for i, (c, name, cells) in enumerate(ways):
    x = 130 + i * 128
    cx = x + 59
    b.append(box(c, x, 30, 118, 40, name))
    for j, cell in enumerate(cells):
        y = 90 + j * 70
        b.append(box(c, x, y, 118, 50, cell[0], *cell[1:]))
        if j:
            b.append(arrow(cx, y - 20, cx, y - 2))
b.append('<rect x="130" y="376" width="14" height="14" rx="3" class="purple"/><text class="ts" x="152" y="383" dominant-baseline="central">restart family: read at process start</text>')
b.append('<rect x="130" y="400" width="14" height="14" rx="3" class="teal"/><text class="ts" x="152" y="407" dominant-baseline="central">refresh family: re-read while running</text>')
svg("03-four-ways.svg", 440, "The four Ways compared", "".join(b))

b = []
b.append('<rect x="40" y="30" width="290" height="340" rx="16" class="frame"/>')
b.append('<text class="th" x="185" y="56" text-anchor="middle" dominant-baseline="central">Ways A and D: restart</text>')
b.append('<text class="ts" x="185" y="78" text-anchor="middle" dominant-baseline="central">only new pods get bad v2</text>')
for i in range(3):
    b.append(box("green", 61 + i * 64, 100, 56, 56, "v1", "ready", rx=6))
b.append(box("red", 253, 100, 56, 56, "v2", "unready", rx=6))
b.append(arrow(185, 156, 185, 184))
b.append(box("green", 60, 186, 250, 56, "Rollout stops at pod 4", "Service keeps 3 v1 pods"))
b.append(arrow(185, 242, 185, 270))
b.append(box("green", 60, 272, 250, 56, "Fix v3 rolls out", "new pods pass readiness"))
b.append('<rect x="350" y="30" width="290" height="340" rx="16" class="frame"/>')
b.append('<text class="th" x="495" y="56" text-anchor="middle" dominant-baseline="central">Ways B and C: refresh</text>')
b.append('<text class="ts" x="495" y="78" text-anchor="middle" dominant-baseline="central">all running pods get bad v2</text>')
for i in range(3):
    b.append(box("red", 375 + i * 85, 100, 70, 56, "v2", "unready", rx=6))
b.append(arrow(495, 156, 495, 184))
b.append(box("red", 370, 186, 250, 56, "All 3 pods unready", "Service has 0 endpoints"))
b.append(arrow(460, 242, 431, 270))
b.append(arrow(530, 242, 559, 270))
b.append(box("green", 370, 272, 120, 76, "Way C: fixed", "bus reaches", "all pods"))
b.append(box("red", 500, 272, 120, 76, "Way B: stuck", "Watcher skips", "unready pods"))
svg("04-readiness-gate.svg", 400, "Readiness gate with bad config", "".join(b))

b = []
for i, (t, s) in enumerate([("protocol/", "fixed constants"), ("scenarios/", "S1 to S5 steps"), ("approaches/", "one file per Way"), ("campaigns/", "what to run")]):
    x = 40 + i * 155
    b.append(box("gray", x, 30, 135, 56, t, s))
    b.append(arrow(x + 67, 86, x + 67, 114))
b.append(box("purple", 40, 116, 600, 56, "Campaign", "random order of Ways, fresh deploy each run, retries"))
b.append(box("purple", 40, 202, 190, 56, "StepExecutor", "commit, outage, kill pod"))
b.append(box("purple", 245, 202, 190, 56, "LoadGenerator", "50 req/s via ProbeClient"))
b.append(box("purple", 450, 202, 190, 56, "ResourceSampler", "CPU and memory every 5 s"))
b.append(box("teal", 40, 288, 190, 56, "CommandAdapter", "runs approach.json"))
b.append(box("teal", 245, 288, 190, 56, "probe-service", "3 pods in kind"))
b.append(box("purple", 245, 374, 190, 56, "RunRecord", "raw data, 4 files"))
b.append(box("purple", 245, 460, 190, 56, "Evaluator", "metrics from disk only"))
b.append(box("gray", 450, 460, 190, 56, "runs.csv, summary.csv", "one row per run"))
b += [arrow(135, 172, 135, 200), arrow(340, 172, 340, 200), arrow(545, 172, 545, 200),
      arrow(135, 258, 135, 286), arrow(340, 258, 340, 286), arrow(230, 316, 243, 316),
      arrow(340, 344, 340, 372), '<path d="M545 258 L545 402 L437 402" class="arr" marker-end="url(#arrow)"/>',
      arrow(340, 430, 340, 458), arrow(435, 488, 448, 488)]
svg("05-experiment-runner.svg", 550, "Experiment runner structure", "".join(b))

b = []
b.append(box("gray", 40, 30, 150, 56, "Prepare", "not measured"))
b.append(box("purple", 200, 30, 110, 56, "Warm-up", "30 s"))
b.append(box("purple", 320, 30, 130, 56, "Baseline B", "60 s"))
b.append(box("purple", 460, 30, 180, 56, "Observation H", "150 s after first step"))
b.append(box("gray", 40, 100, 150, 120, None, "other Ways off", "empty table", "reset to v1, deploy", "settle 100 s", "invariant check"))
b.append('<g class="purple"><rect x="200" y="100" width="440" height="28" rx="6"/><text class="ts" x="300" y="114" text-anchor="middle" dominant-baseline="central">load 50 req/s</text></g>')
b.append('<g class="gray"><rect x="200" y="138" width="440" height="28" rx="6"/><text class="ts" x="300" y="152" text-anchor="middle" dominant-baseline="central">resource samples every 5 s</text></g>')
b.append('<line x1="455" y1="24" x2="455" y2="186" class="dash" style="stroke-width:1"/>')
b.append('<text class="ts" x="455" y="204" text-anchor="middle" dominant-baseline="central">t_cs: commit starts</text>')
b.append('<text class="ts" x="455" y="224" text-anchor="middle" dominant-baseline="central">T0: commit done, delivery clock runs</text>')
svg("06-run-timeline.svg", 250, "Timeline of one S1 run", "".join(b))
print("written")
