{
  description = "J-Link RTT Command Console for NixOS";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      py = pkgs.python3.withPackages (p: [ p.websockets ]);
      app = pkgs.stdenvNoCC.mkDerivation {
        pname = "jlink-rtt-console"; version = "0.2.0"; src = ./.;
        nativeBuildInputs = [ pkgs.makeWrapper ]; dontBuild = true;
        installPhase = ''
          mkdir -p $out/share/jlink-rtt-console $out/bin $out/share/applications
          cp jlink_rtt_command_console.html server.py $out/share/jlink-rtt-console/
          cat > $out/bin/jlink-rtt-console <<EOF
#!/usr/bin/env bash
set -euo pipefail
APP="$out/share/jlink-rtt-console"
cd "$out/share/jlink-rtt-console"
${py}/bin/python server.py & SERVER_PID=\$!
cleanup(){ kill "\$SERVER_PID" 2>/dev/null || true; wait "\$SERVER_PID" 2>/dev/null || true; }
trap cleanup EXIT INT TERM
for _ in \$(seq 1 50); do
  kill -0 "\$SERVER_PID" 2>/dev/null || exit 1
  if (${pkgs.bash}/bin/bash -c 'echo > /dev/tcp/127.0.0.1/8765') >/dev/null 2>&1; then break; fi
  sleep .1
done
helium --new-window "file://\$APP/jlink_rtt_command_console.html" >/dev/null 2>&1 &
echo "J-Link RTT bridge running. Keep this terminal open; Ctrl-C stops it."
wait "\$SERVER_PID"
EOF
          chmod +x $out/bin/jlink-rtt-console
          cat > $out/share/applications/jlink-rtt-console.desktop <<EOF
[Desktop Entry]
Type=Application
Name=J-Link RTT Command Console
Comment=SEGGER J-Link RTT terminal and command manager
Exec=$out/bin/jlink-rtt-console
Terminal=true
Categories=Development;Electronics;
EOF
        '';
        meta.platforms = [ "x86_64-linux" ];
      };
    in {
      packages.${system}.default = app;
      apps.${system}.default = { type = "app"; program = "${app}/bin/jlink-rtt-console"; };
      devShells.${system}.default = pkgs.mkShell { packages = [ py pkgs.chromium ]; };
    };
}
