# The source of the desktop package: only what the client build reads. Changes to the web app
# (src/, e2e/, …) leave it, and therefore the compiled derivation and its cached store path,
# untouched.
#
# So does the version: the files that name it are not in `tree` but in `versionFiles`, with
# 0.0.0 in its place, and the app is told its version at runtime (`nix/libe-desktop.nix`). Every
# release and every main commit with the same client code shares one compiled binary.
{ lib }:

let
  version = (lib.importJSON ../src-tauri/tauri.conf.json).version;

  # Not a silent no-op when the file's layout changes: then the version would be compiled in
  # again, and with it every nightly.
  unversioned =
    file: field:
    let
      text = builtins.readFile file;
    in
    if lib.hasInfix (field version) text then
      builtins.replaceStrings [ (field version) ] [ (field "0.0.0") ] text
    else
      throw "nix/source.nix: version ${version} not found in ${baseNameOf file}";
  cargoField = v: "name = \"libe\"\nversion = \"${v}\"";

  tree = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../src-tauri/build.rs
      ../src-tauri/capabilities
      ../src-tauri/icons
      ../src-tauri/src
      ../src-tauri/ui
    ];
  };

  # File name in `src-tauri/` → its text.
  versionFiles = {
    "Cargo.toml" = unversioned ../src-tauri/Cargo.toml cargoField;
    "Cargo.lock" = unversioned ../src-tauri/Cargo.lock cargoField;
    "tauri.conf.json" = unversioned ../src-tauri/tauri.conf.json (v: "\"version\": \"${v}\"");
  };
in
{
  inherit version tree versionFiles;

  # Names this source in the version of unreleased builds (flake.nix).
  id = builtins.substring 0 7 (
    builtins.hashString "sha256" (
      builtins.unsafeDiscardStringContext (baseNameOf "${tree}")
      + lib.concatStrings (lib.attrValues versionFiles)
    )
  );
}
