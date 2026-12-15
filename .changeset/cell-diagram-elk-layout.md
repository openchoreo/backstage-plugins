---
'@openchoreo/cell-diagram': minor
---

Lay out project cell diagrams with the Eclipse Layout Kernel (ELK), so
projects with many components stay readable. Lines between components are
routed around other components, every connection gets its own line, and lines
to and from the cell gateways are smooth curves. The cell is sized to its
content, so components show bigger, and traffic lines in the Runtime layer get
extra room. Components get a thicker ring, a soft shadow, bigger icons and
bold labels, and plain lines keep the same width at any zoom.

`CellDiagram` has two new props: `layout` (`'elk'` by default, or `'classic'`
for the earlier layout) and `linkStyle` (`'separate'` by default, or
`'shared'`).
