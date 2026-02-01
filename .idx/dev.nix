{ pkgs, ... }: {
  channel = "stable-24.05";

  packages = [
    pkgs.nodejs_20
    pkgs.python312
    pkgs.git
    pkgs.docker
    pkgs.docker-compose
    pkgs.postgresql_16
    pkgs.redis
    pkgs.curl
    pkgs.wget
  ];

  services.docker.enable = true;
  services.postgres = {
    enable = true;
    package = pkgs.postgresql_16;
  };

  env = {
    DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/capability_overflow";
    NODE_ENV = "development";
  };

  lifecycle = {
    onCreate = ''
      npm install
    '';

    onStart = ''
      docker compose up -d
    '';
  };
}
