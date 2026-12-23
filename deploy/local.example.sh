# Copy to deploy/local.sh (ignored by git) and fill in. Sourced by deploy.sh.
SSH_HOST=my-server                 # an alias from ~/.ssh/config
API_PORT=3109                      # published on 127.0.0.1 of the server only
DOCKER_BUILD=(docker)              # e.g. (docker --context kiri)
DOCKER_REMOTE='docker'             # e.g. 'env DOCKER_HOST=unix:///run/kiri/docker.sock docker'
ENV_FILE=$HOME/.config/dalang/container.env   # chmod 600, see backend/.env.example

# Runs its argument as root on the server.
remote_sudo() { ssh "$SSH_HOST" "sudo bash -c $(printf '%q' "$1")"; }
# TUNNEL_RELOAD='./my-connector-swap.sh'      # optional, see tunnel-route.sh
