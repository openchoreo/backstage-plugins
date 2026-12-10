---
'@openchoreo/backstage-plugin': patch
---

Stop showing a Resource that is being deleted as deployed, and drop it from
the project page once cleanup finishes.

After a delete, the Resource and its bindings stay in place for a few seconds
while the controller cleans up. A page loaded in that window kept the binding's
last status, so the row read "Marked for Deletion" with a Ready Development
chip, and the Deploy page showed the environment as Active, until a manual
refresh.

Project Contents now shows "Deleting…" in the Deployment column for a row
marked for deletion and re-checks the page every 5 seconds until the row is
gone. The Resource Deploy page labels bound environments "Deleting" instead of
Active and polls until the bindings are removed.
