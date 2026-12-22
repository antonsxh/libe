# The libe desktop app as users install it: the compiled app (`libe-desktop-unwrapped.nix`,
# which knows no version) plus the version it reports, in `LIBE_VERSION`. Only this small
# wrapper differs between two releases of the same client code, so a new version compiles
# nothing and users download next to nothing.
{
  lib,
  runCommand,
  makeWrapper,
  # `libe-desktop-unwrapped.nix`, and the version the app reports (Settings → Desktop app); see
  # `flake.nix`.
  unwrapped,
  version,
}:

runCommand "libe-desktop-${version}"
  {
    pname = "libe-desktop";
    inherit version;
    nativeBuildInputs = [ makeWrapper ];
    passthru = { inherit unwrapped; };
    meta = unwrapped.meta // {
      description = "Desktop app for a self-hosted libe server (thin Tauri client)";
    };
  }
  ''
    mkdir -p $out/bin
    ln -s ${unwrapped}/share $out/share
    makeWrapper ${lib.getExe unwrapped} $out/bin/libe --set LIBE_VERSION ${lib.escapeShellArg version}
  ''
