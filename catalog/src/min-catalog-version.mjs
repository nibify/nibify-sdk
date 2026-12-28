/**
 * Reference implementation of the catalog version derivation — `since`,
 * `propsSince`, `enumSince` on a component and `functionsSince` on the catalog, all
 * under `metadata.extensions.app_nibify` — and the only one: the server imports it
 * rather than deriving again. ADR-0002, ADR-0007, ADR-0046, README § Versioning.
 */

/** Thrown when a surface uses a component the catalog does not define. */
export class UnknownComponentError extends Error {
  constructor(componentType) {
    super(`Component "${componentType}" is not in the catalog`);
    this.name = 'UnknownComponentError';
    this.componentType = componentType;
  }
}

/** Thrown when a surface calls a function the catalog does not define. */
export class UnknownFunctionError extends Error {
  constructor(functionName) {
    super(`Function "${functionName}" is not in the catalog`);
    this.name = 'UnknownFunctionError';
    this.functionName = functionName;
  }
}

function nibifyMetadata(definition) {
  return definition?.metadata?.extensions?.app_nibify ?? {};
}

function versionOfInstance(instance, definition) {
  const { since = 1, propsSince = {}, enumSince = {} } = nibifyMetadata(definition);
  let version = since;

  for (const [prop, propVersion] of Object.entries(propsSince)) {
    if (prop in instance) version = Math.max(version, propVersion);
  }

  for (const [prop, valueVersions] of Object.entries(enumSince)) {
    const value = instance[prop];
    if (typeof value === 'string' && value in valueVersions) {
      version = Math.max(version, valueVersions[value]);
    }
  }

  return version;
}

/** Names starting with `@`, such as `@index`, are the protocol's, not the catalog's. */
function calledFunctions(node) {
  if (Array.isArray(node)) return node.flatMap(calledFunctions);
  if (node === null || typeof node !== 'object') return [];
  const call = node['@call'];
  const own = typeof call === 'string' && !call.startsWith('@') ? [call] : [];
  return [...own, ...Object.values(node).flatMap(calledFunctions)];
}

function versionOfFunction(name, catalog) {
  if (!catalog.functions?.[name]) throw new UnknownFunctionError(name);
  return nibifyMetadata(catalog).functionsSince?.[name] ?? 1;
}

/**
 * The lowest catalogVersion that can render this surface. Expects a surface
 * already validated: an unknown component or function is a developer error,
 * not a version mismatch, so it throws rather than degrading.
 *
 * @param {Array<{component: string}>} components the surface's flat component list
 * @param {object} catalog the parsed catalog.json
 * @returns {number}
 */
export function deriveMinCatalogVersion(components, catalog) {
  let minVersion = 1;

  for (const instance of components) {
    const definition = catalog.components?.[instance.component];
    if (!definition) throw new UnknownComponentError(instance.component);
    minVersion = Math.max(minVersion, versionOfInstance(instance, definition));
    for (const name of calledFunctions(instance)) {
      minVersion = Math.max(minVersion, versionOfFunction(name, catalog));
    }
  }

  return minVersion;
}

/**
 * The version of the catalog itself: the highest version any of its elements was
 * introduced in.
 *
 * @param {object} catalog the parsed catalog.json
 * @returns {number}
 */
export function catalogVersion(catalog) {
  const versions = Object.values(catalog.components ?? {}).flatMap((definition) => {
    const { since = 1, propsSince = {}, enumSince = {} } = nibifyMetadata(definition);
    return [
      since,
      ...Object.values(propsSince),
      ...Object.values(enumSince).flatMap((valueVersions) => Object.values(valueVersions)),
    ];
  });

  const functionVersions = Object.values(nibifyMetadata(catalog).functionsSince ?? {});

  return Math.max(1, ...versions, ...functionVersions);
}
