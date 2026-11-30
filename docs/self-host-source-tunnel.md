# Build from source with Cloudflare Tunnel

Run the current checkout with Docker Engine 26+ and the Compose plugin on Ubuntu, Docker
Desktop on macOS, or Podman on macOS with a Compose provider. Start the engine before running
the script. The app and bot computer images build locally using the existing Dockerfiles;
Node.js and pnpm are only needed inside the images. Cloudflare Tunnel provides the public
HTTPS address.

## Configure

From the repository root:

```bash
cp infra/compose/.env.tunnel.example .env.tunnel.local
```

Edit `.env.tunnel.local`:

```dotenv
RAKAZO_PUBLIC_URL=https://rakazo.example.com
TUNNEL_TOKEN=replace-with-your-tunnel-token
```

Use an HTTPS origin with no trailing slash or path. `RAKAZO_PUBLIC_URL` sets the app's public
origins and allows its hostname. The token belongs only to the tunnel container. The local
file is ignored by Git and excluded from Docker builds.

In the [Cloudflare dashboard](https://developers.cloudflare.com/tunnel/get-started/), create a
remotely managed tunnel and copy its connector token. Add a published application route with
your hostname, such as `rakazo.example.com`, and service URL **`http://web:5173`**. Leave the path
empty so the route covers the whole app. The service address uses Docker's service name;
`localhost` inside the tunnel container would point to the tunnel itself.

## Build and start

The same command installs a new deployment or updates an existing one. For Docker on Ubuntu
or macOS:

```bash
bash infra/compose/update-source.sh docker
```

For Podman:

```bash
bash infra/compose/update-source.sh podman
```

Open the HTTPS URL after the containers finish starting. The first build downloads dependencies
and builds the bot computer image, so it can take a while. The app processes share one image;
building `api` once avoids duplicate builds on runtimes without BuildKit. Add a model connection
in the app.

The base stack generates its database passwords and encryption secrets on first start and reuses
them on later starts. This deployment has its own Compose project, `rakazo-source-tunnel`, and
named volumes. Back up the secrets volume together with the database and app data; see
[backups](./self-host-backups.md).

The web port remains bound to `127.0.0.1:5173`; the tunnel reaches it over the internal Compose
network. No router port forwarding, public database port, or separate HTTPS proxy is needed.
Local bot computers use the existing supervisor, which has access to the host's Docker socket.
The supervisor runs without SELinux label separation to access that socket on SELinux hosts.
Other containers keep their labels.

The script makes the supervisor use the same appdata as the API and worker. Docker uses the
named volume. Podman binds the current volume's mountpoint so bot homes work without
named-volume subpaths. The script overrides an old `SUPERVISOR_DATA_SOURCE` for that run,
keeping paths copied from another machine out of the deployment. The environment file is
preserved. Each computer still receives only its own home directory.

## Manage

To rebuild and update an existing deployment in one command:

```bash
bash infra/compose/update-source.sh docker
```

For a Podman deployment, use `bash infra/compose/update-source.sh podman`. Use the same engine
as the existing deployment to keep its data. The script builds the shared app image once and
the computer image, pulls missing service images, then starts services and waits for health
checks. App and computer images always come from the local build. A failed build stops before
services are updated. It retains `.env.tunnel.local`, data and secrets volumes.

Before building, it requires at least **20GiB free** on the engine's image filesystem. The check
runs in a temporary container from the small helper image configured for `data-init`, pulling
it if missing. It reads the Linux engine's disk on Ubuntu or the VM's disk on macOS, including
on the first installation. It stops if storage cannot be checked. Larger or uncached builds
can need more space.

Running bot computers use an updated computer image after you stop and reopen them in the app.

Use the same `--env-file` and both `-f` arguments for every Compose command. For example:

```bash
docker compose --env-file .env.tunnel.local \
  -f infra/compose/docker-compose.standalone.yml \
  -f infra/compose/docker-compose.source-tunnel.yml \
  logs --tail=100 cloudflared web api
```

After changing source code, run the script again. To stop, use `down`
with the same file arguments; keep the volumes so the next start retains your data and
encryption keys. `down -v` deletes them.

For a personal instance, after creating your account set `SIGNUPS_ENABLED=false` in
`.env.tunnel.local` and rerun the start command; see [accounts](./self-host-accounts.md).
