'use strict';
// Per-host, disposable acceleration only. The immutable journal remains the authority.
function createMaterializer(Journal) {
  const copy = value => JSON.parse(JSON.stringify(value));
  let previous = null;
  return function materialize(seed, operations) {
    const seedKey = Journal.canonical(seed), keys = new Map();
    let unique = Array.isArray(operations);
    for (const op of operations) {
      if (keys.has(op.id)) unique = false;
      keys.set(op.id, Journal.canonical(op));
    }
    const unchanged = previous && seedKey === previous.seedKey && unique
      && [...previous.keys].every(([id, key]) => keys.get(id) === key);
    let result;
    if (unchanged && keys.size === previous.keys.size) return copy(previous.result);
    if (unchanged && keys.size === previous.keys.size + 1
      && !previous.result.conflicts.length && !previous.result.pending.length && !previous.result.rejected.length) {
      const op = operations.find(row => !previous.keys.has(row.id)), heads = previous.result.heads;
      // All old heads must be observed exactly once. Therefore every old operation
      // is an ancestor, and this review is last in the full topological replay.
      // Editing/branching/resolution and malformed parents always use the oracle.
      if (op.kind === 'review' && op.root === seed.id && op.id !== seed.id
        && Array.isArray(op.parents) && op.parents.length === heads.length
        && new Set(op.parents).size === heads.length && op.parents.every(id => heads.includes(id))) {
        const tail = Journal.materialize({ ...copy(seed), state: copy(previous.result.state) },
          [{ ...copy(op), parents: [seed.id] }]);
        if (!tail.conflicts.length && !tail.pending.length && !tail.rejected.length
          && tail.applied.length === 1 && tail.applied[0] === op.id)
          result = { ...tail, applied: [...previous.result.applied, op.id] };
      }
    }
    if (!result) result = Journal.materialize(seed, operations);
    // Never share mutable state with a caller, including after a successful write.
    previous = { seedKey, keys, result: copy(result) };
    return copy(result);
  };
}
module.exports = { createMaterializer };
