# School Administration UI

Frontend for the SS12000 provisioning reference API. Angular + TypeScript.

This is the Angular port of the Vue app that is kept, unbuilt, in [`../ui-old/`](../ui-old/).
The port keeps the same routes, behaviour, `data-testid`s and test titles. The background notes
in [`../ui-old/README.md`](../ui-old/README.md) (API contract quirks, the write-feedback pattern,
design tokens) still describe this app; only the file names differ.

## Run / test / lint

```sh
cd ui-angular
npm install

npm start        # dev server at http://localhost:4200/ui/
npm run build    # production build into dist/

npm test         # run the unit tests once (Vitest through `ng test`)
npm run test:watch

npm run lint     # ESLint + Prettier --check
npm run format   # Prettier --write
```

Node must be `^22.22.3`, `^24.15.0` or `>=26` (an Angular CLI requirement).

The dev server proxies `/api` to the ingest gateway at `http://localhost:8889`
(`src/proxy.conf.json`). The production build calls the API on its own origin
(`src/environments/environment.production.ts`).

To run the UI on another service, see
[Porting the UI to another service](#porting-the-ui-to-another-service).

## Packaging: shipped inside the service jar

`mvn package` in the repo root builds this app and packages it into the service jar, so
`java -jar target/provisioning-reference-api-1.0.0-SNAPSHOT.jar` serves the UI at
**http://localhost:8889/ui/**, the same origin as the ingest API.

```
mvn package
  frontend-maven-plugin   install-node-and-npm → ui-angular/node (gitignored)
  frontend-maven-plugin   npm ci
  frontend-maven-plugin   npm run build        → ui-angular/dist
  maven-resources-plugin  ui-angular/dist      → target/classes/webroot/ingest/
  maven-shade-plugin      target/classes/**    → the fat jar
```

The app is mounted at `/ui/` (`baseHref` in `angular.json`), because its routes (`/persons`,
`/groups`, ...) are the same paths the gateway dispatches to its services.

```sh
mvn package -Dskip.ui=true   # backend-only jar; no Node, no npm; /ui/ returns 404
```

`frontend-maven-plugin` downloads its own Node, so build agents need no Node installed, but they
must reach `nodejs.org` and `registry.npmjs.org`. Point these Maven properties at an internal
mirror when they cannot:

| Property             | Default                             |
| -------------------- | ----------------------------------- |
| `node.version`       | `v22.23.5`                          |
| `npm.version`        | `10.9.9`                            |
| `node.download.root` | `https://nodejs.org/dist/`          |
| `npm.download.root`  | `https://registry.npmjs.org/npm/-/` |
| `npm.registry.url`   | `https://registry.npmjs.org`        |

## Porting the UI to another service

The UI is this one folder. It can sit on any service that serves its built files and answers an
SS 12000-style API in the shapes listed in step 4. Nothing is read at runtime: every step below
is an edit followed by a rebuild.

### 1. Copy the folder

Copy `ui-angular/` into the new repository. Leave out `node_modules/`, `dist/`, `.angular/` and
`node/`; the folder's `.gitignore` already excludes them.

Bring the line `* text=auto eol=lf` from this repository's root `.gitattributes` too. Without it
a Windows checkout gets CRLF line endings and `npm run lint` fails on every file.

### 2. Point it at the API

Everything that names the API is in `src/environments/`:

| File                                    | Holds                                             |
| --------------------------------------- | ------------------------------------------------- |
| `endpoints.ts`                          | the path of each collection, the log, statistics  |
| `environment.production.ts`             | the base URL the built app puts before each path  |
| `environment.ts` + `../proxy.conf.json` | the same for `npm start`: `/api`, proxied onwards |

- **Paths** (`endpoints.ts`): change one when the new API names or nests it differently, for
  example `/v2/persons`. `/{id}` and `/lookup` are appended to the five collection paths.
- **Base URL** (`environment.production.ts`): the empty string when the service that serves the
  UI also answers the API at its root, as here. Use a prefix such as `/provisioning` when the
  API sits under one, or a full `https://host` when it is on another origin; that API must then
  allow cross-origin requests (CORS). Never `/`: see the comment in the file.
- **Local development** (`proxy.conf.json`): set `target` to where the new service listens on
  your machine. `environment.ts` can stay `/api`.

`src/environments/environment.spec.ts` and `src/app/api/api.spec.ts` assert today's base URLs
and paths. Update them with the values you change.

### 3. Serve the built files

`npm run build` writes static files to `dist/`. The service has to:

- Serve them under `/ui/`. That is `baseHref` in `angular.json`; change it there to mount the UI
  somewhere else. Do not mount it at the root of an origin that also answers the API: the UI's
  own routes (`/persons`, `/groups`, ...) are the API's paths.
- Answer a page navigation under `/ui/` that matches no file with `index.html`, so a deep link
  such as `/ui/groups/{id}` loads. A request for a missing file (a path with an extension that
  does not ask for `text/html`) gets a 404.
- Send `Cache-Control: no-cache` with `index.html`. The other files carry a content hash in
  their names and can be cached for long.
- If it sends a Content-Security-Policy: allow the inline script in `src/index.html` and
  connections to the Skolverket open-data hosts in `src/app/api/openData.ts`, which the browser
  calls directly. This gateway sends no such policy.

`DataIngestGatewayVerticle` in this repository does the first three and can be used as the
model.

For a Maven build, copy from this repository's `pom.xml`:

- the `frontend-maven-plugin` block (installs Node, runs `npm ci` and `npm run build`),
- the `copy-ui-dist` execution of `maven-resources-plugin`, with `webroot/ingest` changed to the
  new service's web root,
- the properties both use: `skip.ui`, `frontend-maven-plugin.version`,
  `maven-resources-plugin.version` and the five in the table above.

### 4. What the API has to answer

The paths are configurable. The shapes are not: the new API has to match these, or the client
code in `src/app/api/` has to change.

For each of the five collections, where `<path>` comes from `endpoints.ts` and `<plural>` is the
collection's name (`organisations`, `persons`, `groups`, `duties`, `activities`):

| Call                 | Request                                       | Response                         |
| -------------------- | --------------------------------------------- | -------------------------------- |
| `GET <path>`         | query parameters from `src/app/api/params.ts` | `{ "data": [...], "pageToken" }` |
| `GET <path>/{id}`    |                                               | the record                       |
| `POST <path>`        | `{ "<plural>": [records] }`                   | any 2xx                          |
| `PUT <path>`         | `{ "<plural>": [records] }`                   | any 2xx                          |
| `DELETE <path>`      | body `{ "<plural>": [{ "id": ... }] }`        | any 2xx                          |
| `POST <path>/lookup` | `{ "ids": [...] }`; persons also `"civicNos"` | `{ "data": [...], "pageToken" }` |

A list may also answer a bare array or `{ "<plural>": [...] }`. The record fields are in
`src/app/api/types.ts`.

- **Log and statistics**: `GET` with `limit` and `pageToken`, answered as
  `{ "logs": [...], "pageToken" }` and `{ "statistics": [...], "pageToken" }`.
- **Errors**: a non-2xx answer with `{ "code", "message" }` or
  `{ "error": { "code", "message" } }` has its message shown to the user. Any other body gets a
  generic message.
- **Filters**: an API that ignores a query parameter it does not know returns the whole
  collection, and the UI shows it as if it were filtered. Check every parameter in
  `src/app/api/params.ts` against the new API.
- **Authentication**: the UI adds no token or header of its own. Here a reverse proxy in front
  of the service handles it.

### 5. What does not port by configuration

There are no feature switches. On an API that is read-only, or has no log or statistics, those
screens and buttons stay visible and show an error when used. Taking them out is code work that
starts in `src/app/app.routes.ts`.

### 6. Check the port

```sh
npm test         # after updating the two specs named in step 2
npm run lint
npm run build
npm start        # with the new service running; open http://localhost:4200/ui/
```

In the browser's network tab every API call should go to `/api/<path>` and come back 2xx. Open
each collection's list, one record, and the monitoring page.
