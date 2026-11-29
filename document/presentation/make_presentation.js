const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");
const JSZip = require(require.resolve("jszip", { paths: [require.resolve("pptxgenjs")] }));

const HERE = __dirname;
const FIGURES = path.join(HERE, "..", "figures");
const OUT = path.join(HERE, "config-delivery-thesis.pptx");

const COL = {
  night: "26215C",
  ink: "2C2C2A",
  muted: "5F5E5A",
  white: "FFFFFF",
  purple: "534AB7",
  purpleDark: "3C3489",
  purpleTint: "EEEDFE",
  teal: "0F6E56",
  tealDark: "085041",
  tealTint: "E1F5EE",
  coral: "D85A30",
  coralTint: "FAECE7",
  green: "3B6D11",
  greenTint: "EAF3DE",
  red: "A32D2D",
  redTint: "FCEBEB",
  gray: "888780",
  grayTint: "F1EFE8",
  ice: "CECBF6",
};

const THEME = {
  name: "Config delivery",
  colors: {
    dk1: COL.ink, lt1: COL.white, dk2: COL.night, lt2: COL.purpleTint,
    accent1: COL.purple, accent2: COL.teal, accent3: COL.coral, accent4: COL.green,
    accent5: COL.red, accent6: COL.gray, hlink: COL.purple, folHlink: COL.purpleDark,
  },
};

const HEAD = "Cambria";
const BODY = "Calibri";
const W = 13.333;
const FOOTER = "Configuration delivery on Kubernetes  |  Ayman Elsayed";

async function figure(name) {
  const svg = fs.readFileSync(path.join(FIGURES, name));
  const png = await sharp(svg, { density: 300 }).png().toBuffer();
  const meta = await sharp(png).metadata();
  return { data: "image/png;base64," + png.toString("base64"), ratio: meta.width / meta.height };
}

function placeFigure(slide, fig, x, y, maxW, maxH, alt) {
  let w = maxW;
  let h = w / fig.ratio;
  if (h > maxH) {
    h = maxH;
    w = h * fig.ratio;
  }
  slide.addImage({ data: fig.data, x, y, w, h, altText: alt, objectName: alt });
  return { w, h };
}

function shadow() {
  return { type: "outer", color: "000000", opacity: 0.12, blur: 6, offset: 2, angle: 90 };
}

function card(slide, x, y, w, h, fill, name) {
  slide.addShape("roundRect", {
    x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: { color: fill, width: 0 },
    shadow: shadow(), objectName: name,
  });
}

function badge(slide, x, y, d, fill, text, color, name) {
  slide.addShape("ellipse", { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill, width: 0 }, objectName: name });
  slide.addText(text, {
    x, y, w: d, h: d, align: "center", valign: "middle", fontFace: HEAD, bold: true,
    fontSize: d > 0.6 ? 18 : 14, color, margin: 0, isTextBox: true, objectName: name + " label",
  });
}

function pointCard(slide, x, y, w, h, opts) {
  card(slide, x, y, w, h, opts.fill, opts.name);
  badge(slide, x + 0.25, y + 0.25, 0.5, opts.accent, opts.mark, COL.white, opts.name + " badge");
  slide.addText(opts.head, {
    x: x + 0.9, y: y + 0.2, w: w - 1.1, h: 0.55, fontFace: HEAD, fontSize: 16, bold: true,
    color: opts.headColor || COL.ink, valign: "middle", margin: 0, isTextBox: true, objectName: opts.name + " head",
  });
  slide.addText(opts.body, {
    x: x + 0.9, y: y + 0.75, w: w - 1.1, h: h - 0.9, fontFace: BODY, fontSize: 14,
    color: COL.ink, valign: "top", margin: 0, isTextBox: true, paraSpaceAfter: 4, objectName: opts.name + " body",
  });
}

function defineLayouts(pres) {
  pres.defineSlideMaster({
    title: "Title dark",
    background: { color: COL.night },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.0, w: 11.7, h: 2.0, fontFace: HEAD, fontSize: 40, bold: true, color: COL.white, valign: "bottom", align: "left" }, text: "" } },
      { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 4.3, w: 11.7, h: 1.6, fontFace: BODY, fontSize: 18, color: COL.ice, valign: "top", align: "left" }, text: "" } },
    ],
  });
  pres.defineSlideMaster({
    title: "Title only",
    background: { color: COL.white },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.4, w: 12.1, h: 0.9, fontFace: HEAD, fontSize: 32, bold: true, color: COL.night, valign: "middle", align: "left", margin: 0 }, text: "" } },
      { text: { text: FOOTER, options: { x: 0.6, y: 7.0, w: 8, h: 0.3, fontFace: BODY, fontSize: 10, color: COL.gray, margin: 0 } } },
    ],
    slideNumber: { x: 12.2, y: 7.0, w: 0.5, h: 0.3, fontFace: BODY, fontSize: 10, color: COL.gray, align: "right" },
  });
}

function titleOnly(pres, section, title, notes) {
  const slide = pres.addSlide({ masterName: "Title only", sectionTitle: section });
  slide.addText(title, { placeholder: "title" });
  slide.addNotes(notes);
  return slide;
}

async function applyTheme(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const part = "ppt/theme/theme1.xml";
  const slots = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
  const scheme = `<a:clrScheme name="${THEME.name}">` +
    slots.map((k) => `<a:${k}><a:srgbClr val="${THEME.colors[k]}"/></a:${k}>`).join("") + "</a:clrScheme>";
  const xml = (await zip.file(part).async("string"))
    .replace(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/, () => scheme)
    .replace(/(<a:(?:theme|fontScheme)\b[^>]*?\bname=")[^"]*"/g, (_, head) => `${head}${THEME.name}"`);
  zip.file(part, xml);
  for (const name of Object.keys(zip.files)) {
    if (!name.endsWith(".xml")) continue;
    const text = await zip.file(name).async("string");
    if (text.includes('<c:crossesAt val="autoZero"/>')) {
      zip.file(name, text.replaceAll('<c:crossesAt val="autoZero"/>', '<c:crosses val="autoZero"/>'));
    }
  }
  const clean = new JSZip();
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir) continue;
    clean.file(name, await zip.file(name).async("nodebuffer"), { createFolders: false });
  }
  fs.writeFileSync(file, await clean.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

async function main() {
  const fig = {
    overview: await figure("01-system-overview.svg"),
    pod: await figure("02-inside-one-pod.svg"),
    ways: await figure("03-four-ways.svg"),
    gate: await figure("04-readiness-gate.svg"),
    runner: await figure("05-experiment-runner.svg"),
    timeline: await figure("06-run-timeline.svg"),
  };

  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE";
  pres.author = "Ayman Elsayed";
  pres.title = "Configuration delivery in replicated Spring Boot services on Kubernetes";
  pres.subject = "Master thesis, interim presentation, status 29 November 2026";
  pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };
  defineLayouts(pres);

  let s;
  let section = "";
  const slides = {
    title: () => {
      s = pres.addSlide({ masterName: "Title dark", sectionTitle: section });
      s.addText("Configuration delivery in replicated Spring Boot services on Kubernetes", { placeholder: "title" });
      s.addText([
        { text: "Master thesis, interim presentation, status of 29 November 2026", options: { breakLine: true } },
        { text: "Ayman Elsayed" },
      ], { placeholder: "body" });
      s.addShape("ellipse", { x: 10.9, y: 0.6, w: 1.6, h: 1.6, fill: { color: COL.purple }, line: { color: COL.purple, width: 0 }, objectName: "Motif circle large" });
      s.addShape("ellipse", { x: 10.2, y: 1.7, w: 0.8, h: 0.8, fill: { color: COL.teal }, line: { color: COL.teal, width: 0 }, objectName: "Motif circle small" });
      s.addNotes("Thank you for the time. This is the interim presentation of my master thesis. I start with the state of the art and the gap, then the goal, the methods, where I stand today, and the plan that brings the thesis to the submission in May.");
    },
    question: () => {
      s = titleOnly(pres, section, "How fast and how safely does a change reach every replica?",
        "The thesis compares four ways to deliver a configuration change to a Spring Boot service with three replicas on Kubernetes. The service only reports which configuration it runs, so every answer tells which version one replica has. The runner sends 50 requests per second from outside the cluster and computes from the answers when all replicas are on the new version, how long they disagree, and what it costs.");
      s.addText("The service under test, probe-service, answers every request with the configuration version it runs right now. An experiment runner outside the cluster sends a steady load and reads from the answers when every replica has the new version and how long the replicas disagree.", {
        x: 0.6, y: 1.55, w: 6.2, h: 2.4, fontFace: BODY, fontSize: 18, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Question text",
      });
      s.addText("Five criteria per change: propagation time, consistency, availability, performance impact and operational overhead.", {
        x: 0.6, y: 4.2, w: 6.2, h: 1.2, fontFace: BODY, fontSize: 16, italic: true, color: COL.purpleDark, valign: "top", margin: 0, isTextBox: true, objectName: "Criteria line",
      });
      const stats = [
        ["3", "replicas, one per worker node", COL.purpleTint, COL.purpleDark],
        ["4", "Ways to deliver a change", COL.tealTint, COL.tealDark],
        ["5", "scenarios, from a valid change to an outage", COL.tealTint, COL.tealDark],
        ["50", "requests per second on one clock", COL.purpleTint, COL.purpleDark],
      ];
      stats.forEach(([num, label, fill, color], i) => {
        const x = 7.3 + (i % 2) * 2.75;
        const y = 1.55 + Math.floor(i / 2) * 2.6;
        card(s, x, y, 2.45, 2.3, fill, "Stat card " + num);
        s.addText(num, { x, y: y + 0.2, w: 2.45, h: 1.1, align: "center", fontFace: HEAD, fontSize: 60, bold: true, color, margin: 0, isTextBox: true, objectName: "Stat " + num });
        s.addText(label, { x: x + 0.2, y: y + 1.35, w: 2.05, h: 0.8, align: "center", valign: "top", fontFace: BODY, fontSize: 14, color: COL.ink, margin: 0, isTextBox: true, objectName: "Stat label " + num });
      });
    },
    content: () => {
      s = titleOnly(pres, section, "Content",
        "The talk follows the structure of the interim presentation: the state of the art and the gap, the goal with hypotheses and requirements, the methods, the current status with first results, and the project plan to the submission in May.");
      [
        ["1", "State of the art", "Incidents of 2025 and 2026, the delivery tools, and the gap this thesis fills"],
        ["2", "Goal", "Research question, hypotheses and requirements"],
        ["3", "Methods", "The setup, the four Ways, the runner, scenarios, criteria and statistics"],
        ["4", "Current status", "What is built, the first smoke results, the hardened profile, protocol version 4"],
        ["5", "Project management", "Work packages, milestones and hours, and why the thesis is done by May"],
      ].forEach(([n, head, body], i) => {
        const y = 1.6 + i * 1.03;
        badge(s, 0.8, y, 0.7, i % 2 ? COL.teal : COL.purple, n, COL.white, "Agenda badge " + n);
        s.addText(head, { x: 1.8, y: y - 0.05, w: 6, h: 0.45, fontFace: HEAD, fontSize: 20, bold: true, color: COL.night, margin: 0, isTextBox: true, objectName: "Agenda head " + n });
        s.addText(body, { x: 1.8, y: y + 0.38, w: 10.5, h: 0.4, fontFace: BODY, fontSize: 15, color: COL.muted, margin: 0, isTextBox: true, objectName: "Agenda body " + n });
      });
    },
    incidents: () => {
      s = titleOnly(pres, section, "Configuration changes cause large outages",
        "Public incident reports of 2025 and 2026 show that configuration changes are a main cause of large outages. Each scenario of the thesis comes from one pattern in these reports. A bad configuration reached every replica at once at Cloudflare and Google Cloud. Replicas ran different versions at Cloudflare in November 2025. The delivery components themselves were down at Roblox and Google Cloud. An older and a newer change were applied together at AWS DynamoDB, which I know from the InfoQ summary only. A stopped rollout left the bad value at the source at Azure Front Door and Cloudflare in February 2026. These are very large operators and only the worst cases are published.");
      const ihead = (t) => ({ text: t, options: { bold: true, color: COL.white, fill: { color: COL.night }, fontFace: HEAD, fontSize: 14 } });
      const icell = (t, fill, extra) => ({ text: t, options: Object.assign({ fill: { color: fill }, fontFace: BODY, fontSize: 13, color: COL.ink }, extra || {}) });
      const incidents = [
        ["A bad configuration reaches every replica at once", "Cloudflare, Dec 2025; Google Cloud, Jun 2025", "S2"],
        ["Replicas run different versions", "Cloudflare, Nov 2025", "S1"],
        ["The delivery components are down", "Roblox, Oct 2021; Google Cloud, Jun 2025", "S3"],
        ["An older and a newer change applied together", "AWS DynamoDB, Oct 2025 (InfoQ summary)", "S4"],
        ["A stopped rollout leaves the bad value at the source", "Azure Front Door, Oct 2025; Cloudflare, Feb 2026", "S5"],
      ];
      s.addTable([
        [ihead("Pattern in the reports"), ihead("Incident reports"), ihead("Scenario")],
        ...incidents.map((r, i) => {
          const fill = i % 2 ? COL.white : COL.purpleTint;
          return [icell(r[0], fill), icell(r[1], fill), icell(r[2], fill, { bold: true, color: COL.purpleDark, align: "center" })];
        }),
      ], {
        x: 0.6, y: 1.6, w: 12.1, colW: [5.4, 5.3, 1.4], border: { type: "solid", color: "D9D7F2", pt: 0.75 },
        valign: "middle", margin: [5, 8, 5, 8], rowH: [0.5, 0.72, 0.72, 0.72, 0.72, 0.72], objectName: "Incident table",
      });
      s.addText("Sources and links: document/journal/11-scenarios-from-incident-reports.md", {
        x: 0.6, y: 6.3, w: 12.1, h: 0.4, fontFace: BODY, fontSize: 12, italic: true, color: COL.muted, margin: 0, isTextBox: true, objectName: "Incident sources",
      });
    },
    gap: () => {
      s = titleOnly(pres, section, "What exists, and the gap",
        "Each delivery tool documents how it works and which settings it has, and the incident reports describe failures in words. What I have not found is a measurement that puts these delivery paths side by side on the same service, under the same load, including an invalid configuration and an outage of the delivery tools. That is the gap this thesis fills. The box on the right is where the academic sources from my literature review go.");
      [
        ["1", "Tool documentation", "Reloader, Spring Cloud Kubernetes Watcher, Spring Cloud Config with Bus and Argo CD each document their own path and settings.", COL.purpleTint, COL.purple],
        ["2", "Incident reports", "Describe what went wrong in words, for one operator and one system at a time.", COL.tealTint, COL.teal],
        ["3", "The gap", "No side-by-side measurement of the delivery paths on the same service and load, with bad configs and outages included.", COL.coralTint, COL.coral],
      ].forEach(([m, head, body, fill, accent], i) => {
        pointCard(s, 0.6, 1.55 + i * 1.75, 6.6, 1.55, { fill, accent, mark: m, head, body, name: "Gap point " + m });
      });
      s.addShape("roundRect", {
        x: 7.6, y: 1.55, w: 5.1, h: 5.05, rectRadius: 0.12, fill: { color: COL.white },
        line: { color: COL.purple, width: 1.5, dashType: "dash" }, objectName: "Literature box",
      });
      s.addText([
        { text: "Academic literature", options: { fontFace: HEAD, fontSize: 18, bold: true, color: COL.purpleDark, breakLine: true } },
        { text: "Add the sources of the literature review here: author, year, title, and the one finding each adds.", options: { fontFace: BODY, fontSize: 14, color: COL.muted } },
      ], { x: 7.9, y: 1.8, w: 4.5, h: 4.5, valign: "top", margin: 0, paraSpaceAfter: 8, isTextBox: true, objectName: "Literature text" });
    },
    hypotheses: () => {
      s = titleOnly(pres, section, "Hypotheses and requirements",
        "Draft, to be confirmed. Three hypotheses follow from how the Ways work and from the smoke runs. H1: the refresh Ways switch all replicas almost together, so their inconsistency window is shorter than that of the restart Ways. H2: with a readiness gate, the restart Ways keep serving under an invalid configuration while the refresh Ways lose availability. H3: the failure each Way shows under an outage or a bad configuration comes from a default setting, and the setting its tool documents removes it at a cost that can be measured. The requirements on the right are the three goals of the setup plus reproducibility.");
      s.addText("Hypotheses (draft)", { x: 0.6, y: 1.45, w: 6.5, h: 0.45, fontFace: HEAD, fontSize: 20, bold: true, color: COL.night, margin: 0, isTextBox: true, objectName: "Hypotheses heading" });
      [
        ["H1", "Refresh is more consistent", "Ways B and C have a shorter inconsistency window C1 than Ways A and D.", COL.tealTint, COL.teal],
        ["H2", "The gate splits the families", "Under a bad config, restart Ways keep serving, refresh Ways lose availability (A1).", COL.purpleTint, COL.purple],
        ["H3", "Weakness is a default", "A documented setting removes each Way's failure, at a measurable cost (O1).", COL.coralTint, COL.coral],
      ].forEach(([m, head, body, fill, accent], i) => {
        pointCard(s, 0.6, 2.0 + i * 1.6, 6.5, 1.45, { fill, accent, mark: m, head, body, name: "Hypothesis " + m });
      });
      s.addText("Requirements", { x: 7.5, y: 1.45, w: 5.2, h: 0.45, fontFace: HEAD, fontSize: 20, bold: true, color: COL.night, margin: 0, isTextBox: true, objectName: "Requirements heading" });
      [
        ["Observable", "Every answer says which replica answered and which version it used."],
        ["Reliable", "One clock outside the cluster, a constant 50 req/s."],
        ["Fair", "Same service, cluster and measurement for every Way. Only the path changes."],
        ["Reproducible", "One protocol file, fresh deploy per run, randomized blocks, raw data kept."],
      ].forEach(([head, body], i) => {
        const y = 2.0 + i * 1.2;
        card(s, 7.5, y, 5.2, 1.05, i % 2 ? COL.tealTint : COL.purpleTint, "Requirement " + head);
        s.addText([
          { text: head, options: { fontFace: HEAD, fontSize: 16, bold: true, color: i % 2 ? COL.tealDark : COL.purpleDark, breakLine: true } },
          { text: body, options: { fontFace: BODY, fontSize: 14, color: COL.ink } },
        ], { x: 7.75, y, w: 4.75, h: 1.05, valign: "middle", margin: 0, isTextBox: true, objectName: "Requirement text " + head });
      });
    },
    overview: () => {
      s = titleOnly(pres, section, "What runs where",
        "Everything runs in one kind cluster with one control plane and three workers. The namespace thesis holds the three replicas, platform holds the delivery tools of the four Ways, data holds PostgreSQL and monitoring holds the logging stack, which is not measured. The runner sits outside the cluster so that every timestamp comes from one clock. Since protocol version 3 only the tools of the Way under test run during a run.");
      placeFigure(s, fig.overview, 0.6, 1.5, 7.4, 5.3, "Figure: system overview");
      [
        ["1", "Same service everywhere", "One image, three replicas and one database for all Ways. Only the tool in platform that carries a change differs.", COL.purpleTint, COL.purple],
        ["2", "One clock", "The runner measures from outside the cluster, so all times are comparable.", COL.tealTint, COL.teal],
        ["3", "Only one Way's tools", "Protocol version 3 and later scale the tools of the other Ways to 0 in every run.", COL.purpleTint, COL.purple],
      ].forEach(([m, head, body, fill, accent], i) => {
        pointCard(s, 8.4, 1.55 + i * 1.75, 4.3, 1.55, { fill, accent, mark: m, head, body, name: "Setup point " + m });
      });
    },
    pod: () => {
      s = titleOnly(pres, section, "One request inside a pod",
        "On the left is the request path. The controller asks ConfigRules for the timeout, the repository sets PostgreSQL's statement timeout to that value and inserts one row. On the right is the readiness path. With the gate on, the readiness group asks the same ConfigRules bean for violations, and a pod with violations gets no traffic. RefreshScope decides what a refresh changes, and PodIdentity is on purpose not refresh scoped, so startedAt tells a restart from a refresh.");
      placeFigure(s, fig.pod, 0.6, 1.5, 6.4, 5.3, "Figure: inside one pod");
      [
        ["R", "RefreshScope decides", "ProbeController and ConfigRules are rebuilt after a refresh. A bean without it keeps the old value until a restart.", COL.purpleTint, COL.purple],
        ["S", "startedAt tells the family", "New startedAt: the pod restarted. Same startedAt with a new version: the pod refreshed.", COL.tealTint, COL.teal],
        ["G", "Bad config never breaks /probe", "The timeout falls back to 1000 ms. Only /config-health and, with the gate on, readiness show the problem.", COL.purpleTint, COL.purple],
      ].forEach(([m, head, body, fill, accent], i) => {
        pointCard(s, 7.4, 1.55 + i * 1.75, 5.3, 1.55, { fill, accent, mark: m, head, body, name: "Pod point " + m });
      });
    },
    devops: () => {
      s = titleOnly(pres, section, "What a developer and DevOps engineer need to know",
        "These are the practical points behind the code. One image serves every Way, and environment variables switch the behaviour: the config client, the bus, the readiness gate and the database settings from the Secret probe-db. Graceful shutdown lets a pod finish open requests during a rolling restart, and a one second connection timeout makes a database outage fail fast with a 503. The database is deliberately not in the readiness group, so a database fault hits all Ways the same way. The refresh endpoint is open and the configs hold default passwords: acceptable in the lab and listed as limitations.");
      [
        ["One image, switched by env", "CONFIG_CLIENT_ENABLED, BUS_ENABLED, CONFIG_GATE_ENABLED and the DB settings from the Secret probe-db."],
        ["Graceful shutdown", "server.shutdown graceful: a pod finishes open requests during a rolling restart."],
        ["Fail fast on the database", "Hikari connection timeout 1000 ms: a database outage answers 503 within a second."],
        ["Database outside readiness", "A pod without its database stays ready and answers 503, the same in every Way."],
        ["Open refresh endpoint", "/actuator/refresh has no authentication. Fine in the lab, named as a limitation."],
        ["Only ready pods get traffic", "NodePort 30080 reaches ready pods only. Use port-forward to look at an unready pod."],
      ].forEach(([head, body], i) => {
        const x = 0.6 + (i % 3) * 4.1;
        const y = 1.6 + Math.floor(i / 3) * 2.6;
        card(s, x, y, 3.8, 2.3, i % 2 ? COL.tealTint : COL.purpleTint, "Ops card " + i);
        s.addText(head, { x: x + 0.3, y: y + 0.25, w: 3.2, h: 0.5, fontFace: HEAD, fontSize: 17, bold: true, color: i % 2 ? COL.tealDark : COL.purpleDark, margin: 0, isTextBox: true, objectName: "Ops head " + i });
        s.addText(body, { x: x + 0.3, y: y + 0.85, w: 3.2, h: 1.3, fontFace: BODY, fontSize: 14, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Ops body " + i });
      });
    },
    ways: () => {
      s = titleOnly(pres, section, "Four Ways, two families",
        "Read each column from top to bottom. Way A and Way D read the configuration once when the process starts, so a change needs new pods. Way B and Way C read it again while the pod runs, so the pods stay. Purple is the restart family, teal the refresh family. The runner sees the difference from outside through startedAt.");
      placeFigure(s, fig.ways, 0.6, 1.5, 8.0, 5.3, "Figure: the four Ways compared");
      card(s, 9.0, 1.6, 3.7, 2.4, COL.purpleTint, "Restart family card");
      s.addText([
        { text: "Restart: A and D", options: { fontFace: HEAD, fontSize: 18, bold: true, color: COL.purpleDark, breakLine: true } },
        { text: "Config is read at process start. A change rolls out pod by pod, so old and new answers mix for a while.", options: { fontFace: BODY, fontSize: 14, color: COL.ink } },
      ], { x: 9.25, y: 1.75, w: 3.2, h: 2.1, valign: "top", margin: 0, paraSpaceAfter: 6, isTextBox: true, objectName: "Restart family text" });
      card(s, 9.0, 4.3, 3.7, 2.4, COL.tealTint, "Refresh family card");
      s.addText([
        { text: "Refresh: B and C", options: { fontFace: HEAD, fontSize: 18, bold: true, color: COL.tealDark, breakLine: true } },
        { text: "Config is read again in the running pod. All replicas switch at almost the same moment.", options: { fontFace: BODY, fontSize: 14, color: COL.ink } },
      ], { x: 9.25, y: 4.45, w: 3.2, h: 2.1, valign: "top", margin: 0, paraSpaceAfter: 6, isTextBox: true, objectName: "Refresh family text" });
    },
    weakspots: () => {
      s = titleOnly(pres, section, "The weak spot of each Way",
        "Every Way depends on something that can fail. Reloader must be running at the moment of the change. The Watcher waits 90 seconds, which must be longer than the slowest kubelet needs to rewrite the mounted files. Way C needs the Config Server and GitHub even to start a pod, and RabbitMQ for the refresh. Way D needs Argo CD and GitHub, and after an outage Argo CD waits for its next resync.");
      [
        ["A", "Environment variables, Reloader", "Reloader must run when the ConfigMap changes. A change made while it is down is lost.", COL.purpleTint, COL.purple],
        ["B", "Mounted files, Watcher", "Waits refreshDelay of 90 s, which must cover the slowest kubelet. Refreshes only ready pods.", COL.tealTint, COL.teal],
        ["C", "Config Server, RabbitMQ", "Pods need the Config Server and GitHub to start at all. The refresh needs RabbitMQ.", COL.tealTint, COL.teal],
        ["D", "Helm chart in Git, Argo CD", "Needs Argo CD and GitHub. After an outage Argo CD waits for its next resync.", COL.purpleTint, COL.purple],
      ].forEach(([m, head, body, fill, accent], i) => {
        const x = 0.6 + i * 3.1;
        card(s, x, 1.7, 2.85, 4.9, fill, "Way card " + m);
        badge(s, x + 0.25, 1.95, 0.9, accent, m, COL.white, "Way badge " + m);
        s.addText(head, { x: x + 0.25, y: 3.05, w: 2.35, h: 0.9, fontFace: HEAD, fontSize: 17, bold: true, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Way head " + m });
        s.addText(body, { x: x + 0.25, y: 4.05, w: 2.35, h: 2.4, fontFace: BODY, fontSize: 15, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Way body " + m });
      });
    },
    runner: () => {
      s = titleOnly(pres, section, "The experiment runner: a fixed core and one adapter",
        "The runner reads four kinds of input files. Campaign runs the Ways in random order with a fresh deployment for every run. StepExecutor performs the scenario steps, LoadGenerator sends the load and ResourceSampler reads CPU and memory. Everything specific to a Way lives in its approach.json, which CommandAdapter executes. The Evaluator computes the metrics from the saved files only, so a campaign can be evaluated again later.");
      placeFigure(s, fig.runner, 0.6, 1.5, 6.6, 5.3, "Figure: experiment runner structure");
      [
        ["1", "The core knows no Way", "A Way is one approach.json with deploy, reset, commit and trigger commands. Adding a Way does not change the core.", COL.purpleTint, COL.purple],
        ["2", "InvariantCheck", "Stops a campaign if a Way changes replicas, image, resources, readiness probe, Service or the gate setting.", COL.tealTint, COL.teal],
        ["3", "Metrics from disk only", "Evaluator reads only the saved RunRecord, so old campaigns can be evaluated again with --evaluate.", COL.purpleTint, COL.purple],
      ].forEach(([m, head, body, fill, accent], i) => {
        pointCard(s, 7.6, 1.55 + i * 1.75, 5.1, 1.55, { fill, accent, mark: m, head, body, name: "Runner point " + m });
      });
    },
    timeline: () => {
      s = titleOnly(pres, section, "One run over time",
        "Every run starts from scratch: the other Ways' tools are off, the table is emptied, the source is reset to v1, the service is deployed and given 100 seconds to settle, and the invariants are checked. Then the load starts and runs through warm-up, baseline and observation. The delivery clock starts at T0, when the commit is done, so every wait after that counts as delivery time.");
      const tl = placeFigure(s, fig.timeline, 1.6, 1.45, 10.1, 3.9, "Figure: timeline of one run");
      [
        ["t_cs", "The commit command starts. The baseline B is the 60 s before it."],
        ["T0", "The commit returned. The source holds the new version, the delivery clock runs."],
        ["H", "The observation: 150 s from the first step, longer in S3 under protocol version 4."],
      ].forEach(([head, body], i) => {
        const x = 0.6 + i * 4.1;
        const y = 1.45 + tl.h + 0.3;
        card(s, x, y, 3.8, 1.45, i === 1 ? COL.tealTint : COL.purpleTint, "Timeline card " + head);
        s.addText(head, { x: x + 0.25, y: y + 0.12, w: 3.3, h: 0.45, fontFace: HEAD, fontSize: 18, bold: true, color: i === 1 ? COL.tealDark : COL.purpleDark, margin: 0, isTextBox: true, objectName: "Timeline head " + head });
        s.addText(body, { x: x + 0.25, y: y + 0.58, w: 3.3, h: 0.8, fontFace: BODY, fontSize: 14, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Timeline body " + head });
      });
    },
    scenarios: () => {
      s = titleOnly(pres, section, "Five scenarios",
        "S1 is the valid change and the reference for all five criteria. S2 commits an invalid timeout and the fix 120 seconds later, with the readiness gate on. S3 takes the delivery tools down, commits during the outage, deletes a pod and brings the tools back. S4 commits two valid changes 10 seconds apart. S5 is S2 plus deleting a ready pod while the invalid configuration is still in the source. S4 and S5 come from published incident reports.");
      [
        ["S1", "Valid change", "commit v2", "How fast and how consistent is a normal change?"],
        ["S2", "Invalid configuration", "commit invalid v2, fix v3 after 120 s, gate on", "Does a bad config reach traffic, and how fast does the fix arrive?"],
        ["S3", "Infrastructure outage", "tools down, commit v2, delete a pod, tools up", "What happens to a change and a new pod while the tools are down?"],
        ["S4", "Rapid changes", "commit v2, commit v3 10 s later", "Do all replicas end on the last version?"],
        ["S5", "Invalid config and restart", "S2 plus deleting a ready pod at 60 s", "What does a pod do that starts while the bad config waits?"],
      ].forEach(([id, name, steps, question], i) => {
        const y = 1.55 + i * 1.04;
        card(s, 0.6, y, 12.1, 0.88, i % 2 ? COL.tealTint : COL.purpleTint, "Scenario row " + id);
        badge(s, 0.8, y + 0.12, 0.64, i % 2 ? COL.teal : COL.purple, id, COL.white, "Scenario badge " + id);
        s.addText(name, { x: 1.65, y, w: 3.0, h: 0.88, fontFace: HEAD, fontSize: 16, bold: true, color: COL.ink, valign: "middle", margin: 0, isTextBox: true, objectName: "Scenario name " + id });
        s.addText(steps, { x: 4.7, y, w: 3.6, h: 0.88, fontFace: BODY, fontSize: 14, color: COL.muted, valign: "middle", margin: 0, isTextBox: true, objectName: "Scenario steps " + id });
        s.addText(question, { x: 8.4, y, w: 4.1, h: 0.88, fontFace: BODY, fontSize: 14, italic: true, color: COL.ink, valign: "middle", margin: 0, isTextBox: true, objectName: "Scenario question " + id });
      });
    },
    criteria: () => {
      s = titleOnly(pres, section, "Five criteria, one primary metric each",
        "Every criterion has one primary metric and a few secondary ones, 34 metrics in total. P1 is the time until every replica serves the new version. C1 is how long old and new answers mix. A1 is the share of failed requests. F1 counts requests slower than the baseline's p99. O1 is the CPU the delivery tools use. All times are on the runner's clock.");
      [
        ["P", "Propagation", "P1 convergence time", "Until every replica serves v2, from T0", COL.purple, COL.purpleTint],
        ["C", "Consistency", "C1 inconsistency window", "How long v1 and v2 answers mix", COL.teal, COL.tealTint],
        ["A", "Availability", "A1 failed-request ratio", "Failed requests in H over scheduled requests", COL.purple, COL.purpleTint],
        ["F", "Performance", "F1 excess slow requests", "Requests in H slower than the p99 of B", COL.teal, COL.tealTint],
        ["O", "Overhead", "O1 infrastructure CPU", "Mean millicores of the Way's tools", COL.purple, COL.purpleTint],
      ].forEach(([m, name, metric, desc, accent, fill], i) => {
        const x = 0.6 + i * 2.46;
        card(s, x, 1.7, 2.26, 4.9, fill, "Criterion card " + m);
        badge(s, x + 0.68, 1.95, 0.9, accent, m, COL.white, "Criterion badge " + m);
        s.addText(name, { x: x + 0.15, y: 3.05, w: 1.96, h: 0.5, align: "center", fontFace: HEAD, fontSize: 18, bold: true, color: COL.ink, margin: 0, isTextBox: true, objectName: "Criterion name " + m });
        s.addText(metric, { x: x + 0.15, y: 3.65, w: 1.96, h: 0.8, align: "center", valign: "top", fontFace: BODY, fontSize: 15, bold: true, color: accent, margin: 0, isTextBox: true, objectName: "Criterion metric " + m });
        s.addText(desc, { x: x + 0.15, y: 4.55, w: 1.96, h: 1.8, align: "center", valign: "top", fontFace: BODY, fontSize: 14, color: COL.ink, margin: 0, isTextBox: true, objectName: "Criterion text " + m });
      });
    },
    statistics: () => {
      s = titleOnly(pres, section, "Campaign design and statistics",
        "Each scenario is its own campaign. A block holds one run of every Way in random order from a stored seed. S1 runs until every Way has 20 valid runs, S2 and S3 have 10 runs each, at most 25 blocks. Three pilot blocks come first and are not part of the results. A run is excluded only when the instrument failed; bad behaviour of a Way stays in the data. Per Way and metric I report the median with a 95 percent bootstrap interval from 10,000 resamples, and between two Ways the difference of medians and Cliff's delta. There is no normality assumption, because Way B's window is zero in most runs.");
      [
        ["Randomized blocks", "One run of every Way per block, in random order from a stored seed."],
        ["20 valid runs", "Per Way in S1; 10 in S2 and S3; at most 25 blocks; 3 pilot blocks first."],
        ["Fresh every run", "Deployment deleted and the source reset to v1 before each run."],
        ["Instrument failures only", "A run is excluded only when the instrument failed, and repeated."],
        ["Median with bootstrap", "95 % interval of the median from 10,000 resamples, seed stored."],
        ["Effect size", "Difference of medians and Cliff's delta. No normality assumption."],
      ].forEach(([head, body], i) => {
        const x = 0.6 + (i % 3) * 4.1;
        const y = 1.6 + Math.floor(i / 3) * 2.6;
        card(s, x, y, 3.8, 2.3, i % 2 ? COL.tealTint : COL.purpleTint, "Method card " + i);
        s.addText(head, { x: x + 0.3, y: y + 0.25, w: 3.2, h: 0.5, fontFace: HEAD, fontSize: 18, bold: true, color: i % 2 ? COL.tealDark : COL.purpleDark, margin: 0, isTextBox: true, objectName: "Method head " + i });
        s.addText(body, { x: x + 0.3, y: y + 0.85, w: 3.2, h: 1.3, fontFace: BODY, fontSize: 15, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Method body " + i });
      });
    },
    status: () => {
      s = titleOnly(pres, section, "Where the thesis stands on 29 November",
        "The instrument is finished. The service with its database, all four Ways and the runner work. Protocol version 4 and the hardened variants are built test first, and 625 unit tests pass. Smoke campaigns of all five scenarios ran on 28 and 29 November with the database and four Ways. Seventeen journal entries record what happened and what I learned. What is left is to run the campaigns, analyze, build the decision model and write.");
      [
        ["4", "Ways working end to end", COL.purpleTint, COL.purpleDark],
        ["625", "unit tests pass", COL.tealTint, COL.tealDark],
        ["5", "scenarios run as smoke campaigns", COL.purpleTint, COL.purpleDark],
        ["34", "metrics from raw data", COL.tealTint, COL.tealDark],
      ].forEach(([num, label, fill, color], i) => {
        const x = 0.6 + i * 3.1;
        card(s, x, 1.6, 2.85, 2.0, fill, "Status stat " + i);
        s.addText(num, { x, y: 1.7, w: 2.85, h: 1.0, align: "center", fontFace: HEAD, fontSize: 54, bold: true, color, margin: 0, isTextBox: true, objectName: "Status number " + i });
        s.addText(label, { x: x + 0.2, y: 2.75, w: 2.45, h: 0.7, align: "center", valign: "top", fontFace: BODY, fontSize: 14, color: COL.ink, margin: 0, isTextBox: true, objectName: "Status label " + i });
      });
      [
        ["Done", "probe-service 0.3.0 with PostgreSQL, Ways A to D, the runner with five scenarios, protocol version 4, the hardened variants A, B and C", COL.greenTint, COL.green],
        ["Next", "smoke campaigns on version 4, pilot on the work laptop, full campaigns, one run on Google Kubernetes Engine, decision model, writing", COL.coralTint, COL.coral],
      ].forEach(([m, body, fill, accent], i) => {
        const y = 3.95 + i * 1.4;
        card(s, 0.6, y, 12.1, 1.2, fill, "Status row " + m);
        s.addText(m, { x: 0.9, y, w: 1.4, h: 1.2, fontFace: HEAD, fontSize: 20, bold: true, color: accent, valign: "middle", margin: 0, isTextBox: true, objectName: "Status row head " + m });
        s.addText(body, { x: 2.3, y, w: 10.1, h: 1.2, fontFace: BODY, fontSize: 15, color: COL.ink, valign: "middle", margin: 0, isTextBox: true, objectName: "Status row body " + m });
      });
    },
    gate: () => {
      s = titleOnly(pres, section, "One readiness gate, opposite effects",
        "This is S2. In the restart family only the first new pod gets the invalid version, it never becomes ready, and with maxUnavailable 0 the rollout stops. Users keep getting v1. In the refresh family every running pod reloads the bad version at nearly the same moment and all three become unready, so the Service has no endpoints. The fix reaches the pods of Way C over RabbitMQ. In Way B the Watcher only refreshes ready pods, so the fix never arrives. That is journal entry 07, and the hardened Way B addresses it.");
      placeFigure(s, fig.gate, 0.6, 1.5, 7.6, 5.3, "Figure: readiness gate with bad config");
      [
        ["A D", "Gate protects", "The rollout stops at the first bad pod. Three v1 pods keep serving.", COL.greenTint, COL.green],
        ["B C", "Gate takes all pods out", "Every pod reloads the bad config and turns unready at once.", COL.redTint, COL.red],
        ["B", "No recovery by default", "The Watcher skips unready pods, so the fix never arrives.", COL.redTint, COL.red],
      ].forEach(([m, head, body, fill, accent], i) => {
        pointCard(s, 8.6, 1.55 + i * 1.75, 4.1, 1.55, { fill, accent, mark: m, head, body, name: "Gate point " + i });
      });
    },
    smoke: () => {
      s = titleOnly(pres, section, "S1 smoke run: a valid change with the database",
        "These are medians of two runs per Way from the S1 smoke campaign of 28 November, with the database. They are a hint, not a result: two runs each, and the full campaigns are still to come. Way C is the fastest. Way B waits for its 90 second refresh delay, but then all replicas switch together, so its window is almost zero. The restart Ways A and D mix old and new answers for over 30 seconds. No Way lost a request.");
      s.addChart(pres.charts.BAR, [
        { name: "P1 convergence time", labels: ["Way A", "Way B", "Way C", "Way D"], values: [46.9, 90.9, 6.1, 55.6] },
        { name: "C1 inconsistency window", labels: ["Way A", "Way B", "Way C", "Way D"], values: [31.2, 0.1, 1.0, 35.4] },
      ], {
        x: 0.6, y: 1.5, w: 7.8, h: 5.2, barDir: "col", barGrouping: "clustered",
        chartColors: [COL.purple, COL.coral], showValue: true, dataLabelPosition: "outEnd",
        dataLabelFontSize: 12, dataLabelColor: COL.ink, dataLabelFontFace: "+mn-lt",
        catAxisLabelColor: COL.muted, catAxisLabelFontFace: "+mn-lt", catAxisLabelFontSize: 14,
        valAxisLabelColor: COL.muted, valAxisLabelFontFace: "+mn-lt", valAxisLabelFontSize: 12,
        valAxisTitle: "seconds, median of 2 runs", showValAxisTitle: true, valAxisTitleColor: COL.muted, valAxisTitleFontSize: 12, valAxisTitleFontFace: "+mn-lt",
        valGridLine: { color: "E5E3DC", size: 0.5 }, catGridLine: { style: "none" },
        showLegend: true, legendPos: "b", legendFontSize: 13, legendFontFace: "+mn-lt", legendColor: COL.ink,
        valAxisMaxVal: 100,
      });
      [
        ["6.1 s", "Way C converges fastest", COL.tealTint, COL.tealDark],
        ["0.1 s", "Way B window: all pods switch together after 90 s", COL.tealTint, COL.tealDark],
        ["0", "failed requests in every Way (A1)", COL.purpleTint, COL.purpleDark],
      ].forEach(([num, label, fill, color], i) => {
        const y = 1.55 + i * 1.75;
        card(s, 8.8, y, 3.9, 1.55, fill, "Smoke stat " + i);
        s.addText(num, { x: 9.0, y: y + 0.1, w: 3.5, h: 0.75, fontFace: HEAD, fontSize: 36, bold: true, color, margin: 0, isTextBox: true, objectName: "Smoke number " + i });
        s.addText(label, { x: 9.0, y: y + 0.85, w: 3.5, h: 0.6, fontFace: BODY, fontSize: 14, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Smoke label " + i });
      });
    },
    hardened: () => {
      s = titleOnly(pres, section, "Hardened profile: the documented fix for each weakness",
        "A hardened variant is the same Way with the one setting its tool documents for the failure we saw. Each runs only in the scenarios where its setting acts, plus an S1 control campaign that measures what the setting costs. I tried every fix by hand on the cluster, without load. Way D has no hardened variant, because its documented fixes, Git webhooks or a 30 second reconciliation, cannot reach a kind cluster or need a second Argo CD configuration. This profile is the point I want to agree with you.");
      const head = (t) => ({ text: t, options: { bold: true, color: COL.white, fill: { color: COL.night }, fontFace: HEAD, fontSize: 14 } });
      const cell = (t, fill) => ({ text: t, options: { fill: { color: fill }, fontFace: BODY, fontSize: 13, color: COL.ink } });
      const rows = [
        [head("Variant"), head("Setting it adds"), head("Fixes"), head("Runs in"), head("Seen on the cluster")],
        ...[
          ["Way A hardened", "Two Reloader flags: reload on create, sync after restart", "A change made while Reloader was down", "S3", "Applied 1 s after Reloader started, all pods on v2 22 s later"],
          ["Way B hardened", "Watcher also refreshes not-ready pods", "The fix after a bad config reaches unready pods", "S2, S5", "3 of 3 pods ready on v3, 102 s after the fix, 0 restarts"],
          ["Way C hardened", "Client fail-fast with retry, up to 100 attempts", "A pod that starts while Config Server is down", "S3", "Waited 61 s with 0 restarts, ready 30 s after Config Server returned"],
          ["Way D", "none", "Webhooks or 30 s sync cannot reach kind", "", ""],
        ].map((r, i) => r.map((t) => cell(t, i % 2 ? COL.white : COL.purpleTint))),
      ];
      s.addTable(rows, {
        x: 0.6, y: 1.6, w: 12.1, colW: [1.75, 3.0, 2.75, 1.1, 3.5],
        border: { type: "solid", color: "D9D7F2", pt: 0.75 }, valign: "middle", margin: [5, 8, 5, 8], rowH: [0.5, 0.95, 0.95, 0.95, 0.7],
        objectName: "Hardened profile table",
      });
      s.addText("All three variants also run in an S1 control campaign, which measures the extra CPU, memory and components a setting costs.", {
        x: 0.6, y: 6.25, w: 12.1, h: 0.5, fontFace: BODY, fontSize: 14, italic: true, color: COL.purpleDark, margin: 0, isTextBox: true, objectName: "Hardened control note",
      });
    },
    v4: () => {
      s = titleOnly(pres, section, "Protocol version 4 is built",
        "Version 4 fixes three things the smoke runs showed. S3 stopped watching too early: after a full outage Argo CD skips its first chance to sync and needs one resync period, so S3 is now observed for 420 seconds after the tools return. A trigger that failed during the outage, Way C's busrefresh, is now repeated every 5 seconds for up to 60 seconds once the bus is ready. And the database pod must be ready before the load starts. 625 unit tests pass, and the old smoke folders evaluate byte for byte the same.");
      [
        ["420 s", "S3 observed after infraUp", "Was 150 s. Argo CD needs one resync period after a full outage before it syncs.", COL.purpleTint, COL.purpleDark],
        ["5 s / 60 s", "A failed trigger is repeated", "Way C's busrefresh is retried every 5 s for up to 60 s once the bus has a consumer for every pod.", COL.tealTint, COL.tealDark],
        ["Ready", "Database checked first", "The PostgreSQL pod must be Ready before the first request is sent.", COL.purpleTint, COL.purpleDark],
      ].forEach(([num, head2, body, fill, color], i) => {
        const x = 0.6 + i * 4.1;
        card(s, x, 1.7, 3.8, 3.6, fill, "Protocol card " + i);
        s.addText(num, { x: x + 0.3, y: 1.9, w: 3.2, h: 0.95, fontFace: HEAD, fontSize: 40, bold: true, color, margin: 0, isTextBox: true, objectName: "Protocol number " + i });
        s.addText(head2, { x: x + 0.3, y: 2.9, w: 3.2, h: 0.5, fontFace: HEAD, fontSize: 17, bold: true, color: COL.ink, margin: 0, isTextBox: true, objectName: "Protocol head " + i });
        s.addText(body, { x: x + 0.3, y: 3.45, w: 3.2, h: 1.7, fontFace: BODY, fontSize: 14, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Protocol body " + i });
      });
      card(s, 0.6, 5.6, 12.1, 1.1, COL.night, "Tests banner");
      s.addText([
        { text: "625 unit tests pass.  ", options: { bold: true, color: COL.white } },
        { text: "Seven approaches, twelve campaign files. The old smoke folders re-evaluate byte for byte the same.", options: { color: COL.ice } },
      ], { x: 0.9, y: 5.6, w: 11.5, h: 1.1, fontFace: BODY, fontSize: 16, valign: "middle", margin: 0, isTextBox: true, objectName: "Tests banner text" });
    },
    limits: () => {
      s = titleOnly(pres, section, "What the setup cannot show",
        "Six limits I will state in the thesis. The kind nodes share one clock and one kernel, and they share the laptop's CPUs with the runner and the tools. The tools start fresh at every run, while in practice they run for days. A replica is only seen when a request reaches it, so the window is a lower bound. Ways C and D read GitHub over the internet. And each Way is measured in one configuration, so the results describe configurations, not products. One run on Google Kubernetes Engine after the kind campaigns checks how much of this matters.");
      [
        ["One machine", "All nodes share one clock, one kernel and the laptop's CPUs with the runner."],
        ["Fresh tools", "Delivery tools start at every run. In practice they run for days."],
        ["Lower bound", "A replica is seen only when a request reaches it, so the window is a lower bound."],
        ["Internet in the loop", "Ways C and D read GitHub, so their times include network latency."],
        ["One configuration", "Each Way is measured with one set of settings, for example a 90 s refreshDelay."],
        ["kind, not managed", "No managed database or LoadBalancer. One GKE run follows as a replication."],
      ].forEach(([head2, body], i) => {
        const x = 0.6 + (i % 3) * 4.1;
        const y = 1.6 + Math.floor(i / 3) * 2.6;
        card(s, x, y, 3.8, 2.3, i % 2 ? COL.tealTint : COL.purpleTint, "Limit card " + i);
        s.addText(head2, { x: x + 0.3, y: y + 0.25, w: 3.2, h: 0.5, fontFace: HEAD, fontSize: 18, bold: true, color: i % 2 ? COL.tealDark : COL.purpleDark, margin: 0, isTextBox: true, objectName: "Limit head " + i });
        s.addText(body, { x: x + 0.3, y: y + 0.85, w: 3.2, h: 1.3, fontFace: BODY, fontSize: 15, color: COL.ink, valign: "top", margin: 0, isTextBox: true, objectName: "Limit body " + i });
      });
    },
    gantt: () => {
      s = titleOnly(pres, section, "Work packages, milestones and hours",
        "Draft plan, to be confirmed. Work packages 1 to 3 are done: the service and cluster, the four Ways, and the runner with its protocol. In December come the smoke campaigns on version 4 and the pilot on the work laptop, after which version 4 is frozen. The full campaigns need about 44 hours of machine time and run in January. February is the Google Kubernetes Engine run and the decision model. Writing starts in January and runs to the end of April, so May is for the final review and the submission. The hours are my estimates of working time.");
      const months = ["Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May"];
      const gx = 4.0;
      const mw = 0.82;
      const gy = 1.5;
      months.forEach((m, i) => {
        s.addText(m, { x: gx + i * mw, y: gy, w: mw, h: 0.35, align: "center", fontFace: BODY, fontSize: 13, bold: true, color: COL.muted, margin: 0, isTextBox: true, objectName: "Month " + m });
        if (i % 2 === 0) s.addShape("rect", { x: gx + i * mw, y: gy + 0.4, w: mw, h: 4.25, fill: { color: "F7F6FD" }, line: { color: "F7F6FD", width: 0 }, objectName: "Month band " + m });
      });
      s.addText("Hours", { x: 11.6, y: gy, w: 1.1, h: 0.35, align: "center", fontFace: BODY, fontSize: 13, bold: true, color: COL.muted, margin: 0, isTextBox: true, objectName: "Hours heading" });
      const wps = [
        ["WP1", "Service and cluster", 0, 2, true, "80"],
        ["WP2", "Four delivery Ways", 0, 3, true, "120"],
        ["WP3", "Runner and protocol", 1, 3, true, "200"],
        ["WP4", "Pilot and full campaigns", 3, 5, false, "120"],
        ["WP5", "GKE run, decision model", 5, 6, false, "80"],
        ["WP6", "Writing and submission", 4, 9, false, "200"],
      ];
      wps.forEach(([id, name, start, end, done, hours], i) => {
        const y = gy + 0.5 + i * 0.68;
        s.addText([
          { text: id + "  ", options: { bold: true, color: done ? COL.purpleDark : COL.tealDark } },
          { text: name, options: { color: COL.ink } },
        ], { x: 0.6, y, w: 3.3, h: 0.5, fontFace: BODY, fontSize: 14, valign: "middle", margin: 0, isTextBox: true, objectName: "WP label " + id });
        s.addShape("roundRect", {
          x: gx + start * mw + 0.04, y: y + 0.07, w: (end - start) * mw - 0.08, h: 0.36, rectRadius: 0.08,
          fill: { color: done ? COL.purple : COL.teal }, line: { color: done ? COL.purple : COL.teal, width: 0 }, objectName: "WP bar " + id,
        });
        s.addText(hours, { x: 11.6, y, w: 1.1, h: 0.5, align: "center", fontFace: BODY, fontSize: 14, color: COL.ink, valign: "middle", margin: 0, isTextBox: true, objectName: "WP hours " + id });
      });
      const todayX = gx + 3 * mw;
      s.addShape("line", { x: todayX, y: gy + 0.4, w: 0, h: 4.25, line: { color: COL.coral, width: 2, dashType: "dash" }, objectName: "Today line" });
      s.addText("today", { x: todayX + 0.08, y: gy + 0.45, w: 1.0, h: 0.3, align: "left", fontFace: BODY, fontSize: 12, bold: true, color: COL.coral, margin: 0, isTextBox: true, objectName: "Today label" });
      const miles = [
        ["M1", 2.5, "Protocol v1, 15 Nov", true],
        ["M2", 3.0, "v4 and hardened, 29 Nov", true],
        ["M3", 4.0, "v4 frozen after pilot", false],
        ["M4", 5.0, "Campaigns done", false],
        ["M5", 6.0, "Decision model", false],
        ["M6", 9.0, "Submission", false],
      ];
      const my = 6.25;
      s.addText("Milestones", { x: 0.6, y: my - 0.05, w: 3.3, h: 0.45, fontFace: HEAD, fontSize: 16, bold: true, color: COL.night, margin: 0, isTextBox: true, objectName: "Milestones heading" });
      miles.forEach(([id, at, , done]) => {
        const cx = gx + at * mw;
        s.addShape("diamond", { x: cx - 0.16, y: my, w: 0.32, h: 0.32, fill: { color: done ? COL.purple : COL.coral }, line: { color: done ? COL.purple : COL.coral, width: 0 }, objectName: "Milestone " + id });
      });
      s.addText([
        { text: "M1 ", options: { bold: true, color: COL.purpleDark } }, { text: "v1 frozen 15 Nov   " },
        { text: "M2 ", options: { bold: true, color: COL.purpleDark } }, { text: "v4 and hardened 29 Nov   " },
        { text: "M3 ", options: { bold: true, color: COL.coral } }, { text: "v4 frozen   " },
        { text: "M4 ", options: { bold: true, color: COL.coral } }, { text: "campaigns done   " },
        { text: "M5 ", options: { bold: true, color: COL.coral } }, { text: "decision model   " },
        { text: "M6 ", options: { bold: true, color: COL.coral } }, { text: "submission" },
      ], { x: 0.6, y: 6.62, w: 12.1, h: 0.32, fontFace: BODY, fontSize: 12, color: COL.ink, margin: 0, isTextBox: true, objectName: "Milestone legend" });
    },
    may: () => {
      s = titleOnly(pres, section, "Why the thesis will be done by May",
        "The risky part is behind me: the instrument is built, tested with 625 unit tests and tried in smoke campaigns of all five scenarios. What remains is mostly machine time, analysis and writing. The scope was frozen on 29 November, so no new features come in. The campaigns run unattended at night on the 48 GB work laptop, the runner repeats invalid runs by itself, and old results can be evaluated again when a metric changes. If you say no to the hardened profile, only the names leave the campaign files and the plan gets shorter. The Google run is one single run, so its cost and time are small.");
      [
        ["Instrument is finished", "Runner, four Ways, protocol v4 and hardened variants are built and tested. Smoke runs cover all five scenarios.", COL.greenTint, COL.green, "1"],
        ["Scope is frozen", "Plan fixed on 29 November. New ideas go into the limitations, not into the build.", COL.greenTint, COL.green, "2"],
        ["Campaigns run unattended", "About 44 h of machine time at night; invalid runs are repeated automatically.", COL.purpleTint, COL.purple, "3"],
      ].forEach(([head, body, fill, accent, m], i) => {
        pointCard(s, 0.6, 1.55 + i * 1.75, 6.3, 1.55, { fill, accent, mark: m, head, body, name: "May reason " + m });
      });
      s.addText("Risks and what I do about them", { x: 7.3, y: 1.45, w: 5.4, h: 0.45, fontFace: HEAD, fontSize: 18, bold: true, color: COL.night, margin: 0, isTextBox: true, objectName: "Risk heading" });
      [
        ["Laptop busy or unstable", "Schedule-lag check marks such runs invalid; they repeat."],
        ["Hardened profile rejected", "Remove the names from the campaign files; code stays."],
        ["Constants differ on the work laptop", "The pilot corrects them before v4 is frozen."],
        ["Writing takes longer", "Writing starts in January, in parallel with the campaigns."],
      ].forEach(([head, body], i) => {
        const y = 2.0 + i * 1.17;
        card(s, 7.3, y, 5.4, 1.02, COL.coralTint, "Risk " + i);
        s.addText([
          { text: head, options: { fontFace: HEAD, fontSize: 15, bold: true, color: COL.ink, breakLine: true } },
          { text: body, options: { fontFace: BODY, fontSize: 14, color: COL.ink } },
        ], { x: 7.55, y, w: 5.0, h: 1.02, valign: "middle", margin: 0, isTextBox: true, objectName: "Risk text " + i });
      });
    },
    next: () => {
      s = titleOnly(pres, section, "Next steps to the full campaigns",
        "First I want to agree the hardened profile with you. Then smoke campaigns on protocol version 4 as a pilot on the 48 GB work laptop, then the full campaigns S1 to S5 on kind, about 44 hours with the hardened variants and the longer S3. After that one run on Google Kubernetes Engine as a replication, and finally the decision model that turns the five criteria into a recommendation per situation.");
      [
        ["1", "Agree", "the hardened profile with you, today"],
        ["2", "Pilot", "smoke campaigns on protocol version 4, work laptop"],
        ["3", "Full campaigns", "S1 to S5 on kind, about 44 hours"],
        ["4", "Replicate", "one run on Google Kubernetes Engine"],
        ["5", "Decide", "decision model from the five criteria, then writing"],
      ].forEach(([n, head2, body], i) => {
        const x = 0.6 + i * 2.46;
        const accent = i % 2 ? COL.teal : COL.purple;
        if (i < 4) s.addShape("line", { x: x + 1.55, y: 2.25, w: 1.82, h: 0, line: { color: COL.gray, width: 1.5, endArrowType: "triangle" }, objectName: "Step arrow " + n });
        badge(s, x + 0.68, 1.8, 0.9, accent, n, COL.white, "Step badge " + n);
        s.addText(head2, { x, y: 2.9, w: 2.26, h: 0.5, align: "center", fontFace: HEAD, fontSize: 18, bold: true, color: COL.night, margin: 0, isTextBox: true, objectName: "Step head " + n });
        s.addText(body, { x: x + 0.1, y: 3.45, w: 2.06, h: 1.1, align: "center", valign: "top", fontFace: BODY, fontSize: 14, color: COL.ink, margin: 0, isTextBox: true, objectName: "Step body " + n });
      });
      card(s, 0.6, 5.0, 12.1, 1.6, COL.coralTint, "Question card");
      badge(s, 0.9, 5.35, 0.9, COL.coral, "?", COL.white, "Question badge");
      s.addText([
        { text: "My question to you", options: { fontFace: HEAD, fontSize: 18, bold: true, color: COL.ink, breakLine: true } },
        { text: "Should the thesis measure each Way in a default and a hardened profile, with the hardened variants only in S2, S3 and S5 plus an S1 control?", options: { fontFace: BODY, fontSize: 15, color: COL.ink } },
      ], { x: 2.1, y: 5.1, w: 10.3, h: 1.4, valign: "middle", margin: 0, isTextBox: true, objectName: "Question text" });
    },
    closing: () => {
      s = pres.addSlide({ masterName: "Title dark", sectionTitle: section });
      s.addText("Questions and discussion", { placeholder: "title" });
      s.addText([
        { text: "Documentation: document/README.md and document/system-overview.md", options: { breakLine: true } },
        { text: "Decisions with rejected alternatives: docs/DECISIONS.md" },
      ], { placeholder: "body" });
      s.addShape("ellipse", { x: 10.9, y: 0.6, w: 1.6, h: 1.6, fill: { color: COL.purple }, line: { color: COL.purple, width: 0 }, objectName: "Motif circle large" });
      s.addShape("ellipse", { x: 10.2, y: 1.7, w: 0.8, h: 0.8, fill: { color: COL.teal }, line: { color: COL.teal, width: 0 }, objectName: "Motif circle small" });
      s.addNotes("Thank you. The main decision I need is the hardened profile. Everything shown here is documented in the repository, with every decision and its rejected alternatives in docs/DECISIONS.md.");
    },
  };
  const order = [
    ["Introduction", ["title", "content"]],
    ["State of the art", ["incidents", "gap"]],
    ["Goal", ["question", "hypotheses"]],
    ["Methods", ["overview", "pod", "devops", "ways", "weakspots", "runner", "timeline", "scenarios", "criteria", "statistics"]],
    ["Current status", ["status", "gate", "smoke", "hardened", "v4", "limits"]],
    ["Project management", ["gantt", "may", "next"]],
    ["Questions", ["closing"]],
  ];
  for (const [name, keys] of order) {
    section = name;
    pres.addSection({ title: name });
    keys.forEach((key) => slides[key]());
  }


  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT);
  console.log("written " + path.relative(process.cwd(), OUT));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
