---
name: lorebook-trigger-debug
description: Debug SillyTavern and World-Info lorebook keyword matching, recursion cascades, constant entries, preventRecursion, and token bloat. Use when interactive fiction or AI roleplay lorebooks fail to fire or overflow context windows.
metadata:
  author: ouba-studio
  version: "1.0.0"
---

# Recursive Lorebook Trigger Debugger (`ouba-lorebook-trace`)

Trace step-by-step keyword activations, constant entries, and recursion depth across JSON World-Info / Character Book lorebooks.

## Quick Workflow

1. **Interactive Web Debugger:** Test world-info entries client-side at https://www.ouba.art/tools/lorebook-trigger-debugger or https://ouba-studio.github.io/ouba-lorebook-trace/.
2. **Trace Rules Checked:**
   - `constant: true` entries always activate at depth 0.
   - `delayUntilRecursion: true` defers activation until depth >= 1.
   - `preventRecursion: true` activates the entry without feeding its text into subsequent recursion passes.
3. **Colab Notebook:** Open `lorebook-trace.ipynb` via Google Colab (`https://colab.research.google.com/github/ouba-studio/ouba-lorebook-trace/blob/main/lorebook-trace.ipynb`).
4. **Source & Suite:** https://github.com/ouba-studio/ouba-lorebook-trace · Full open suite at https://ouba-studio.github.io/.
