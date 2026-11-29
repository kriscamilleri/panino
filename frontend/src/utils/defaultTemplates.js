export const defaultTemplates = [
  {
    name: "Meeting Notes",
    titlePattern: "",
    defaultFolderId: null,
    content: `---
title: "{{input:Meeting Title}}"
date: "{{today}}"
attendees: "{{input:Attendees (comma-separated)}}"
tags:
  - "meeting"
  - "{{input:Project Tag}}"
---

# {{input:Meeting Title}}

**Date:** {{today}}
**Attendees:** {{input:Attendees (comma-separated)}}

## Agenda

1. {{input:Agenda Item 1}}
2. {{input:Agenda Item 2}}

## Notes

- {{input:Key discussion point}}

## Action Items

- [ ] {{input:Action item}} — Assigned to: {{input:Owner}}
`,
  },
  {
    name: "Project Brief",
    titlePattern: "",
    defaultFolderId: null,
    content: `---
title: "{{input:Project Name}} - Project Brief"
author: "{{input:Author}}"
date: "{{today}}"
status: "draft"
tags:
  - "project"
  - "{{input:Department}}"
---

# {{input:Project Name}}

**Objective:** {{input:Project Objective}}

## Scope

{{input:Describe the scope of the project}}

## Timeline

- Start: {{today}}
- Target: {{input:Target completion date}}

## Stakeholders

- {{input:Stakeholder name and role}}
`,
  },
  {
    name: "Journal Entry",
    titlePattern: "Journal Entry — {{today:dd-MM-yyyy}}",
    defaultFolderId: null,
    content: `---
title: "Journal Entry - {{today}}"
date: "{{today}}"
mood: "{{input:Mood}}"
tags:
  - "journal"
---

# Journal Entry — {{today}}

**Mood:** {{input:Mood}}

{{input:What happened today?}}
`,
  },
  {
    name: "Bug Report",
    titlePattern: "Bug Report: {{input:Bug Title}}",
    defaultFolderId: null,
    content: `---
title: "Bug: {{input:Bug Title}}"
date: "{{today}}"
severity: "{{input:Severity (low/medium/high/critical)}}"
tags:
  - "bug"
  - "{{input:Component}}"
---

# Bug Report: {{input:Bug Title}}

**Severity:** {{input:Severity (low/medium/high/critical)}}
**Component:** {{input:Component}}

## Steps to Reproduce

1. {{input:Step 1}}
2. {{input:Step 2}}
3. {{input:Step 3}}

## Expected Behavior

{{input:What should happen?}}

## Actual Behavior

{{input:What actually happens?}}

## Environment

- {{input:Browser/OS/Device details}}

## Additional Context

{{input:Any logs, screenshots, or notes}}
`,
  },
];
