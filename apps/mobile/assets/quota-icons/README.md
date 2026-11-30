# Quota provider icons

These 24x24 monochrome SVG source files are rendered inside the Sessions header quota rings via `apps/mobile/components/quota-provider-icon.tsx` (`react-native-svg`).

## Pinned upstream source (`simple-icons` `14.15.0`)

| Local file | Upstream pinned URL | Local file SHA-256 |
| --- | --- | --- |
| `openai.svg` | `https://raw.githubusercontent.com/simple-icons/simple-icons/14.15.0/icons/openai.svg` | `730508e7487d4e4ba758bfcca3e4cdfd31953938efad6d506acd502858559db3` |
| `google.svg` | `https://raw.githubusercontent.com/simple-icons/simple-icons/14.15.0/icons/google.svg` | `1e3c503be722cd0a5d6344fb5b35576fffbdee5b44479584c2b0078240747d58` |

The `d` path strings in `apps/mobile/components/quota-provider-icon.tsx` match the `<path d="..."/>` values in `openai.svg`, `google.svg`, and the pinned `simple-icons` `14.15.0` upstream files verbatim. Both icons are pinned to the `14.15.0` tag because `openai.svg` was removed in later `simple-icons` releases (such as `15.24.0`).

## License

The Simple Icons repository releases its icon SVG files under the **CC0 1.0 Universal (Public Domain Dedication)**:

- Upstream repository license (`14.15.0`): `https://raw.githubusercontent.com/simple-icons/simple-icons/14.15.0/LICENSE.md`
- Upstream trademark disclaimer (`14.15.0`): `https://raw.githubusercontent.com/simple-icons/simple-icons/14.15.0/DISCLAIMER.md`
- Canonical CC0 1.0 legal code: `https://creativecommons.org/publicdomain/zero/1.0/legalcode.txt`

## Trademark notice

The OpenAI/ChatGPT knot mark and the Google "G" mark remain trademarks of OpenAI and Google LLC, respectively. Bob displays them solely to identify the corresponding provider's CLI quota readings on the user's workstation; no affiliation or endorsement is implied.
