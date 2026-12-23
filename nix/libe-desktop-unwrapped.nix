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
  stdenv,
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

  env = {
    LIBE_DISTRIBUTION = "nix";
  }
  # Upstream's rustc links with its own LLD on x86_64, past the nixpkgs linker wrapper that
  # writes the RPATH: the app then stops at "libgdk-3.so.0: cannot open shared object file".
  // lib.optionalAttrs stdenv.hostPlatform.isx86_64 {
    CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS = "-Clinker-features=-lld";
  };

  # The unit tests run in CI (`cargo test`, checks.yml). Here they would rebuild every
  # dependency: the release profile uses `panic = "abort"`, test builds need unwinding.
  doCheck = false;

  # The sandbox has no system libraries, so this fails on a binary that can't load on NixOS.
  # Releases build this too, so such a build never reaches the binary cache.
  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    binary=$out/bin/libe
    if [ -e $out/bin/.libe-wrapped ]; then binary=$out/bin/.libe-wrapped; fi
    libraries=$(${lib.getBin stdenv.cc.libc}/bin/ldd $binary)
    if grep "not found" <<< "$libraries"; then
      exit 1
    fi
    runHook postInstallCheck
  '';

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
