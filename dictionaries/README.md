# Offline dictionaries

InkPages can look words up without a connection (Settings → Dictionary →
Offline dictionary). The English one is downloaded from this folder once,
on request, and kept in the plugin's folder.

| File | Contents | License |
| --- | --- | --- |
| `en-wordnet-3.1.ipd.gz` | English: 151,557 words and phrases from WordNet 3.1, with irregular forms (ran → run) | [WordNet 3.1 license](WORDNET-LICENSE.txt) |

Built from Princeton's `wn3.1.dict.tar.gz`
(https://wordnetcode.princeton.edu/wn3.1.dict.tar.gz) with
`node tools/build-wordnet-dict.mjs <dict folder> dictionaries/en-wordnet-3.1.ipd.gz`.

WordNet 3.1 Copyright 2011 by Princeton University. All rights reserved.
Princeton University, WordNet. https://wordnet.princeton.edu/

Other languages: add your own StarDict dictionary (the format BOOX and many
reading apps use) from your vault.
