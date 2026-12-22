# The libe desktop app (Tauri 2 thin client, `src-tauri/`) for NixOS / Nix on Linux, compiled
# without a version: `libe-desktop.nix` adds it. This is the expensive derivation, so nothing in
# it may depend on the version or the commit (CI checks that, checks.yml).
#
# Built with `cargo tauri build --bundles deb` (nixpkgs' `cargo-tauri.hook`), whose `usr/`
# tree becomes `$out`: `bin/libe`, `share/applications/libe.desktop` and
# `share/icons/hicolor/*/apps/libe.png`. The frontend is the static pairing page in
# `src-tauri/ui/`, so neither Bun nor node_modules are involved.
#
# `LIBE_DISTRIBUTION=nix` (read at compile time, `src-tauri/src/updates.rs`) turns the in-app
# updater off: the store is read-only, so this build updates with the flake input instead.
{
  lib,
  rust,
  makeRustPlatform,
  cargo-tauri,
  pkg-config,
  wrapGAppsHook3,
  webkitgtk_4_1,
  gtk3,
  libsoup_3,
  librsvg,
  glib-networking,
  dbus,
  writeText,
  # `nix/source.nix`
  source,
}:

let
  # The Rust project's own compiler binaries, which nixpkgs builds its `rustc` with, instead of
  # that `rustc`: same version, but optimised (PGO), so this package compiles in a fifth to a
  # third less time. On cache.nixos.org too, and build-time only: `$out` doesn't refer to them.
  toolchain = { inherit (rust.packages.prebuilt) cargo rustc; };
  rustPlatform = makeRustPlatform toolchain;
in
rustPlatform.buildRustPackage {
  pname = "libe-desktop-unwrapped";
  version = "0.0.0";

  src = source.tree;

  # Every crate comes from the committed lock file (fixed-output fetches by checksum), so
  # there is no cargoHash to keep in sync.
  cargoLock.lockFileContents = source.versionFiles."Cargo.lock";
  cargoRoot = "src-tauri";
  buildAndTestSubdir = "src-tauri";

  postPatch = lib.concatStrings (
    lib.mapAttrsToList (name: text: ''
      cp --no-preserve=mode ${writeText name text} src-tauri/${name}
    '') source.versionFiles
  );

  nativeBuildInputs = [
    (cargo-tauri.hook.override { inherit (toolchain) cargo; })
    pkg-config
    wrapGAppsHook3
  ];

  buildInputs = [
    webkitgtk_4_1
    gtk3
    libsoup_3
    librsvg
    # TLS for the webview (GIO's TLS backend): without it no HTTPS server loads.
    glib-networking
    # keyring → Secret Service (GNOME Keyring / KWallet) over D-Bus.
    dbus
  ];

  env.LIBE_DISTRIBUTION = "nix";

  # The unit tests run in CI (`cargo test`, checks.yml). Here they would rebuild every
  # dependency: the release profile uses `panic = "abort"`, test builds need unwinding.
  doCheck = false;

  meta = {
    description = "Desktop app for a self-hosted libe server, without its version";
    homepage = "https://github.com/antonsxh/libe";
    mainProgram = "libe";
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
    ];
  };
}
