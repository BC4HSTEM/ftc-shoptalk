# QR labels for robot carts and mechanisms

Each label opens ShopTalk with the robot (and optionally the subsystem) already chosen, so a builder goes from scan to talking in a few seconds.

## Print them
1. Open **`https://<your-shoptalk-site>/admin/qr`** on a computer.
2. Pick what to print: **Everything**, **Shop stations only**, or one robot (handy when a new mechanism needs labels).
3. Click **Print**. You get the shop stations, one label per robot ("Any subsystem") and one per robot × subsystem from `shoptalk.config.json`.
4. Print on plain paper (tape them on) or on label sheets, 3 per row.

## Where to put them
| Label | Put it on |
|---|---|
| *Robot*, Any subsystem | The robot cart or pit box |
| *Robot*, Intake / Launcher / … | Near that mechanism, or on the bench where it's built |
| ShopTalk, Start here | The shop door or the laptop cart |
| Notebook, New entry | The table where the team writes up the notebook |
| Game, Quick reference / Ask a rules question | The practice field wall |

Tips:
- Cover paper labels with clear packing tape. Shop hands are greasy.
- Put labels at eye level on the cart, not under the robot.
- If you rename a robot or subsystem id in the config, reprint its labels. Old links show "Unknown robot".

## Link format
```
/capture/<robot-id>                  e.g. /capture/green
/capture/<robot-id>/<subsystem-id>   e.g. /capture/green/intake
```
The ids come from `shoptalk.config.json`. You can also put these links in a team chat or bookmark them.
