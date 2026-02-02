{ pkgs, ... }: {
  channel = "stable-24.05"; # [cite: 53]
  
  # System packages to install in the environment 
  packages = [
    pkgs.python311
    pkgs.nodejs_20
    pkgs.docker
    pkgs.docker-compose
    pkgs.postgresql_16
    pkgs.git
    pkgs.curl
    pkgs.wget
  ];

  # Enable necessary background services [cite: 43, 44]
  services.docker.enable = true;
  services.postgres.enable = true;

  # Environmental variables [cite: 73]
  env = {
    POSTGRES_HOST = "localhost";
    PORT = "3000";
  };

  idx = {
    # Lifecycle hooks for automation [cite: 65, 67]
    workspace = {
      onCreate = {
        # Initialize git and install basic dependencies
        setup = "git init && npm install"; 
      };
      onStart = {
        # Ensure the infrastructure is warm when you open the IDE [cite: 68]
        start-infra = "docker-compose up -d";
      };
    };
  };
}
