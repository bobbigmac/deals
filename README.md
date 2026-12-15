# Deals

Deals is a personal, client-side deals hub for finding out what is on sale right now — especially things you do not already own, have not rejected, and may be seeing at their lowest observed price.

It is an information hub, not a game store. Nothing is sold here, there are no ads, and there is no account system. Links simply take you to the relevant storefront.

## What it includes

- A clean, browseable Deals route for current game deals.
- Coverage from a small set of storefronts, currently including Nintendo, PlayStation, Xbox, Steam and Google Play.
- Deal cards with current prices, discounts, platforms, expiry where known, and lowest-seen-price signals.
- Quick **Own**, **Reject** and **Watch** controls on each deal.
- A paginated Library route for browsing games marked owned in this browser, deduplicated across storefronts.
- A Settings route for CDP operating guidance, canonical local-state upload/download/clear controls, data accounting, source status and format/provenance notes.
- A local-agent-friendly machine layer, so your own IDE or browser agent can help maintain your library state for you.

## How it works

A GitHub Action periodically collects public deal information from the supported storefronts and publishes a static site. That “server” side only collects and republishes deal data.

The public implementation is written for UK/GB storefronts, `en-GB` locale data and GBP prices. It is not an international storefront abstraction: users in other countries should expect to fork/adapt the source configuration and validate the relevant market, locale, currency, tax and storefront behaviour themselves.

Everything personal happens in your browser. Your owned games, rejected games, watch list, preferences and imported inventory stay on your own machine unless you choose to export them.

The site is designed to be read and browsed by a human, but maintained in the client by a local operator agent acting for that human. Library evidence collection and larger imports expect that agent to drive an existing browser tab through CDP and use the documented `window.dealsAgent` API. The agent can discover instructions plus standalone reference collectors for account-library evidence on supported storefronts. Those collectors run locally under the user's control; they are not browser-client runtime code. Canonical state files are local handoff artifacts, and Settings can upload one into the current browser as a merge for manual device-to-device transfer.

You can also fork the project and let your own agent adapt or maintain it however you want. Later extensions are expected to include optional recipes for bundle sites, wishlists, price-history lookups, retail searches and other personal interests — without turning the shared server into a database of what individual users want.

## What it is not

- Not a store.
- Not a price-history archive.
- Not an advertising or tracking system.
- Not a server-side account service.
- Not a claim that every storefront is perfectly covered. Partial or degraded source coverage is labelled rather than hidden.

## License

This project is licensed under the Corporations Are Not People Public License (CANP). See `LICENSE.md`.

For ALL technical info, see AGENTS.md.
