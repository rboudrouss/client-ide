{
  description = "A program and a development shell";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [ "aarch64-linux" "x86_64-linux" "aarch64-darwin" ];
      forEachSystem = make: nixpkgs.lib.genAttrs systems (system: make nixpkgs.legacyPackages.${system});
    in
    {
      packages = forEachSystem (pkgs: {
        default = pkgs.writeShellScriptBin "hello" ''
          echo '{ "hello": "from Nix" }' | ${pkgs.jq}/bin/jq
        '';
      });

      devShells = forEachSystem (pkgs: {
        default = pkgs.mkShellNoCC {
          packages = [ pkgs.jq ];
        };
      });

      formatter = forEachSystem (pkgs: pkgs.nixfmt);
    };
}
