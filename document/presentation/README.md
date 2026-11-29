# Presentation

One slide deck for the interim presentation and for submission,
`config-delivery-thesis.pptx`, with 26 slides and speaker notes on every slide.
It follows the structure the interim presentation asks for: content, state of
the art and the gap, goal with hypotheses and requirements, methods, current
status with first results, and project management up to May. It reuses the six
figures of the [system overview](../system-overview.md).

## Build the deck

Needs Node.js 20 or later.

```bash
cd document/presentation
npm install
npm run build
```

Expected output: `written config-delivery-thesis.pptx`. The file is replaced on
every build, so change `make_presentation.js`, not the `.pptx`. The order of the
slides is the list `order` at the end of the script.

The script turns the SVG files in `../figures/` into PNG images, so rebuild the
figures first when they change:

```bash
python3 document/figures/make_figures.py
```

## Before submitting

Three parts of the deck are drafts that I still have to check or fill:

| Slide | What to do |
|---|---|
| What exists, and the gap | Put the academic sources of the literature review into the dashed box |
| Hypotheses and requirements | Confirm or change H1 to H3 |
| Work packages, milestones and hours | Confirm the months and the hours per work package |

The milestones M1 and M2 and everything on the status slides come from the
repository and are not drafts.

## Where the content comes from

| Slides | Source |
|---|---|
| Incidents and the gap | [journal entry 11](../journal/11-scenarios-from-incident-reports.md) |
| Setup, Ways, runner, one run | figures 1, 2, 3, 5 and 6, [architecture](../architecture.md) |
| Developer and DevOps points | [system overview](../system-overview.md#what-devops-has-to-know) |
| Scenarios, criteria, statistics | [experiment plan](../../docs/experiment-plan.md) |
| Readiness gate | figure 4, [journal entry 07](../journal/07-way-b-gate-deadlock.md) |
| S1 smoke numbers | [journal entry 12](../journal/12-database-behind-the-probe-service.md#smoke-campaign-with-the-database) |
| Hardened profile, protocol version 4 | journal entries [16](../journal/16-protocol-version-4-built.md) and [17](../journal/17-hardened-variants-built.md) |
| Limits | [known limitations](../architecture.md#known-limitations) |
| Plan to May | [journal entry 15](../journal/15-final-plan-and-design-review.md) |

When a number in these documents changes, change it in `make_presentation.js`
and build again.

## Design

Cambria for headings and Calibri for text, so the decks look the same on any
computer with Office. Purple stands for the restart family (Ways A and D) and
teal for the refresh family (Ways B and C), as in the figures. The title and
closing slides are dark, the content slides white.
