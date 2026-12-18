---
'@openchoreo/backstage-plugin-react': patch
---

Stop log lists from flickering between two layouts. When a long log line sat
near its wrap point, the list's scrollbar appearing took away enough width to
re-wrap it, which changed the list's height and hid the scrollbar again, in a
loop. The log list now always reserves the scrollbar's width.
