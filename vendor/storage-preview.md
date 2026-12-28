# Experimental all-backend storage preview

Preview 11 adds the OneDrive, Linked Web Storage, AtomicServer and NextGraph
provider icons. The NextGraph wallet server defaults to
https://nextgraph.net. The same selected origin receives wallet consent and SDK
requests. The choice survives the iframe handoff and the guest-export flow.

- core: `remotestoragejs-2.0.0-beta.10-pondersource.15.tgz`; SHA-256
  `2c96e4c374a2e328f506c2952c60e37a5c8bb9d4a3f3a67067a6627719425a9d`; source
  `e1544b19610031fef3cda26774d9b55e0be090d8`
  ([remotestorage.js@e1544b1](https://github.com/pondersource/remotestorage.js/tree/e1544b19610031fef3cda26774d9b55e0be090d8)).
- widget: `remotestorage-widget-1.8.2-pondersource.6-atomic.1.tgz`; SHA-256
  `b2ce6dcd8c7a6df99ea455c4a58a084df7de228d4900085f67188b4dc1ae7289`; source
  `e3df8921fb560a9855b9f72fc51ece9eede51825`.

These are the versions the web app uses. This core returns folder listings from
Atomic, OneDrive and NextGraph in the form the sync code expects; with earlier
builds a new browser stayed empty on those storages.

Archives include source and artifact provenance. Existing document formats,
licenses, scope modules and durable recovery are retained. Real wallet/broker,
two-device/offline and signed-in OneDrive acceptance remain separate.
These are experimental fork builds and are not published to npm.

The wallet form remains visible after the mobile provider list collapses.
