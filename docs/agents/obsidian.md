# Obsidian vault integration

This repository is registered in the Obsidian vault:

- Vault: `C:\Users\yura\Documents\Yura`
- Project hub: `Projects/countdown-to-meeting/Project.md`
- Tasks: `.scratch/` is a junction to `Projects/countdown-to-meeting/Tasks`
- Docs: `docs/` is linked to `Projects/countdown-to-meeting/Docs`

## How to work with tasks

Write tickets, specs and research notes to `.scratch/` exactly as the Matt Pocock skills
expect. The files physically live in the vault, so they appear in Obsidian immediately.

- One feature per directory: `.scratch/<feature-slug>/`
- Spec: `.scratch/<feature-slug>/spec.md`
- Tickets: `.scratch/<feature-slug>/issues/NN-<slug>.md`
- Status line: `**Status:** ready-for-agent`

## Safety

- Do not put secrets, tokens or credentials in `.scratch` or `docs`.
- `.scratch/` is in `.gitignore` because it is local working state, not code.
- The vault may sync to other devices.

## Status vocabulary

Project status lives in `Projects/countdown-to-meeting/Project.md` frontmatter: `idea`, `active`,
`paused`, `done`, `archived`. Change it in the note or drag the card on
`Projects.base`.