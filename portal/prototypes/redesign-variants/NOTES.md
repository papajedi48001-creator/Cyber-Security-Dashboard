# PROTOTYPE — Portal redesign, three variants (throwaway)

**Question:** every Portal page should look as good as the MariaDB Replica page. Which overall shape should that take?

**Run it:** `python3 -m http.server 8765 --directory portal/prototypes/redesign-variants` then open
`http://localhost:8765/#a-overview`. Switch variants with the floating bar or the ← → keys.
Routes are `#<variant>-<page>`, e.g. `#b-replica`, `#c-set-users`, `#a-login`.

All data is synthetic (`data.js`); IP addresses are documentation ranges. Forms do not submit.
No restore, delete or backup-command controls were added. Unknown/stale data is hatched grey, never green.

| Key | Name | Shape |
| --- | --- | --- |
| A | Replica ทุกหน้า | Today's left rail. Every page opens with the dark-teal ring stat cards, then headed boards with status lights, exactly the /replica vocabulary. Smallest change to the real code. |
| B | ห้องควบคุม (โหมดมืด) | Dark theme, top navigation. Each page opens with a large dial for its key figure beside meter gauges. Overview is one segmented dial of all modules plus an action queue. Settings get their own side list. |
| C | แผงคู่ | Slim icon rail plus a second column listing every module with its status light, so health is visible from any page. Stats become one ribbon; boards become open sections on white. Overview groups the to-do list by urgency. |

## Verdict

_To fill in once admin picks a variant (or mixes parts). Then fold the winner into `portal/src` (globals.css,
AppShell, a shared StatCard/Board component), rewrite it properly with tests, and delete this folder._
