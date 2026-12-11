# Contributing to ShopTalk

We use the **PARTY** engineering design process ([poster](https://github.com/BC4HSTEM/virtual-robot-partytime-lab/blob/main/docs/PARTY.md)) for code too.

## Commit messages
Start each commit with the PARTY step letter and the area you changed:

```
R(capture): hold-to-talk button with 90 s limit

Problem: builders forget details by the end of practice
Did: MediaRecorder capture, countdown ring, haptic tick at 10 s left
Result: tested on iPhone 13 and Pixel 7; 60 s note uploads in ~2 s on school Wi-Fi
Next: T - try it on the shop floor with gloves on
```

`Y` commits (fixing something that broke) add `Why1:`…`Why5:` and `Root cause:` lines.

## Pull requests
Work on a branch, open a PR into `main`, and fill in the PARTY template. CI checks the config, types, tests and build.
