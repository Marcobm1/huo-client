# HF-41 | Workspace coverage

The [destination register](parity.json) gives each workspace destination
one owner, a sample fragment, a visible probe and the client modules that
must survive bundling. Its scope is the Huo entry under this directory.
An upstream route can share a destination or stay with the original Huo
service. Consult the [feature audit](https://github.com/Marcobm1/baton/blob/main/docs/huo-fork/parity.md)
for individual gaps and exclusions.

- Run `npm test` after source preparation. The parity tests compare the
  declared destination union with the register and replay the links as
  both file and signed-in addresses.
- Run `npm run build` and `node sample.mjs`. Each build checks the
  retained JavaScript, including native entry boundaries. The script
  checks executable text for branding. Dependency notices still belong
  in both distributions.
- The Baton pilot job takes the same register from the pinned checkout
  and opens every destination in one document per variant. It checks
  the visible control, name, request boundary, page width and Back.
  A new destination needs a working route, its own evidence and an
  updated feature mapping.

A passing probe verifies navigation to a tested view. Separate checks cover
individual actions, permissions, production integration and visual fidelity.
The audit itself changes neither the interface nor the release channel.
