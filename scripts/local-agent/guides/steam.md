# Steam ownership evidence

Reference implementation: `../collect-steam-library.mjs`

Strongest local evidence:

- `steamapps/appmanifest_<appid>.acf` in each Steam library folder;
- `steamapps/libraryfolders.vdf` to discover additional library folders.

The numeric `appid` in the filename/manifest is the Steam ID. The manifest also contains the installed title. This proves local installation, not necessarily permanent account ownership; usually that is acceptable user-library evidence, but label it `local-steamapps` rather than claiming purchase history. Free weekends, family sharing and removed licences can create exceptions.

## Browser library cross-check

When local Steam files are insufficient, use the signed-in community library at `https://steamcommunity.com/id/<vanity>/games?tab=all` in the user's existing browser tab.

Observed browser behaviour:

- the page reports `All Games (<count>)` and virtualizes a very long list;
- despite virtualization, React state contains the full `games` array after normal page load. Entries expose exact numeric `appid`, title, playtime minutes, last-played epoch, capsule/icon identifiers and flags for DLC/workshop/market/community stats/leaderboards/family-sharing/change state;
- scrolling windows validate rendering but are not required to page through data;
- the client also polls protobuf-shaped `ClientComm/GetClientAppList` endpoints. Do not replay these outside the page or copy session context. Extract the already-loaded in-page array instead.

## Incremental collection

No acquisition-date field, purchase-ordering parameter or stable newest-first ownership ordering was identified on this surface. Activity fields such as last-played time are not acquisition evidence. The browser collector therefore requires a full in-page array scan; fortunately that array is already loaded as one account-library snapshot rather than hundreds of server pages. Do not invent an incremental watermark from playtime, last-played time or alphabetical row position.

Steam library entries prove presence in the account library surface, not purchase receipts. Free licenses, family sharing and removed licenses can create exceptions. Exact `appid` remains the correct canonical ID.
