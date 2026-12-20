---
agent_instructions: {{agent_instructions}}
author: {{author}}
name: {{title}}
collection: world
summary: {{description}}
slug: {{slug}}
status: {{status}}
type: {{type}}
zuid: {{zuid}}
---

# {{title}}

## A: Overview

(Replace with: overview text)

## B: Section Two

Sections are lettered by identity, not by position: A = Overview, B = Section Two, C = Section Three, …, G = Implementation, Z = End Matter. Letters are stable — inserting a section does not renumber the rest.

### BA: Subsection

Subsections are lettered by parent section + subsection letter: AA/AB for the A section's subsections, BA for B's first subsection, GA for G's first subsection, …

## C: Section Three

Lists are numbered by subsection letter + digit — no list numbers.

First list CA:

- CA1: First item in first list
- CA2: Second item in first list

Second list CB:

- CB1: First item in second list
- CB2: Second item in second list

## Z: End Matter

End Matter holds References and Design Review.

### ZA: References

References are also lettered:

{{references}}

### ZB: Design Review

This is an example of a review section that is added and maintained by individual reviewers — one subsection per reviewer.

#### ZBA: REVIEWER_NAME Review

Reviews are conducted by section
Current review status per section (✅ approved, ❌ needs change, ⚠️ question)

- **ZBA1: A: Overview** ✅
- **ZBA2: B: Section Two** ✅
- **ZBA3: C: Section Three** ❌: §CB1 correct spelling of "second"
- **ZBA4: ZA: References** ❌: Correct spelling of "numbered"

#### ZBB: OTHER_REVIEWER Review

Reviews are conducted by section
Current review status per section (✅ approved, ❌ needs change, ⚠️ question)

- **ZBB1: A: Overview** ✅
- **ZBB2: B: Section Two** ✅
- **ZBB3: C: Section Three** ✅
- **ZBB4: ZA: References** ✅
