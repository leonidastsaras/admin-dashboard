# Product Admin

Express.js admin dashboard to manage (CRUD) a JSON list of products.
Each product: `id`, `name`, `description`, `image`, `price`.

## Run locally
```bash
npm install
cp .env.example .env
npm start                 # http://localhost:3000
```
Edit `.env` to set `ADMIN_USER` and `ADMIN_PASS` before starting. The server
loads `.env` automatically and refuses to start if either credential is missing.
Node 18 or newer is required.

## Configuration (environment variables)
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `ADMIN_USER` / `ADMIN_PASS` | required | Credentials for the admin login form; protects the dashboard and API. |
| `DATA_FILE` | `./data/products.json` | Location of the JSON file |

## Deploy to a server
1. Upload the project (without `node_modules`) and run `npm install --omit=dev`.
2. Set `ADMIN_USER` and `ADMIN_PASS` in the host environment (or a protected `.env` file).
3. Start it with a process manager, e.g. `pm2 start server.js --name product-admin`.
4. Put nginx/Apache in front as a reverse proxy to the port, and enable HTTPS.
5. Back up `data/products.json`: it is your database. On PaaS hosts with ephemeral disks, point `DATA_FILE` at a persistent volume.

## API
| Method | Path | Description |
|---|---|---|
| GET | `/api/products` | List all |
| GET | `/api/products/:id` | Get one |
| POST | `/api/products` | Create (`name`, `description`, `image`, `price`), id is assigned |
| PUT | `/api/products/:id` | Update |
| DELETE | `/api/products/:id` | Delete |
| PUT | `/api/products` | Replace the whole list with an array (used by Import JSON) |
| POST | `/api/login` | Sign in with `username` and `password`, creates a session |
| POST | `/api/logout` | End the current session |

## Structure
```
server.js          Express app, REST API, JSON file storage, session authentication
public/            Dashboard (index.html, style.css, app.js), vanilla JS
data/products.json The product data
```
