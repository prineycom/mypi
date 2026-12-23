# PLAN-FORMAT — the shape of a plan

One format for every plan, whoever writes it — `/plan` or the Pi planner, also when it reworks a plan after remarks. A plan is one self-contained page, `plan.html` in the task's folder, made by copying `docs/plan-template.html` and replacing everything in square brackets. The engineer approves the top of the page; the agents execute the bottom of the same page, so what is approved is what runs. `/do` executes the plan literally and the reviewer compares the diff against it, so what the plan does not say is not in the ticket. The modes reference this file and do not restate it.

## Reading order

An inverted pyramid: the top holds the gist and the key decisions, every section below adds detail, and the file map comes last as reference. The engineer can stop after the decision map and know what will be done. The upper part — sections 1–6 — carries no internal names: identifiers, paths and functions live only in «Детали для исполнителя» and «Карта файлов»; commands in «Как проверим» are allowed.

## Sections, in order

Each section is a `<section>` with a fixed `id`; the sticky table of contents links them in this order.

1. «Коротко» (`id="short"`) — now, then, and what it means for the engineer, in a few plain lines, with the engineer's request verbatim in a collapsed block. For a rework plan — it starts with the acceptance remarks, each one the engineer's words quoted verbatim.
2. «Карта решений» (`id="decisions"`) — the plan's «Решения плана» of `home/vision.md`, the record «Where /flow waits for the engineer» in `docs/PIPELINE.md` points to, and what the question check refers to. One card per key choice; it replaces the former «Assumptions». A card's fields: the question, the answer, who decided — one of three marks: «инженер дословно» (with the quote), «решено без вас» (the lead's choice, the engineer can override it), «допущение» (a small choice of the plan's author) — what changes for the engineer, and a link `#d-N` to its detail. The detail `id="d-N"` gives the reason and the source. A decision names the choice and the reason — a decision on record, not a question in disguise.
3. «Как это устроено» (`id="how"`) — at least one diagram (before and after, who writes and who reads) and, where it helps, a table of who reads which part.
4. «Что будет сделано» (`id="work"`) — the work in plain words, one block per change, without file names.
5. «Как проверим» (`id="acceptance"`) — see Acceptance below.
6. «Не входит» (`id="out-of-scope"`) — what this ticket deliberately does not change. The line that keeps `/do` from widening.
7. «Детали для исполнителя» (`id="executor"`) — collapsed; see Executor details below.
8. «Карта файлов» (`id="files"`) — collapsed; every file created, changed or deleted, with what and why.
9. «Просьбы к инженеру» (`id="requests"`) — see Page rules.

## Executor details

Inside the collapsed «Детали для исполнителя», in this order.

### Affected repositories

Every repository the ticket touches, one line each, with the part's role: `library`, `app`, or `backend`. One repository is still a line — the section never leaves the reader guessing.

### Cross-repository contract

Only when the ticket touches several repositories: the contract between parts, letter-precise — export names, API shapes, versions. A library part names the version the consuming part will ask for. Single-repository ticket — omit the section.

### Steps

Under the heading `id="steps"`. An ordered list of code changes. Each step:

- names its files and functions;
- says what changes — specific enough that the executor asks nothing: where prose would be ambiguous, the exact identifier; a code fragment only where words cannot carry the shape;
- says how to prove it done: the project's own check (test, typecheck, build) or an observable fact. When the repository has a test suite and the step changes behavior, the check is a test — named, existing or new, and only where the suite already reaches that layer; a layer without coverage gets an observable fact instead, and building test infrastructure is never part of a ticket unless the ticket is about it.

Order by what unblocks what. When the ticket's outcome rests on a hypothesis not yet checked (does X start, does Y accept Z), the first step checks it in the cheapest way, before the bulk of the work. A step is small enough to build and check alone, big enough to move the ticket. A step that mirrors an existing source («same as X») names that source's exact file — the executor copies against it and the reviewer compares against it; «same as X» without X's path is a gap.

When the ticket changes documentation or a level's map (its entry `INDEX.md` in home), name that in a step: which document or entry changes and how.

In a rework plan, a step exists per remark: the quote, the located cause — files and lines, because a fix guessed at a symptom is not a plan item — the concrete change, and the check that proves it fixed.

### Execution

Under the heading `id="execution"`. Only in a plan the Pi `/flow` runs, and there mandatory; a plan for Claude Code keeps the heading and says the section is not needed. It tells the lead how to run the steps:

- the workflow template: its path in `integrations/pi-flow/` or `home/pi-flow/`, chosen by the header comment of its `*.js`, and its `args`; when no template fits, the order of the runs in words, which the lead runs as a one-off script;
- the role for each step or group of steps: a role from `integrations/pi-flow/` or `home/pi-flow/`, chosen by its `description`;
- the self-test: the Acceptance items the `tester` role checks live, or «none»;
- the stand: the project's stand document (`<project home>/stand.md` in mypi home) the self-test follows and its budget of model turns, or «none»;
- the release: the project's `release` procedure from `flow.json` that runs after the engineer's «Одобрить», or «none — merge only».

## Acceptance

The section «Как проверим» (`id="acceptance"`). What the engineer will see and check on the stand at the engineer's manual check before `/mp-ship`: observable behavior with its trigger — «когда X — Y видно на стенде» — never internals, never «работает корректно». One list, used twice: `/do` proves these technically, the engineer walks them at the manual check before `/mp-ship`. The section ends with one line on the stand: needed or not, and why.

## Page rules

- The template's `<style>` blocks are copied unchanged; the page uses their classes and variables.
- No `<script>`, no external libraries, no mermaid; the only external addresses are the template's two fonts.
- Diagrams are inline SVG or blocks on the template's classes and variables, so they follow the light and dark themes.
- Language follows the section «Язык» of the yokeloop Brandprint: page text for people in Russian, plain words; names of files, commands and functions in code format as they are; dates in UTC; a fact carries the mark «проверено» or «не проверено»; no secrets.
- «Просьбы к инженеру» uses the three-line form of the Brandprint per request, or the one word «нет».

## Older tasks

A task folder with `plan.md` and no `plan.html` holds a task planned before MP-205. Readers take `plan.html`, else `plan.md`. A rework of such a plan writes `plan.html` from the old plan and the remarks; it is published as the next version of the same derive page.

## The bar

- No alternatives anywhere in the text: options live in the interview; the plan names one way.
- A plan handed to `/do` carries no open questions — `/plan` closes the forks with the engineer before the plan is written.
- Complexity must trace back to the ticket's own requirements, never to speculation about the future.
- Plans keep the principles of [Epics](PIPELINE.md#epics): nothing breaks what works, no complexity the request does not need.
- The engineer can understand and judge the plan: «Коротко» and the decision map give the context, a new term or mechanism is explained in plain words where it first appears, a step says why when the reason is not obvious. Questions to the engineer follow «How to ask when a question is needed» in `home/vision.md`.
