
<p align="center">
  <img src="assets/logo.png" alt="logo" title="jellyfin" height="45px" width="45px" />
</p>

# Movian Jellyfin

A Movian 7 plugin to stream your Jellyfin library

[![Downloads](https://img.shields.io/github/downloads/LouisMarotta/m7-jellyfin/jellyfin.zip?logo=github&label=Downloads)](https://github.com/LouisMarotta/m7-jellyfin/releases)
[![GPLv3 License](https://img.shields.io/badge/License-GPL%20v3-yellow.svg)](./LICENSE.md)
[![Ko-Fi](https://img.shields.io/badge/Ko--fi-F16061?&logo=ko-fi&logoColor=white)](https://ko-fi.com/louismarotta)

<a href="https://github.com/LouisMarotta/m7-jellyfin/releases/latest">
  <img src="assets/badge_github.png" alt="Download" height="120">
</a>

## Getting started

### Installing
Add the plugin by downloading the zip, and navigating to it from Movian.

Otherwise you can drop the zip into the `settings/installedplugins` folder, on PlayStation 3 it's found in `/dev_hdd0/game/HTSS00003/USRDIR/settings/installedplugins/`.

In the plugin's settings, you can add the credentials to your Jellyfin's user.

## Building

```
pnpm i
pnpm run build
```

This will generate the zip into the `/dist` folder

## Local playback history

Catalog video rows and playback use one stable Jellyfin identity per server,
account and item, separate from the navigation route and the authenticated
stream URL. Changing a token, bitrate or audio track does not change that
identity. If an older Jellyfin response does not include its server ID, the
plugin uses its existing local server record. Changing that record or profile
can start a new local history.

This is local Movian history, not Jellyfin server-side scrobbling or a way to
set an arbitrary start time. Existing resume entries under the old HTTP URL
keys are not migrated; a previously started title may start from the beginning
once. See the [canonical URL guide](https://buksa.github.io/movian-docs/guides/canonical_url_developer_guide/)
and [the original restartpos discussion](https://github.com/Buksa/movian-docs/issues/1).

Offline regression checks: `node --test tests/playback-identity.test.js`.
After building, repeat with `JELLYFIN_TEST_MODULES=../dist/src` to test the
transpiled modules. These tests do not replace live MP4/HLS resume tests.

## Roadmap

- [x] Subtitle support
- [ ] Verify local Movian resume with stable playback identity on real runtimes
- [ ] Resume synced with the Jellyfin server / other clients
- [x] Music playback
- [ ] Scrobble playback
- [ ] Additional provider support (Emby)
- [ ] Multi profile support
- [ ] QuickLogin support
- [ ] Custom Movie/TV Series detailed view

## Support me
If you like my work, please consider buying me a coffee at https://ko-fi.com/louismarotta

## FAQ

### My streams are low quality
If you're streaming a H.264 title, be sure to have set `HLS Resolution Limit` to atleast 1080p in `Settings > Video playback`.

### Which devices are supported
This should work on every device supported by Movian, including PlayStation 3 and Raspberry Pi.

## Acknowledgements
 - [Movian Documentation](https://buksa.github.io/movian-docs/) ([Buksa](https://github.com/Buksa))
 - [Jellyfin Documentation](https://api.jellyfin.org/)

## License

[GNU General Public License v3.0 ©](./LICENSE.md)
