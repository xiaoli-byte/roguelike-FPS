---
name: unity-critical-not-copy
description: "Unity port must critically improve on the Three.js implementation, not replicate it 1:1"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-10-17T06:07:31.668Z
---

When porting to Unity, do not treat the Three.js implementation as the spec. Be adversarial/critical: identify where the Three.js approach was a workaround or limitation and use Unity's stronger systems instead (said 2026-10-17 while reviewing baked native-rig animations).

**Why:** The Three.js version was built under browser constraints (hand-written procedural animation, projection textures, no animation tooling); copying it caps the Unity version at the old quality.
**How to apply:** For each ported system, state what Three.js did, what's weak about it, and what Unity offers that's better (e.g. Animation Rigging IK/aim/damped constraints, blend trees, animation events, physics secondary motion, baked GI, VFX Graph). Reuse Three.js data/designs as a reference or starting point (e.g. sampled clips as a base layer), not as the final behavior. Related: [[unity-migration]].
