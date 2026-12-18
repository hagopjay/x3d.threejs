# Security model

x3d.threejs opens files people did not write. What it does about that:

| risk | what the viewer does |
|---|---|
| `<Script>` nodes run JavaScript with the page's rights | Off for every file a user opens or fetches from another origin. A banner names the count; **Run scripts** reloads the scene with them on. Built-in samples, the Node Zoo and same-origin URLs are trusted. |
| `Anchor url="javascript:..."` | Never followed (engine rule, x3d.loom). Other Anchor URLs are reported as a note, not navigated. |
| XML entity expansion ("billion laughs") | A DOCTYPE with an internal `<!ENTITY` subset is refused before parsing. |
| gzip / zip bombs | `.x3dz` and `.gz` stop at 1 GB unpacked; a `.zip` at 20,000 entries or 1 GB; a single input at 512 MB. Inline files: 32 MB (128 MB unzipped), 8 levels, 512 loads per world (engine). |
| path traversal in a `.zip` | Entry names are normalised; `..` cannot leave the bundle. Resolved assets become `blob:` URLs. |
| fetching | `?url=` and Open URL fetch with `credentials: 'omit'`; only http(s), blob and data URLs. |

Report a problem through a private GitHub security advisory on the repository.
